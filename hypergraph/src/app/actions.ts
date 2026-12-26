/**
 * App-level commands shared by the toolbar, hotkeys and menus. Components call these instead of
 * talking to stores/engines directly, so each command has exactly one implementation.
 *
 * Problems the person should know about ("Could not save: ...") are shown with `notify`; the
 * commands do not throw for those. The one exception is `insertPreset`, which throws
 * PresetConfigError so the form that asked can show the message next to its field.
 */
import type { LoadResult } from '../core/io/serialize';
import type { GraphEdge, GraphNode, Id, ObjectRef, PresetConfig, Project, ProjectSummary, Vec2, Viewport } from '../types';
import { projectsApi } from '../api/client';
import { createStyleResolver } from '../core/appearance/resolve';
import { getViewBounds } from '../core/geometry/bounds';
import { fitToBounds, visibleWorldRect } from '../core/geometry/viewport';
import { snapToGrid, stepOnGrid } from '../core/geometry/snap';
import { exportProjectFile, importProjectFile } from '../core/io/importExport';
import { loadProjectFromJson, serializeProject } from '../core/io/serialize';
import { planDuplicate } from '../core/model/duplicate';
import { addMany, countNodes, moveObjects, nodeLimitMessage, removeObjects, reorder } from '../core/model/mutations';
import { getObject, own } from '../core/model/queries';
import { planPresetInsertion, PresetConfigError } from '../core/presets';
import { confirmDialog } from '../platform/dialogs';
import { newId } from '../utils/id';
import { useConsoleStore } from '../store/consoleStore';
import { useDialogStore } from '../store/dialogStore';
import { animationEngine } from '../store/engines';
import { useInteractionStore } from '../store/interactionStore';
import { switchMode } from '../store/modeController';
import { getActiveProject, mutateActive, redoActive, undoActive } from '../store/mutator';
import { currentViewIdNow, exitSubgraph as exitCurrentSubgraph, enterSubgraph, resetNavigation } from '../store/navigationController';
import { notify } from '../store/notificationStore';
import { useProjectStore } from '../store/projectStore';
import { useSelectionStore } from '../store/selectionStore';
import { useUiStore } from '../store/uiStore';
import { useViewportStore } from '../store/viewportStore';

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Space (CSS px) kept free around the content by "zoom to fit". */
export const ZOOM_FIT_PADDING = 48;

/* history */
export const undo = (): void => undoActive();
export const redo = (): void => redoActive();

/* ------------------------------------------------------------ project files */

/** True when it is fine to throw the open project away: nothing unsaved, or the person agreed. */
function confirmDiscard(): boolean {
  return !useProjectStore.getState().dirty || confirmDialog('You have unsaved changes. Discard them?');
}

/** Runs `replace` (which must put another project in the store) and resets everything that belonged to the old one. */
function replaceProject(replace: () => void): void {
  switchMode('edit');
  replace();
  animationEngine.clear();
  useViewportStore.getState().reset();
  useConsoleStore.getState().clear();
  useInteractionStore.getState().setHover(null);
  resetNavigation();
}

function reportLoad(name: string, result: LoadResult): void {
  const notes: string[] = [];
  if (result.migratedFrom !== null) notes.push(`upgraded from file version ${result.migratedFrom}`);
  if (result.issues.length > 0) notes.push(`${plural(result.issues.length, 'problem')} in the file ${result.issues.length === 1 ? 'was' : 'were'} repaired`);
  notify.success(notes.length === 0 ? `Opened "${name}"` : `Opened "${name}" (${notes.join('; ')})`);
}

/** Asks first when there are unsaved changes, then starts an empty project. */
export function newProject(): void {
  if (!confirmDiscard()) return;
  replaceProject(() => useProjectStore.getState().newProject());
}

/** Saves run one after another, so an autosave and a click on "Save" cannot overtake each other. */
let saveQueue: Promise<unknown> = Promise.resolve();

export interface SaveOptions {
  /** Skip the "Saved" message (autosave). */
  quiet?: boolean;
  /** Receives the failure message instead of the notification list, so the caller can decide how often to bother the person. */
  onError?(message: string): void;
}

/**
 * Saves the open project (never the view-mode sandbox) to the local server and clears the unsaved
 * flag, unless the project changed while the request was running. Resolves true when it was saved.
 * Failures are reported as a notification unless `onError` takes them.
 */
