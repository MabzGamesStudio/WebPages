import type { AppMode, ToolId } from '../types';
import { isMacPlatform } from '../platform/platform';
import { switchMode } from '../store/modeController';
import { notify } from '../store/notificationStore';
import { useUiStore } from '../store/uiStore';
import {
  arrangeSelection,
  cancelOrExit,
  deleteSelection,
  duplicateSelection,
  enterSelectedSubgraph,
  nudgeSelection,
  openProject,
  redo,
  saveProject,
  selectAll,
  undo,
  zoomToFit,
} from './actions';
import { copySelection, cutSelection, pasteClipboard } from './clipboard';

/**
 * Keyboard shortcuts, in three layers so most of it can be tested without a browser:
 *
 *   1. a parser and an exact matcher for strings like "mod+shift+z" (`parseHotkey`, `matchesHotkey`);
 *   2. the shortcut table (`getHotkeys`), each entry running one app action;
 *   3. `handleHotkeyEvent`, which decides whether a key event is ours (not typing in a field, not a
 *      button's own Enter, not a key repeat) and runs the shortcut. `hooks/useHotkeys.ts` only adds
 *      the window listener.
 */

export interface HotkeyDef {
  /** Stable id, also used to look up the shortcut for tooltips (`hotkeyTitle`). */
  id: string;
  /**
   * One or more alternatives separated by commas, e.g. "mod+z", "mod+shift+z,mod+y", "delete,backspace".
   * `mod` is Cmd on macOS and Ctrl elsewhere. Modifiers must match exactly: "g" does not fire on Shift+G.
   */
  keys: string;
  label: string;
  modes: AppMode[];
  /** Fire again while the key is held down (undo, redo). Default: only the first press counts. */
  repeat?: boolean;
  /** Still fire while a text field has focus (save: the browser would otherwise offer to save the page). */
  inInputs?: boolean;
  /** Stay out of the way while some text on the page is selected, so the browser can copy it (copy, cut). */
  yieldsToTextSelection?: boolean;
  run(): void | Promise<unknown>;
}

/** What the handler needs from a KeyboardEvent; a plain object works in tests. */
export interface HotkeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  target?: unknown;
  preventDefault(): void;
}

/* ------------------------------------------------------------------ parsing and matching */

