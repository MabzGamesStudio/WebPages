import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import type { HistoryEntry, HistorySnapshot, MutationMeta, Project, ProjectRecipe } from '../../types';

enablePatches();

type PostProcessor = (draft: Draft<Project>) => void;

interface OpenTransaction {
  label: string;
  meta: MutationMeta;
  patches: Patch[];
  inversePatches: Patch[];
}

export interface HistoryOptions {
  /** Max entries kept in the undo stack. */
  limit?: number;
  /** Consecutive same-`mergeKey` changes closer together than this collapse into one undo step. */
  mergeWindowMs?: number;
  /** Injectable clock (tests). */
  now?: () => number;
}

/**
 * Patch-based undo/redo for a Project (Immer produceWithPatches).
 *
 * One HistoryManager exists per mutation target:
 *   - the real project (edit mode), and
 *   - the view-mode sandbox (temporary edits; discarded with the sandbox).
 *
 * EVERYTHING that changes a project goes through `apply`: user tools, panel edits, presets,
 * imports, and scripts/triggers. Triggers get grouped via begin/endTransaction so that one
 * click that cascades into many changes is a single undo step.
 *
 * Post-processors run INSIDE the same recipe after the caller's changes (portal sync, registry
 * sync), so the derived changes are part of the same patches and therefore the same undo step.
 * Undo/redo replay patches only; they never re-run recipes or post-processors.
 */
export class HistoryManager {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private postProcessors: PostProcessor[] = [];
  private transaction: OpenTransaction | null = null;
  private transactionDepth = 0;
  private version = 0;
  private nextEntryId = 1;

  private readonly limit: number;
  private readonly mergeWindowMs: number;
  private readonly now: () => number;

  constructor(options: HistoryOptions = {}) {
    this.limit = options.limit ?? 500;
    this.mergeWindowMs = options.mergeWindowMs ?? 1000;
    this.now = options.now ?? Date.now;
  }

  /** Register a function that runs inside every recipe after the caller's changes. Order matters. */
  addPostProcessor(fn: PostProcessor): void {
    this.postProcessors.push(fn);
  }

  /**
   * Runs `recipe` (then the post-processors), records the patches and returns the next project.
   * A recipe that changes nothing returns the SAME project object and records nothing.
   * If the recipe throws, nothing is changed or recorded and the error propagates.
   */
  apply(project: Project, label: string, recipe: ProjectRecipe, meta: MutationMeta): Project {
    const [next, patches, inversePatches] = produceWithPatches(project, (draft) => {
      recipe(draft);
      for (const post of this.postProcessors) post(draft);
    });
    if (patches.length === 0) return project;

    if (this.transaction) {
      this.transaction.patches.push(...patches);
      this.transaction.inversePatches.unshift(...inversePatches);
    } else {
      this.record(label, meta, patches, inversePatches);
    }
    this.redoStack = [];
    this.version += 1;
    return next;
  }

  undo(project: Project): Project {
    if (this.transaction) return project;
    const entry = this.undoStack.pop();
    if (!entry) return project;
    this.redoStack.push(entry);
    this.version += 1;
    return applyPatches(project, entry.inversePatches);
  }

  redo(project: Project): Project {
    if (this.transaction) return project;
    const entry = this.redoStack.pop();
    if (!entry) return project;
    this.undoStack.push(entry);
    this.version += 1;
    return applyPatches(project, entry.patches);
  }

  /** Everything applied until the matching endTransaction() collapses into one HistoryEntry. Nestable. */
  beginTransaction(label: string, meta: MutationMeta): void {
    if (this.transactionDepth === 0) this.transaction = { label, meta, patches: [], inversePatches: [] };
    this.transactionDepth += 1;
  }

  endTransaction(): void {
    if (this.transactionDepth === 0 || !this.transaction) throw new Error('endTransaction() without beginTransaction()');
    this.transactionDepth -= 1;
    if (this.transactionDepth > 0) return;
    const { label, meta, patches, inversePatches } = this.transaction;
    this.transaction = null;
    if (patches.length > 0) {
      this.record(label, meta, patches, inversePatches);
      this.version += 1;
    }
  }

  /** Drops all history (on project load / sandbox reset). */
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.transaction = null;
    this.transactionDepth = 0;
    this.version += 1;
  }

  snapshot(): HistorySnapshot {
    return {
      canUndo: this.undoStack.length > 0 && !this.transaction,
      canRedo: this.redoStack.length > 0 && !this.transaction,
      undoLabel: this.undoStack.at(-1)?.label ?? null,
      redoLabel: this.redoStack.at(-1)?.label ?? null,
      version: this.version,
    };
  }

  private record(label: string, meta: MutationMeta, patches: Patch[], inversePatches: Patch[]): void {
    const timestamp = this.now();
    const last = this.undoStack.at(-1);
    const mergeable =
      meta.mergeKey !== undefined &&
      last !== undefined &&
      last.mergeKey === meta.mergeKey &&
      last.source === meta.source &&
      timestamp - last.timestamp <= this.mergeWindowMs;

    if (mergeable && last) {
      last.patches = [...last.patches, ...patches];
      last.inversePatches = [...inversePatches, ...last.inversePatches];
      last.label = label;
      last.timestamp = timestamp;
      return;
    }

    this.undoStack.push({
      id: `h${this.nextEntryId++}`,
      label,
      source: meta.source,
      timestamp,
      mergeKey: meta.mergeKey,
      patches,
      inversePatches,
    });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
  }
}
