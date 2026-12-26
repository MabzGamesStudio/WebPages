import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNotificationStore } from '../store/notificationStore';
import { useUiStore } from '../store/uiStore';
import { resetStores } from '../store/testing/storeHarness';
import {
  cancelOrExit,
  deleteSelection,
  duplicateSelection,
  enterSelectedSubgraph,
  openProject,
  redo,
  saveProject,
  selectAll,
  undo,
  zoomToFit,
} from './actions';
import {
  findHotkey,
  formatHotkey,
  getHotkeys,
  handleHotkeyEvent,
  hotkeyTitle,
  isEditableTarget,
  matchesHotkey,
  parseHotkey,
  type HotkeyDef,
  type HotkeyEvent,
} from './hotkeys';

vi.mock('./actions', () => ({
  undo: vi.fn(),
  redo: vi.fn(),
  saveProject: vi.fn(),
  openProject: vi.fn(),
  deleteSelection: vi.fn(),
  selectAll: vi.fn(),
  duplicateSelection: vi.fn(),
  zoomToFit: vi.fn(),
  enterSelectedSubgraph: vi.fn(),
  cancelOrExit: vi.fn(),
}));

interface Mods {
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}
const key = (k: string, mods: Mods = {}, extra: Partial<HotkeyEvent> = {}): HotkeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  preventDefault: vi.fn(),
  ...mods,
  ...extra,
});
const ctrl = { ctrlKey: true };

beforeEach(() => {
  vi.resetAllMocks();
  resetStores();
});

