import type { AppMode, ToolId } from '../../types';
import type { CanvasTool } from './CanvasTool';
import { createEdgeTool } from './createEdgeTool';
import { createNodeTool } from './createNodeTool';
import { createMultiSelectTool } from './multiSelectTool';
import { panTool } from './panTool';
import { selectTool } from './selectTool';
import { viewModeTool } from './viewModeTool';

const TOOLS: Record<ToolId, CanvasTool> = {
  select: selectTool,
  multiSelect: createMultiSelectTool('all'),
  multiSelectNodes: createMultiSelectTool('nodes'),
  multiSelectEdges: createMultiSelectTool('edges'),
  createNode: createNodeTool,
  createEdge: createEdgeTool,
  pan: panTool,
};

/** View mode always uses the view tool, regardless of the toolbar selection. */
export function getTool(mode: AppMode, toolId: ToolId): CanvasTool {
  return mode === 'view' ? viewModeTool : TOOLS[toolId];
}