export interface KeyCombo {
  /** Lowercase `KeyboardEvent.key` ("z", "delete", "escape", " ", "["). */
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

type Modifier = 'mod' | 'shift' | 'alt';
const MODIFIERS: readonly Modifier[] = ['mod', 'shift', 'alt'];
const isModifier = (name: string): name is Modifier => (MODIFIERS as readonly string[]).includes(name);

const KEY_ALIASES: Readonly<Record<string, string>> = { esc: 'escape', del: 'delete', return: 'enter', space: ' ' };
const NAMED_KEYS = new Set(['enter', 'escape', 'delete', 'backspace', 'tab', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end', 'pageup', 'pagedown']);

function isKnownKey(key: string): boolean {
  return [...key].length === 1 || NAMED_KEYS.has(key) || /^f([1-9]|1[0-2])$/.test(key);
}

function parseCombo(text: string, whole: string): KeyCombo {
  const fail = (why: string): never => {
    throw new Error(`Invalid hotkey "${whole}": ${why}.`);
  };
  if (text === '') return fail('an alternative is empty');
  const tokens = text.toLowerCase().split('+');
  if (tokens.some((token) => token === '')) return fail(`"${text}" has an empty part`);
  const rawKey = tokens[tokens.length - 1];
  const key = Object.hasOwn(KEY_ALIASES, rawKey) ? KEY_ALIASES[rawKey] : rawKey;
  if (isModifier(key)) return fail(`"${rawKey}" is a modifier, not a key`);
  if (!isKnownKey(key)) return fail(`"${rawKey}" is not a key name`);
  const combo: KeyCombo = { key, mod: false, shift: false, alt: false };
  for (const name of tokens.slice(0, -1)) {
    if (!isModifier(name)) return fail(`"${name}" is not a modifier (use mod, shift or alt)`);
    if (combo[name]) return fail(`"${name}" appears twice`);
    combo[name] = true;
  }
  return combo;
}

/** Parses "mod+shift+z" (or several alternatives, "delete,backspace"). Throws on anything it does not understand. */
export function parseHotkey(spec: string): KeyCombo[] {
  return spec.split(',').map((part) => parseCombo(part.trim(), spec));
}

type KeyState = Pick<HotkeyEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

function matchesCombo(event: KeyState, combo: KeyCombo, mac: boolean): boolean {
  const mod = mac ? event.metaKey : event.ctrlKey;
  const other = mac ? event.ctrlKey : event.metaKey; // Ctrl+Cmd, or Cmd on Windows, is some other shortcut
  return event.key.toLowerCase() === combo.key && mod === combo.mod && !other && event.shiftKey === combo.shift && event.altKey === combo.alt;
}

/**
 * True when the key event is one of the alternatives in `keys`, with exactly those modifiers.
 * A key event without a usable `key` (browsers fire such events for autofill) never matches.
 * Note: on Windows, AltGr reports Ctrl+Alt, so shortcuts that are typed with AltGr on some layouts
 * (such as "[" on a German keyboard) cannot fire there.
 */
export function matchesHotkey(event: KeyState, keys: string, mac: boolean = isMacPlatform()): boolean {
  if (typeof event.key !== 'string') return false;
  return parseHotkey(keys).some((combo) => matchesCombo(event, combo, mac));
}

const KEY_LABELS: Readonly<Record<string, string>> = {
  enter: 'Enter',
  escape: 'Esc',
  delete: 'Del',
  backspace: 'Backspace',
  tab: 'Tab',
  ' ': 'Space',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  home: 'Home',
  end: 'End',
  pageup: 'Page Up',
  pagedown: 'Page Down',
};

/** The first alternative as the person would read it: "Ctrl+Shift+Z", or "⌘⇧Z" on a Mac. */
export function formatHotkey(keys: string, mac: boolean = isMacPlatform()): string {
  const combo = parseHotkey(keys)[0];
  const key = Object.hasOwn(KEY_LABELS, combo.key) ? KEY_LABELS[combo.key] : combo.key.toUpperCase();
  if (mac) return `${combo.mod ? '⌘' : ''}${combo.shift ? '⇧' : ''}${combo.alt ? '⌥' : ''}${key}`;
  return [combo.mod ? 'Ctrl' : '', combo.shift ? 'Shift' : '', combo.alt ? 'Alt' : '', key].filter(Boolean).join('+');
}

/* ------------------------------------------------------------------ the table */

const BOTH: AppMode[] = ['edit', 'view'];
const EDIT: AppMode[] = ['edit'];

const tool =
  (id: ToolId) =>
  (): void =>
    useUiStore.getState().setTool(id);

function buildHotkeys(): HotkeyDef[] {
  return [
    { id: 'undo', keys: 'mod+z', label: 'Undo', modes: BOTH, repeat: true, run: undo },
    { id: 'redo', keys: 'mod+shift+z,mod+y', label: 'Redo', modes: BOTH, repeat: true, run: redo },
    { id: 'save', keys: 'mod+s', label: 'Save', modes: BOTH, inInputs: true, run: () => saveProject() },
    { id: 'open', keys: 'mod+o', label: 'Open project', modes: BOTH, run: () => openProject() },

    { id: 'delete', keys: 'delete,backspace', label: 'Delete selection', modes: EDIT, repeat: true, run: deleteSelection },
    { id: 'selectAll', keys: 'mod+a', label: 'Select all', modes: EDIT, run: selectAll },
    { id: 'copy', keys: 'mod+c', label: 'Copy', modes: EDIT, yieldsToTextSelection: true, run: () => void copySelection() },
    { id: 'cut', keys: 'mod+x', label: 'Cut', modes: EDIT, yieldsToTextSelection: true, run: cutSelection },
    { id: 'paste', keys: 'mod+v', label: 'Paste', modes: EDIT, run: pasteClipboard },
    { id: 'duplicate', keys: 'mod+d', label: 'Duplicate selection', modes: EDIT, run: duplicateSelection },

    { id: 'nudge.left', keys: 'arrowleft', label: 'Nudge left', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: -1, y: 0 }) },
    { id: 'nudge.right', keys: 'arrowright', label: 'Nudge right', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: 1, y: 0 }) },
    { id: 'nudge.up', keys: 'arrowup', label: 'Nudge up', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: 0, y: -1 }) },
    { id: 'nudge.down', keys: 'arrowdown', label: 'Nudge down', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: 0, y: 1 }) },
    { id: 'nudge.left.big', keys: 'shift+arrowleft', label: 'Nudge left by 10', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: -1, y: 0 }, true) },
    { id: 'nudge.right.big', keys: 'shift+arrowright', label: 'Nudge right by 10', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: 1, y: 0 }, true) },
    { id: 'nudge.up.big', keys: 'shift+arrowup', label: 'Nudge up by 10', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: 0, y: -1 }, true) },
    { id: 'nudge.down.big', keys: 'shift+arrowdown', label: 'Nudge down by 10', modes: EDIT, repeat: true, run: () => nudgeSelection({ x: 0, y: 1 }, true) },

    { id: 'arrange.forward', keys: 'mod+]', label: 'Bring forward', modes: EDIT, repeat: true, run: () => arrangeSelection('forward') },
    { id: 'arrange.backward', keys: 'mod+[', label: 'Send backward', modes: EDIT, repeat: true, run: () => arrangeSelection('backward') },
    { id: 'arrange.front', keys: 'mod+shift+arrowup', label: 'Bring to front', modes: EDIT, run: () => arrangeSelection('front') },
    { id: 'arrange.back', keys: 'mod+shift+arrowdown', label: 'Send to back', modes: EDIT, run: () => arrangeSelection('back') },

    { id: 'tool.select', keys: 'v', label: 'Select tool', modes: EDIT, run: tool('select') },
    { id: 'tool.multiSelect', keys: 'm', label: 'Multi-select tool', modes: EDIT, run: tool('multiSelect') },
    { id: 'tool.createNode', keys: 'n', label: 'Create node tool', modes: EDIT, run: tool('createNode') },
    { id: 'tool.createEdge', keys: 'e', label: 'Create edge tool', modes: EDIT, run: tool('createEdge') },
    { id: 'tool.pan', keys: 'h', label: 'Pan tool', modes: EDIT, run: tool('pan') },

    { id: 'zoomToFit', keys: 'f', label: 'Zoom to fit', modes: BOTH, run: zoomToFit },
    { id: 'toggleGrid', keys: 'g', label: 'Show grid', modes: BOTH, run: () => useUiStore.getState().toggleGrid() },
    { id: 'toggleSnap', keys: 'shift+g', label: 'Snap to grid', modes: EDIT, run: () => useUiStore.getState().toggleSnap() },
    { id: 'toggleMode', keys: 'mod+e', label: 'Switch edit / view mode', modes: BOTH, run: () => switchMode(useUiStore.getState().mode === 'edit' ? 'view' : 'edit') },
    { id: 'foldLeft', keys: '[', label: 'Fold left panel', modes: BOTH, run: () => useUiStore.getState().toggleLeftPanel() },
    { id: 'foldRight', keys: ']', label: 'Fold right panel', modes: BOTH, run: () => useUiStore.getState().toggleRightPanel() },

    { id: 'enterSubgraph', keys: 'enter', label: 'Enter subgraph', modes: BOTH, run: enterSelectedSubgraph },
    { id: 'escape', keys: 'escape', label: 'Cancel / leave subgraph', modes: BOTH, run: cancelOrExit },
  ];
}