export function saveProject(options: SaveOptions = {}): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    const saving = useProjectStore.getState().project;
    try {
      const document: Project = { ...saving, updatedAt: new Date().toISOString() };
      serializeProject(document); // refuses what a file cannot hold faithfully (a NaN position...) before anything is sent
      await projectsApi.save(document);
    } catch (error) {
      const message = `Could not save: ${messageOf(error)}`;
      if (options.onError) options.onError(message);
      else notify.error(message);
      return false;
    }
    if (useProjectStore.getState().project === saving) useProjectStore.getState().markSaved();
    if (!options.quiet) notify.success(`Saved "${saving.name}"`);
    return true;
  };
  const result = saveQueue.then(run);
  saveQueue = result;
  return result;
}

/** Lists the projects on the server and opens the picker dialog (which calls `openProjectById`). */
export async function openProject(): Promise<void> {
  try {
    const projects = await projectsApi.list();
    if (projects.length === 0) {
      notify.info('There are no saved projects yet.');
      return;
    }
    useDialogStore.getState().open({ kind: 'openProject', projects });
  } catch (error) {
    notify.error(`Could not list the saved projects: ${messageOf(error)}`);
  }
}

/** Loads one saved project (migrated, validated, repaired). Asks first when there are unsaved changes. Resolves true when it opened. */
export async function openProjectById(id: string): Promise<boolean> {
  if (!confirmDiscard()) return false;
  const before = useProjectStore.getState().project;
  try {
    const result = loadProjectFromJson(JSON.stringify(await projectsApi.load(id)));
    if (useProjectStore.getState().project !== before && !confirmDiscard()) return false; // edited while the file was loading
    replaceProject(() => useProjectStore.getState().loadProject(result.project));
    useDialogStore.getState().close();
    reportLoad(result.project.name, result);
    return true;
  } catch (error) {
    notify.error(`Could not open the project: ${messageOf(error)}`);
    return false;
  }
}

/** The summary saved most recently (a date that cannot be read counts as oldest; ties keep the server's order). */
function newestOf(projects: readonly ProjectSummary[]): ProjectSummary | undefined {
  const time = (p: ProjectSummary): number => (Number.isNaN(Date.parse(p.updatedAt)) ? -Infinity : Date.parse(p.updatedAt));
  return projects.reduce<ProjectSummary | undefined>((best, p) => (best === undefined || time(p) > time(best) ? p : best), undefined);
}

/**
 * Startup: opens the project saved most recently, quietly (a message only when the file had to be
 * upgraded or repaired). Changes nothing when there are no saved projects, when the person has
 * already started on something else, or once `signal` is aborted. Never rejects.
 */
export async function openLatestProject(options: { signal?: AbortSignal } = {}): Promise<boolean> {
  const initial = useProjectStore.getState().project;
  const stale = (): boolean => options.signal?.aborted === true || useProjectStore.getState().project !== initial;
  try {
    const newest = newestOf(await projectsApi.list());
    if (!newest || stale()) return false;
    const result = loadProjectFromJson(JSON.stringify(await projectsApi.load(newest.id)));
    if (stale()) return false;
    replaceProject(() => useProjectStore.getState().loadProject(result.project));
    if (result.migratedFrom !== null || result.issues.length > 0) reportLoad(result.project.name, result);
    return true;
  } catch (error) {
    if (!stale()) notify.error(`Could not open your last project: ${messageOf(error)} (starting with an empty project)`);
    return false;
  }
}

/**
 * Picks a .json file and opens it as a NEW project (it gets a fresh id, so saving can never
 * overwrite the saved project it was exported from). It counts as unsaved until saved.
 */
export async function importProject(): Promise<void> {
  let result: LoadResult | null;
  try {
    result = await importProjectFile();
  } catch (error) {
    notify.error(`Could not import the file: ${messageOf(error)}`);
    return;
  }
  if (!result || !confirmDiscard()) return;
  const project: Project = { ...result.project, id: newId('proj_') };
  replaceProject(() => {
    useProjectStore.getState().loadProject(project);
    useProjectStore.getState().markDirty();
  });
  reportLoad(project.name, result);
}

/** Downloads the open project as a .json file. */
export async function exportProject(): Promise<void> {
  try {
    await exportProjectFile(useProjectStore.getState().project);
  } catch (error) {
    notify.error(`Could not export the project: ${messageOf(error)}`);
  }
}

/* ------------------------------------------------------------------ editing */

export function selectedRefs(): ObjectRef[] {
  const { nodeIds, edgeIds } = useSelectionStore.getState();
  return [...nodeIds.map((id): ObjectRef => ({ kind: 'node', id })), ...edgeIds.map((id): ObjectRef => ({ kind: 'edge', id }))];
}

