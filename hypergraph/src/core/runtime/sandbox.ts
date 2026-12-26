import type { Project } from '../../types';
import { deepClone } from '../../utils/deepMerge';

/**
 * View mode never edits the real project. Entering view mode clones it into a sandbox;
 * all view-mode changes (user clicks, triggers, scripts) mutate the sandbox and are
 * discarded when leaving view mode or pressing "Reset view session".
 */
export function createSandbox(project: Project): Project {
  return deepClone(project);
}