let table: HotkeyDef[] | null = null;

/** The shortcut table. Built on first use (the entries hold no state, so it is safe to share). */
export function getHotkeys(): HotkeyDef[] {
  table ??= buildHotkeys();
  return table;
}

/** "Undo (Ctrl+Z)": the label of a shortcut with its keys, for tooltips. Just the id's label if the id is unknown. */
export function hotkeyTitle(id: string, mac: boolean = isMacPlatform()): string {
  const def = getHotkeys().find((d) => d.id === id);
  return def ? `${def.label} (${formatHotkey(def.keys, mac)})` : id;
}

/* ------------------------------------------------------------------ handling key events */

/** The first shortcut that is allowed in `mode` and matches the key event. */
export function findHotkey(event: KeyState, mode: AppMode, defs: readonly HotkeyDef[] = getHotkeys(), mac: boolean = isMacPlatform()): HotkeyDef | undefined {
  return defs.find((def) => def.modes.includes(mode) && matchesHotkey(event, def.keys, mac));
}

interface ElementLike {
  tagName?: unknown;
  type?: unknown;
  isContentEditable?: unknown;
  getAttribute?: (name: string) => string | null;
}

/** <input> types that do not take typed text (a focused checkbox should not swallow the "g" key). */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);

const tagOf = (target: unknown): string => (typeof target === 'object' && target !== null && typeof (target as ElementLike).tagName === 'string' ? ((target as ElementLike).tagName as string).toLowerCase() : '');