const selectNew = (nodes: GraphNode[], edges: GraphEdge[]): void =>
  useSelectionStore.getState().set([...nodes.map((n): ObjectRef => ({ kind: 'node', id: n.id })), ...edges.map((e): ObjectRef => ({ kind: 'edge', id: e.id }))]);

/**
 * Deletes the selected objects (with the edges that touch deleted nodes and the subgraphs they
 * own) as one undoable step. Locked objects and portal nodes stay, stay selected, and are reported.
 */
export function deleteSelection(): void {
  const refs = selectedRefs();
  if (refs.length === 0) return;
  let skipped: ObjectRef[] = [];
  mutateActive(`Delete ${plural(refs.length, 'object')}`, (draft) => {
    skipped = removeObjects(draft, currentViewIdNow(), refs).skipped;
  });
  useSelectionStore.getState().set(skipped);
  if (skipped.length > 0) notify.info(`${plural(skipped.length, 'object')} could not be deleted: ${skipped.length === 1 ? 'it is' : 'they are'} locked or automatic portal nodes.`);
}

/**
 * Copies the selected objects, with the connections between them, a little to the lower right, as
 * one undoable step, and selects the copies. Subgraphs are not copied.
 */
export function duplicateSelection(): void {
  const refs = selectedRefs();
  if (refs.length === 0) return;
  const viewId = currentViewIdNow();
  const view = own(getActiveProject().views, viewId);
  if (!view) return;
  const plan = planDuplicate(view, refs);
  if (plan.nodes.length === 0) {
    notify.info('Select at least one node to duplicate (an edge needs both of its nodes).');
    return;
  }
  mutateActive(`Duplicate ${plural(plan.nodes.length + plan.edges.length, 'object')}`, (draft) => addMany(draft, viewId, plan.nodes, plan.edges));
  selectNew(plan.nodes, plan.edges);
  if (plan.withoutSubgraph.length > 0) notify.info('Subgraphs are not copied: the copies start without one.');
}

/** Pixels (or grid cells, with snapping on) one arrow-key press moves the selection; Shift multiplies it. */
export const NUDGE_BIG_FACTOR = 10;

/**
 * Moves the selection one step in `direction` (each axis -1, 0 or 1): 1 world unit, or to the next
 * grid line when snapping is on; `big` (Shift) takes 10 steps. Locked objects stay. Held-down keys
 * and quick presses merge into one undo step.
 */
export function nudgeSelection(direction: Vec2, big = false): void {
  const refs = selectedRefs();
  if (refs.length === 0) return;
  const viewId = currentViewIdNow();
  const project = getActiveProject();
  const view = own(project.views, viewId);
  if (!view) return;

  const cells = big ? NUDGE_BIG_FACTOR : 1;
  const snapping = useUiStore.getState().snapToGrid;
  const grid = project.settings.gridSize;
  const anchor = refs.map((ref) => (ref.kind === 'node' ? own(view.nodes, ref.id) : undefined)).find((node) => node !== undefined && !node.locked);

  let delta: Vec2;
  if (snapping && anchor) {
    // the first node lands on a grid line and everything else keeps its offset to it
    const axis = (value: number, dir: number): number => (dir === 0 ? 0 : stepOnGrid(value, dir > 0 ? 1 : -1, grid, cells) - value);
    delta = { x: axis(anchor.position.x, direction.x), y: axis(anchor.position.y, direction.y) };
  } else {
    const unit = (snapping ? grid : 1) * cells;
    delta = { x: direction.x * unit, y: direction.y * unit };
  }
  if (delta.x === 0 && delta.y === 0) return;
  mutateActive(`Nudge ${plural(refs.length, 'object')}`, (draft) => moveObjects(draft, viewId, refs, delta), { source: 'user', mergeKey: 'nudge' });
}

export type ArrangeWhere = 'front' | 'back' | 'forward' | 'backward';

const ARRANGE_LABELS: Readonly<Record<ArrangeWhere, string>> = {
  front: 'Bring to front',
  back: 'Send to back',
  forward: 'Bring forward',
  backward: 'Send backward',
};

/** Changes the draw order (and which object wins a click) of the selection, as one undoable step. */
export function arrangeSelection(where: ArrangeWhere): void {
  const { nodeIds, edgeIds } = useSelectionStore.getState();
  const ids = [...nodeIds, ...edgeIds];
  if (ids.length === 0) return;
  const viewId = currentViewIdNow();
  mutateActive(ARRANGE_LABELS[where], (draft) => reorder(draft, viewId, ids, where));
}

