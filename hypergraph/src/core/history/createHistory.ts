import { syncPortals } from '../model/portals';
import { syncRegistry } from '../registry/projectRegistry';
import { HistoryManager, type HistoryOptions } from './historyManager';

/**
 * The one way to build a history for a Project. Wires the derived-state post-processors in
 * the required order: portals first (they add/remove/rename nodes), then the registry (which
 * counts what the portals left behind). Both stores (real project + view sandbox) use this.
 */
export function createProjectHistory(options?: HistoryOptions): HistoryManager {
  const history = new HistoryManager(options);
  history.addPostProcessor(syncPortals);
  history.addPostProcessor(syncRegistry);
  return history;
}