/** True when typing would go into the element: text inputs, <textarea>, <select>, contenteditable. */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const element = target as ElementLike;
  const tag = tagOf(target);
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') return !(typeof element.type === 'string' && NON_TEXT_INPUTS.has(element.type.toLowerCase()));
  return element.isContentEditable === true;
}

/** Enter or Space on a focused button or link: the element does its own thing, so a global Enter shortcut must stay out of it. */
function isActivationOfControl(event: Pick<HotkeyEvent, 'key' | 'target'>): boolean {
  if (event.key !== 'Enter' && event.key !== ' ') return false;
  const tag = tagOf(event.target);
  if (tag === 'button' || tag === 'a' || tag === 'summary') return true;
  const element = event.target as ElementLike | null | undefined;
  if (tag === 'input' && typeof element?.type === 'string' && NON_TEXT_INPUTS.has(element.type.toLowerCase())) return true;
  return typeof element === 'object' && element !== null && typeof element.getAttribute === 'function' && element.getAttribute('role') === 'button';
}

/** True when the person has some text on the page selected (the id in the inspector, say). */
function hasSelectedText(): boolean {
  try {
    return typeof window !== 'undefined' && (window.getSelection()?.toString() ?? '') !== '';
  } catch {
    return false;
  }
}

export interface HandleOptions {
  mode: AppMode;
  defs?: readonly HotkeyDef[];
  mac?: boolean;
}

function runSafely(def: HotkeyDef): void {
  const fail = (error: unknown): void => {
    notify.error(`${def.label} failed: ${error instanceof Error ? error.message : String(error)}`);
  };
  try {
    void Promise.resolve(def.run()).catch(fail);
  } catch (error) {
    fail(error);
  }
}

/**
 * Runs the shortcut a key event stands for, if any, and returns it. The event is left alone (not
 * prevented, nothing runs) when someone else owns it: it was already handled, an input method is
 * composing, the person is typing in a field (except for shortcuts marked `inInputs`), or Enter/Space
 * is activating a focused button. An auto-repeat of a shortcut that does not allow repeating is
 * swallowed without running it.
 */
export function handleHotkeyEvent(event: HotkeyEvent, options: HandleOptions): HotkeyDef | null {
  if (event.defaultPrevented || event.isComposing) return null;
  const def = findHotkey(event, options.mode, options.defs, options.mac);
  if (!def) return null;
  if (isEditableTarget(event.target) && !def.inInputs) return null;
  if (isActivationOfControl(event)) return null;
  if (def.yieldsToTextSelection && hasSelectedText()) return null;
  event.preventDefault();
  if (event.repeat && !def.repeat) return null;
  runSafely(def);
  return def;
}