export function selectAll(): void {
  const view = own(getActiveProject().views, currentViewIdNow());
  if (view) useSelectionStore.getState().selectAll(view);
}

/* ------------------------------------------------- camera + navigation (both modes) */

/** The camera the renderer uses for a view: what the person left it at, else the view's own start. */
export function cameraOf(viewId: Id): Viewport {
  const view = own(getActiveProject().views, viewId);
  return useViewportStore.getState().get(viewId, view?.initialViewport);
}

/** Shows everything in the visible view, centered, with some room around it. An empty view returns to its start camera. */
export function zoomToFit(): void {
  const project = getActiveProject();
  const viewId = currentViewIdNow();
  const view = own(project.views, viewId);
  if (!view) return;
  const bounds = getViewBounds(view, createStyleResolver(project), cameraOf(viewId).zoom);
  if (!bounds) {
    resetCamera();
    return;
  }
  const { canvasSize } = useViewportStore.getState();
  useViewportStore.getState().set(viewId, fitToBounds(bounds, canvasSize, ZOOM_FIT_PADDING, project.settings.zoomLimits));
}

/** Goes back to the camera the view starts with (its `initialViewport`). */
export function resetCamera(): void {
  const view = own(getActiveProject().views, currentViewIdNow());
  if (view) useViewportStore.getState().set(view.id, { ...view.initialViewport });
}

/**
 * Enters the subgraph of the single selected object or, with nothing (or several things) selected,
 * of the node or edge under the pointer. Says so when the object has no subgraph.
 */
export function enterSelectedSubgraph(): void {
  const selected = selectedRefs();
  const hover = useInteractionStore.getState().hover;
  const target: ObjectRef | null =
    selected.length === 1 ? selected[0] : hover && (hover.kind === 'node' || hover.kind === 'edge') ? { kind: hover.kind, id: hover.id } : null;
  if (!target) return;
  const view = own(getActiveProject().views, currentViewIdNow());
  const object = view ? getObject(view, target) : undefined;
  if (!object) return;
  if (!object.subgraph) {
    notify.info(`"${object.name}" has no subgraph. Add one from its settings.`);
    return;
  }
  enterSubgraph(target);
}

export function exitSubgraph(): void {
  exitCurrentSubgraph();
}

/**
 * Escape. One key, one thing per press, from the most temporary state outwards: close the open
 * dialog, else drop an edge or marquee being drawn, else clear the selection, else go up one level
 * (a no-op at the root). The canvas tools do not handle Escape themselves, so the two meanings
 * (cancel, leave the subgraph) never fire together.
 */
export function cancelOrExit(): void {
  if (useDialogStore.getState().dialog) {
    useDialogStore.getState().close();
    return;
  }
  const interaction = useInteractionStore.getState();
  if (interaction.edgeDraft || interaction.marquee) {
    interaction.setEdgeDraft(null);
    interaction.setMarquee(null);
    return;
  }
  const selection = useSelectionStore.getState();
  if (selection.nodeIds.length > 0 || selection.edgeIds.length > 0) {
    selection.clear();
    return;
  }
  exitCurrentSubgraph();
}

/* ------------------------------------------------------------------ presets */

/**
 * Adds a preset to the active view as ONE undoable step and selects what it created. `origin` is
 * the world point the result is centered on (default: the center of the visible plane, snapped to
 * the grid when snapping is on). Throws PresetConfigError for an unusable config (show its
 * message); nothing is created then.
 */
export function insertPreset(presetId: string, config: PresetConfig, origin?: Vec2): void {
  const project = getActiveProject();
  const viewId = currentViewIdNow();
  let at = origin;
  if (!at) {
    const visible = visibleWorldRect(cameraOf(viewId), useViewportStore.getState().canvasSize);
    at = { x: visible.x + visible.w / 2, y: visible.y + visible.h / 2 };
    if (useUiStore.getState().snapToGrid) at = snapToGrid(at, project.settings.gridSize);
  }
  const plan = planPresetInsertion(presetId, config, viewId, at);
  const total = countNodes(project) + plan.totalNodes;
  if (total > project.settings.maxNodes) throw new PresetConfigError(nodeLimitMessage(total, project.settings.maxNodes));
  mutateActive(plan.label, plan.recipe, plan.meta);
  useSelectionStore.getState().set([...plan.nodeIds.map((id): ObjectRef => ({ kind: 'node', id })), ...plan.edgeIds.map((id): ObjectRef => ({ kind: 'edge', id }))]);
  // the view-mode sandbox is copied from the project, so it already contains what was just added
  if (plan.opensInViewMode) switchMode('view');
}