describe('parseHotkey', () => {
  it('reads modifiers and the key', () => {
    expect(parseHotkey('mod+shift+z')).toEqual([{ key: 'z', mod: true, shift: true, alt: false }]);
    expect(parseHotkey('alt+g')).toEqual([{ key: 'g', mod: false, shift: false, alt: true }]);
    expect(parseHotkey('v')).toEqual([{ key: 'v', mod: false, shift: false, alt: false }]);
  });

  it('is case-insensitive, ignores spaces around alternatives and reads several alternatives', () => {
    expect(parseHotkey('Mod+Shift+Z , MOD+y').map((c) => c.key)).toEqual(['z', 'y']);
    expect(parseHotkey('delete,backspace').map((c) => c.key)).toEqual(['delete', 'backspace']);
  });

  it('knows a few short names for keys, symbols and function keys', () => {
    expect(parseHotkey('esc')[0].key).toBe('escape');
    expect(parseHotkey('del')[0].key).toBe('delete');
    expect(parseHotkey('return')[0].key).toBe('enter');
    expect(parseHotkey('space')[0].key).toBe(' ');
    expect(parseHotkey('[')[0].key).toBe('[');
    expect(parseHotkey('mod+f5')[0].key).toBe('f5');
    expect(parseHotkey('arrowup')[0].key).toBe('arrowup');
  });

  it.each([
    ['', 'an alternative is empty'],
    ['z,,y', 'an alternative is empty'],
    ['mod+', '"mod+" has an empty part'],
    ['+z', '"+z" has an empty part'],
    ['mod++z', '"mod++z" has an empty part'],
    ['ctrl+z', '"ctrl" is not a modifier (use mod, shift or alt)'],
    ['mod+mod+z', '"mod" appears twice'],
    ['shift+mod+shift+z', '"shift" appears twice'],
    ['mod+shift', '"shift" is a modifier, not a key'],
    ['alt', '"alt" is a modifier, not a key'],
    ['mod+zz', '"zz" is not a key name'],
    ['dleete', '"dleete" is not a key name'],
    ['f13', '"f13" is not a key name'],
    ['f0', '"f0" is not a key name'],
    ['constructor', '"constructor" is not a key name'],
  ])('rejects %j', (spec, why) => {
    expect(() => parseHotkey(spec)).toThrow(`Invalid hotkey "${spec}": ${why}.`);
  });

  it('accepts every named key and F1 to F12, and nothing else of that shape', () => {
    for (const name of ['enter', 'escape', 'delete', 'backspace', 'tab', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end', 'pageup', 'pagedown']) {
      expect(parseHotkey(name)[0].key, name).toBe(name);
    }
    for (let n = 1; n <= 12; n += 1) expect(parseHotkey(`f${n}`)[0].key).toBe(`f${n}`);
    for (const bad of ['f21', 'f00', 'f01', 'f100', 'ff1']) expect(() => parseHotkey(bad), bad).toThrow('is not a key name');
  });
});

describe('matchesHotkey', () => {
  it('mod is Ctrl on Windows and Linux and Cmd on a Mac, and the other one does not count', () => {
    expect(matchesHotkey(key('z', ctrl), 'mod+z', false)).toBe(true);
    expect(matchesHotkey(key('z', { metaKey: true }), 'mod+z', false)).toBe(false);
    expect(matchesHotkey(key('z', { metaKey: true }), 'mod+z', true)).toBe(true);
    expect(matchesHotkey(key('z', ctrl), 'mod+z', true)).toBe(false);
    expect(matchesHotkey(key('z', { ctrlKey: true, metaKey: true }), 'mod+z', false)).toBe(false);
    expect(matchesHotkey(key('z', { ctrlKey: true, metaKey: true }), 'mod+z', true)).toBe(false);
  });

  it('modifiers must match exactly, in both directions', () => {
    expect(matchesHotkey(key('g'), 'g', false)).toBe(true);
    expect(matchesHotkey(key('G', { shiftKey: true }), 'g', false)).toBe(false);
    expect(matchesHotkey(key('G', { shiftKey: true }), 'shift+g', false)).toBe(true);
    expect(matchesHotkey(key('g'), 'shift+g', false)).toBe(false);
    expect(matchesHotkey(key('v', ctrl), 'v', false)).toBe(false);
    expect(matchesHotkey(key('v', { metaKey: true }), 'v', false)).toBe(false);
    expect(matchesHotkey(key('v', { altKey: true }), 'v', false)).toBe(false);
    expect(matchesHotkey(key('z', ctrl), 'mod+shift+z', false)).toBe(false);
    expect(matchesHotkey(key('Z', { ctrlKey: true, shiftKey: true }), 'mod+z', false)).toBe(false);
    expect(matchesHotkey(key('Z', { ctrlKey: true, shiftKey: true }), 'mod+shift+z', false)).toBe(true); // Shift reports an upper-case key
    expect(matchesHotkey(key('g', { altKey: true }), 'alt+g', false)).toBe(true);
  });

  it('any one alternative is enough', () => {
    expect(matchesHotkey(key('y', ctrl), 'mod+shift+z,mod+y', false)).toBe(true);
    expect(matchesHotkey(key('Backspace'), 'delete,backspace', false)).toBe(true);
    expect(matchesHotkey(key('Delete'), 'delete,backspace', false)).toBe(true);
    expect(matchesHotkey(key('x'), 'delete,backspace', false)).toBe(false);
  });

  it('matches named keys whatever their capitalization', () => {
    expect(matchesHotkey(key('Escape'), 'escape', false)).toBe(true);
    expect(matchesHotkey(key('Escape'), 'esc', false)).toBe(true);
    expect(matchesHotkey(key('Enter'), 'enter', false)).toBe(true);
    expect(matchesHotkey(key(' '), 'space', false)).toBe(true);
    expect(matchesHotkey(key('['), '[', false)).toBe(true);
  });

  it('an event without a key (autofill fires those) matches nothing', () => {
    const odd = { ...key('a'), key: undefined } as unknown as HotkeyEvent;
    expect(matchesHotkey(odd, 'a', false)).toBe(false);
    expect(handleHotkeyEvent(odd, { mode: 'edit', mac: false })).toBeNull();
  });

  it('dead keys and other keys never match', () => {
    expect(matchesHotkey(key('Dead'), 'd', false)).toBe(false);
    expect(matchesHotkey(key('Shift', { shiftKey: true }), 'shift+g', false)).toBe(false);
  });
});

describe('formatHotkey / hotkeyTitle', () => {
  it('shows the first alternative the way people write it', () => {
    expect(formatHotkey('mod+shift+z,mod+y', false)).toBe('Ctrl+Shift+Z');
    expect(formatHotkey('mod+z', false)).toBe('Ctrl+Z');
    expect(formatHotkey('alt+g', false)).toBe('Alt+G');
    expect(formatHotkey('delete,backspace', false)).toBe('Del');
    expect(formatHotkey('escape', false)).toBe('Esc');
    expect(formatHotkey('space', false)).toBe('Space');
    expect(formatHotkey('arrowleft', false)).toBe('←');
    expect(formatHotkey('[', false)).toBe('[');
    expect(formatHotkey('mod+f5', false)).toBe('Ctrl+F5');
  });

  it('writes out every named key', () => {
    const labels = Object.fromEntries(['enter', 'escape', 'delete', 'backspace', 'tab', 'space', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end', 'pageup', 'pagedown'].map((k) => [k, formatHotkey(k, false)]));
    expect(labels).toEqual({
      enter: 'Enter',
      escape: 'Esc',
      delete: 'Del',
      backspace: 'Backspace',
      tab: 'Tab',
      space: 'Space',
      arrowup: '↑',
      arrowdown: '↓',
      arrowleft: '←',
      arrowright: '→',
      home: 'Home',
      end: 'End',
      pageup: 'Page Up',
      pagedown: 'Page Down',
    });
  });

  it('uses symbols on a Mac', () => {
    expect(formatHotkey('mod+shift+z,mod+y', true)).toBe('⌘⇧Z');
    expect(formatHotkey('mod+s', true)).toBe('⌘S');
    expect(formatHotkey('alt+g', true)).toBe('⌥G');
    expect(formatHotkey('v', true)).toBe('V');
  });

  it('builds tooltip text from the table', () => {
    expect(hotkeyTitle('undo', false)).toBe('Undo (Ctrl+Z)');
    expect(hotkeyTitle('toggleSnap', false)).toBe('Snap to grid (Shift+G)');
    expect(hotkeyTitle('redo', true)).toBe('Redo (⌘⇧Z)');
    expect(hotkeyTitle('no.such.id', false)).toBe('no.such.id');
  });
});

describe('the shortcut table', () => {
  const defs = getHotkeys();

  it('has unique ids, labels, and keys that parse', () => {
    expect(new Set(defs.map((d) => d.id)).size).toBe(defs.length);
    for (const def of defs) {
      expect(def.label.trim()).not.toBe('');
      expect(def.modes.length).toBeGreaterThan(0);
      expect(() => parseHotkey(def.keys)).not.toThrow();
    }
  });

  it('never gives one key combination to two shortcuts that can be active together', () => {
    for (const mode of ['edit', 'view'] as const) {
      const seen = new Map<string, string>();
      for (const def of defs.filter((d) => d.modes.includes(mode))) {
        for (const c of parseHotkey(def.keys)) {
          const combo = `${c.mod ? 'mod+' : ''}${c.shift ? 'shift+' : ''}${c.alt ? 'alt+' : ''}${c.key}`;
          expect(seen.get(combo), `${combo} in ${mode} mode: ${def.id}`).toBeUndefined();
          seen.set(combo, def.id);
        }
      }
    }
  });

  it('avoids the keys browsers keep for themselves (new window, new tab, close tab)', () => {
    const combos = defs.flatMap((d) => parseHotkey(d.keys)).filter((c) => c.mod && !c.shift && !c.alt);
    expect(combos.map((c) => c.key).filter((k) => ['n', 't', 'w'].includes(k))).toEqual([]);
  });

  it('keeps the documented bindings', () => {
    expect(Object.fromEntries(defs.map((d) => [d.id, d.keys]))).toEqual({
      undo: 'mod+z',
      redo: 'mod+shift+z,mod+y',
      save: 'mod+s',
      open: 'mod+o',
      delete: 'delete,backspace',
      selectAll: 'mod+a',
      copy: 'mod+c',
      cut: 'mod+x',
      paste: 'mod+v',
      duplicate: 'mod+d',
      'nudge.left': 'arrowleft',
      'nudge.right': 'arrowright',
      'nudge.up': 'arrowup',
      'nudge.down': 'arrowdown',
      'nudge.left.big': 'shift+arrowleft',
      'nudge.right.big': 'shift+arrowright',
      'nudge.up.big': 'shift+arrowup',
      'nudge.down.big': 'shift+arrowdown',
      'arrange.forward': 'mod+]',
      'arrange.backward': 'mod+[',
      'arrange.front': 'mod+shift+arrowup',
      'arrange.back': 'mod+shift+arrowdown',
      'tool.select': 'v',
      'tool.multiSelect': 'm',
      'tool.createNode': 'n',
      'tool.createEdge': 'e',
      'tool.pan': 'h',
      zoomToFit: 'f',
      toggleGrid: 'g',
      toggleSnap: 'shift+g',
      toggleMode: 'mod+e',
      foldLeft: '[',
      foldRight: ']',
      enterSubgraph: 'enter',
      escape: 'escape',
    });
  });

  it('keeps the labels the toolbar shows', () => {
    expect(Object.fromEntries(defs.map((d) => [d.id, d.label]))).toEqual({
      undo: 'Undo',
      redo: 'Redo',
      save: 'Save',
      open: 'Open project',
      delete: 'Delete selection',
      selectAll: 'Select all',
      copy: 'Copy',
      cut: 'Cut',
      paste: 'Paste',
      duplicate: 'Duplicate selection',
      'nudge.left': 'Nudge left',
      'nudge.right': 'Nudge right',
      'nudge.up': 'Nudge up',
      'nudge.down': 'Nudge down',
      'nudge.left.big': 'Nudge left by 10',
      'nudge.right.big': 'Nudge right by 10',
      'nudge.up.big': 'Nudge up by 10',
      'nudge.down.big': 'Nudge down by 10',
      'arrange.forward': 'Bring forward',
      'arrange.backward': 'Send backward',
      'arrange.front': 'Bring to front',
      'arrange.back': 'Send to back',
      'tool.select': 'Select tool',
      'tool.multiSelect': 'Multi-select tool',
      'tool.createNode': 'Create node tool',
      'tool.createEdge': 'Create edge tool',
      'tool.pan': 'Pan tool',
      zoomToFit: 'Zoom to fit',
      toggleGrid: 'Show grid',
      toggleSnap: 'Snap to grid',
      toggleMode: 'Switch edit / view mode',
      foldLeft: 'Fold left panel',
      foldRight: 'Fold right panel',
      enterSubgraph: 'Enter subgraph',
      escape: 'Cancel / leave subgraph',
    });
  });

  it('only editing shortcuts are switched off in view mode', () => {
    const editOnly = defs.filter((d) => !d.modes.includes('view')).map((d) => d.id);
    expect(editOnly).toEqual([
      'delete',
      'selectAll',
      'copy',
      'cut',
      'paste',
      'duplicate',
      'nudge.left',
      'nudge.right',
      'nudge.up',
      'nudge.down',
      'nudge.left.big',
      'nudge.right.big',
      'nudge.up.big',
      'nudge.down.big',
      'arrange.forward',
      'arrange.backward',
      'arrange.front',
      'arrange.back',
      'tool.select',
      'tool.multiSelect',
      'tool.createNode',
      'tool.createEdge',
      'tool.pan',
      'toggleSnap',
    ]);
    expect(defs.filter((d) => !d.modes.includes('edit'))).toEqual([]);
  });

  it('only save works inside a text field; only undo, redo, delete, the nudges and forward / backward repeat while held', () => {
    expect(defs.filter((d) => d.inInputs).map((d) => d.id)).toEqual(['save']);
    expect(defs.filter((d) => d.repeat).map((d) => d.id)).toEqual([
      'undo',
      'redo',
      'delete',
      'nudge.left',
      'nudge.right',
      'nudge.up',
      'nudge.down',
      'nudge.left.big',
      'nudge.right.big',
      'nudge.up.big',
      'nudge.down.big',
      'arrange.forward',
      'arrange.backward',
    ]);
  });

  it('findHotkey respects the mode', () => {
    expect(findHotkey(key('v'), 'edit', defs, false)?.id).toBe('tool.select');
    expect(findHotkey(key('v'), 'view', defs, false)).toBeUndefined();
    expect(findHotkey(key('g'), 'view', defs, false)?.id).toBe('toggleGrid');
    expect(findHotkey(key('q'), 'edit', defs, false)).toBeUndefined();
  });
});

describe('handleHotkeyEvent', () => {
  const run = vi.fn();
  const def = (extra: Partial<HotkeyDef> = {}): HotkeyDef => ({ id: 'x', keys: 'x', label: 'Do X', modes: ['edit'], run, ...extra });
  const handle = (event: HotkeyEvent, defs: HotkeyDef[], mode: 'edit' | 'view' = 'edit') => handleHotkeyEvent(event, { mode, defs, mac: false });
  const input = (type?: string) => ({ tagName: 'INPUT', type });

  it('runs the shortcut, stops the browser from acting on the key, and returns the shortcut', () => {
    const event = key('x');
    const d = def();
    expect(handle(event, [d])).toBe(d);
    expect(run).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('leaves keys that are not shortcuts alone', () => {
    const event = key('q');
    expect(handle(event, [def()])).toBeNull();
    expect(run).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('respects the mode', () => {
    expect(handle(key('x'), [def()], 'view')).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('skips events somebody else already handled, and keys that belong to an input method', () => {
    expect(handle(key('x', {}, { defaultPrevented: true }), [def()])).toBeNull();
    expect(handle(key('x', {}, { isComposing: true }), [def()])).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ['a text field', input('text')],
    ['a field without a type', input()],
    ['a text area', { tagName: 'TEXTAREA' }],
    ['a select', { tagName: 'SELECT' }],
    ['a contenteditable element', { tagName: 'DIV', isContentEditable: true }],
  ])('does not take keys typed into %s (and does not block them)', (_name, target) => {
    const event = key('x', {}, { target });
    expect(handle(event, [def()])).toBeNull();
    expect(run).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('does take keys while a checkbox, a button or the page itself has focus', () => {
    for (const target of [input('checkbox'), input('range'), { tagName: 'BUTTON' }, { tagName: 'DIV', isContentEditable: false }, { tagName: 'CANVAS' }, null, undefined, 'odd']) {
      run.mockClear();
      expect(handle(key('x', {}, { target }), [def()])).not.toBeNull();
      expect(run).toHaveBeenCalledTimes(1);
    }
  });

  it('shortcuts marked inInputs work in a text field too', () => {
    const event = key('x', {}, { target: input('text') });
    expect(handle(event, [def({ inInputs: true })])).not.toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('Enter or Space typed into a text field still reaches a shortcut that works in fields', () => {
    const enter = def({ id: 'enter', keys: 'enter', inInputs: true });
    expect(handle(key('Enter', {}, { target: input('text') }), [enter])).toBe(enter);
    expect(handle(key('Enter', {}, { target: { tagName: 'TEXTAREA' } }), [enter])).toBe(enter);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('leaves Enter and Space to every kind of focused button-like input', () => {
    const enter = def({ id: 'enter', keys: 'enter' });
    for (const type of ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image', 'range', 'color']) {
      expect(handle(key('Enter', {}, { target: input(type) }), [enter]), type).toBeNull();
    }
    expect(run).not.toHaveBeenCalled();
  });

  it('leaves Enter and Space to a focused button, link or button-like element', () => {
    const enter = def({ id: 'enter', keys: 'enter', modes: ['edit', 'view'] });
    const space = def({ id: 'space', keys: 'space' });
    for (const target of [{ tagName: 'BUTTON' }, { tagName: 'A' }, { tagName: 'SUMMARY' }, input('checkbox'), { tagName: 'DIV', getAttribute: (n: string) => (n === 'role' ? 'button' : null) }]) {
      const event = key('Enter', {}, { target });
      expect(handle(event, [enter])).toBeNull();
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(handle(key(' ', {}, { target }), [space])).toBeNull();
    }
    expect(run).not.toHaveBeenCalled();
    expect(handle(key('Enter', {}, { target: { tagName: 'DIV', getAttribute: () => null } }), [enter])).toBe(enter);
    expect(handle(key('Enter', {}, { target: { tagName: 'CANVAS' } }), [enter])).toBe(enter);
  });

  it('a held key triggers only the first press, unless the shortcut repeats; the browser still never sees it', () => {
    const held = key('x', {}, { repeat: true });
    expect(handle(held, [def()])).toBeNull();
    expect(run).not.toHaveBeenCalled();
    expect(held.preventDefault).toHaveBeenCalledTimes(1);
    expect(handle(key('x', {}, { repeat: true }), [def({ repeat: true })])).not.toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('reports a shortcut that fails instead of throwing out of the key handler', () => {
    run.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(handle(key('x'), [def()])?.id).toBe('x');
    expect(useNotificationStore.getState().notifications.map((n) => [n.kind, n.text])).toEqual([['error', 'Do X failed: boom']]);
  });

  it('reports an asynchronous failure too', async () => {
    run.mockReturnValue(Promise.reject(new Error('later')));
    handle(key('x'), [def()]);
    await vi.waitFor(() => expect(useNotificationStore.getState().notifications.map((n) => n.text)).toEqual(['Do X failed: later']));
  });

  it('reports a failure that is not an Error', () => {
    run.mockImplementation(() => {
      throw 'plain text'; // eslint-disable-line @typescript-eslint/only-throw-error
    });
    handle(key('x'), [def()]);
    expect(useNotificationStore.getState().notifications.map((n) => n.text)).toEqual(['Do X failed: plain text']);
  });

  it('the first matching shortcut wins', () => {
    const first = vi.fn();
    const second = vi.fn();
    handle(key('x'), [def({ id: 'a', run: first }), def({ id: 'b', run: second })]);
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 0]);
  });
});

describe('isEditableTarget', () => {
  it('is false for things that are not elements', () => {
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(undefined)).toBe(false);
    expect(isEditableTarget('input')).toBe(false);
    expect(isEditableTarget({})).toBe(false);
    expect(isEditableTarget({ tagName: 5 })).toBe(false);
  });

  it('knows which input types take typed text', () => {
    for (const type of ['text', 'search', 'email', 'number', 'password', 'url', 'tel', 'date']) expect(isEditableTarget({ tagName: 'INPUT', type }), type).toBe(true);
    for (const type of ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']) expect(isEditableTarget({ tagName: 'INPUT', type }), type).toBe(false);
  });

  it('looks at the input type without caring about its case', () => {
    expect(isEditableTarget({ tagName: 'input', type: 'TEXT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'INPUT', type: 'number' })).toBe(true);
    expect(isEditableTarget({ tagName: 'INPUT', type: 'Checkbox' })).toBe(false);
    expect(isEditableTarget({ tagName: 'INPUT', type: 'color' })).toBe(false);
  });
});

describe('the real shortcuts run the right things', () => {
  const press = (k: string, mods: Mods = {}, mode: 'edit' | 'view' = useUiStore.getState().mode) => handleHotkeyEvent(key(k, mods), { mode, mac: false })?.id ?? null;

  it.each([
    ['z', ctrl, undo, 'undo'],
    ['Z', { ctrlKey: true, shiftKey: true }, redo, 'redo'],
    ['y', ctrl, redo, 'redo'],
    ['s', ctrl, saveProject, 'save'],
    ['o', ctrl, openProject, 'open'],
    ['Delete', {}, deleteSelection, 'delete'],
    ['Backspace', {}, deleteSelection, 'delete'],
    ['a', ctrl, selectAll, 'selectAll'],
    ['d', ctrl, duplicateSelection, 'duplicate'],
    ['f', {}, zoomToFit, 'zoomToFit'],
    ['Enter', {}, enterSelectedSubgraph, 'enterSubgraph'],
    ['Escape', {}, cancelOrExit, 'escape'],
  ] as const)('%s runs %s', (k, mods, action, id) => {
    expect(press(k, mods)).toBe(id);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('save and open still work in view mode (they act on the saved project), undo too', () => {
    useUiStore.setState({ mode: 'view' });
    expect(press('s', ctrl)).toBe('save');
    expect(press('o', ctrl)).toBe('open');
    expect(press('z', ctrl)).toBe('undo');
    expect(press('Delete')).toBeNull();
    expect(deleteSelection).not.toHaveBeenCalled();
  });

  it('keys that are typed into a field do not undo, delete or select', () => {
    for (const [k, mods] of [['z', ctrl], ['Delete', {}], ['Backspace', {}], ['a', ctrl]] as const) {
      expect(handleHotkeyEvent(key(k, mods, { target: { tagName: 'INPUT', type: 'text' } }), { mode: 'edit', mac: false })).toBeNull();
    }
    expect(undo).not.toHaveBeenCalled();
    expect(deleteSelection).not.toHaveBeenCalled();
    expect(selectAll).not.toHaveBeenCalled();
  });

  it('Ctrl+S inside a field still saves, and Ctrl+Z there stays with the field', () => {
    const target = { tagName: 'TEXTAREA' };
    const save = key('s', ctrl, { target });
    expect(handleHotkeyEvent(save, { mode: 'edit', mac: false })?.id).toBe('save');
    expect(save.preventDefault).toHaveBeenCalled();
    expect(saveProject).toHaveBeenCalledTimes(1);
    const zed = key('z', ctrl, { target });
    expect(handleHotkeyEvent(zed, { mode: 'edit', mac: false })).toBeNull();
    expect(zed.preventDefault).not.toHaveBeenCalled();
  });

  it.each([
    ['v', 'select'],
    ['m', 'multiSelect'],
    ['n', 'createNode'],
    ['e', 'createEdge'],
    ['h', 'pan'],
  ] as const)('%s picks the %s tool', (k, tool) => {
    expect(press(k)).not.toBeNull();
    expect(useUiStore.getState().activeTool).toBe(tool);
  });

  it('tools cannot be picked in view mode', () => {
    useUiStore.setState({ mode: 'view', activeTool: 'select' });
    expect(press('n')).toBeNull();
    expect(useUiStore.getState().activeTool).toBe('select');
  });

  it('g toggles the grid in either mode; shift+g toggles snapping while editing', () => {
    expect(useUiStore.getState().showGrid).toBe(true);
    press('g');
    expect(useUiStore.getState().showGrid).toBe(false);
    useUiStore.setState({ mode: 'view' });
    press('g');
    expect(useUiStore.getState().showGrid).toBe(true);
    expect(press('G', { shiftKey: true })).toBeNull();
    useUiStore.setState({ mode: 'edit' });
    expect(useUiStore.getState().snapToGrid).toBe(false);
    press('G', { shiftKey: true });
    expect(useUiStore.getState().snapToGrid).toBe(true);
    expect(useUiStore.getState().showGrid).toBe(true); // shift+g is not the grid shortcut
  });

  it('[ and ] fold the side panels', () => {
    expect(useUiStore.getState().leftPanel.open).toBe(true);
    press('[');
    expect(useUiStore.getState().leftPanel.open).toBe(false);
    expect(useUiStore.getState().rightPanel.open).toBe(true);
    press(']');
    expect(useUiStore.getState().rightPanel.open).toBe(false);
    press('[');
    expect(useUiStore.getState().leftPanel.open).toBe(true);
  });

  it('mod+e switches between edit and view mode, from the mode the app is in now', () => {
    expect(press('e', ctrl)).toBe('toggleMode');
    expect(useUiStore.getState().mode).toBe('view');
    expect(press('e', ctrl)).toBe('toggleMode');
    expect(useUiStore.getState().mode).toBe('edit');
    expect(useUiStore.getState().activeTool).toBe('select');
  });

  it('plain e is the edge tool, not the mode switch', () => {
    press('e');
    expect(useUiStore.getState().mode).toBe('edit');
    expect(useUiStore.getState().activeTool).toBe('createEdge');
  });

  it('a held-down undo keeps undoing, a held-down toggle does not flap', () => {
    handleHotkeyEvent(key('z', ctrl, { repeat: true }), { mode: 'edit', mac: false });
    handleHotkeyEvent(key('z', ctrl, { repeat: true }), { mode: 'edit', mac: false });
    expect(undo).toHaveBeenCalledTimes(2);
    handleHotkeyEvent(key('g', {}, { repeat: true }), { mode: 'edit', mac: false });
    expect(useUiStore.getState().showGrid).toBe(true);
  });

  it('on a Mac, Cmd is the modifier', () => {
    expect(handleHotkeyEvent(key('z', { metaKey: true }), { mode: 'edit', mac: true })?.id).toBe('undo');
    expect(handleHotkeyEvent(key('z', ctrl), { mode: 'edit', mac: true })).toBeNull();
    expect(undo).toHaveBeenCalledTimes(1);
  });
});
