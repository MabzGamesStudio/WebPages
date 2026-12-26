import { useMemo } from 'react';
import { createStyleResolver } from '../../../core/appearance/resolve';
import type { EdgeAppearance, GraphEdge, GraphNode, NodeAppearance } from '../../../types';
import { useActiveProject } from '../../../store/selectors';

/**
 * Objects store only the values they set explicitly; the editors must show what is actually
 * drawn, so they read the resolved look (project defaults + tag styles + own overrides).
 * With several objects selected the first one is shown and every change applies to all of them.
 */
export function useResolvedNode(node: GraphNode | undefined): NodeAppearance | undefined {
  const project = useActiveProject();
  return useMemo(() => (node ? createStyleResolver(project).node(node) : undefined), [project, node]);
}

export function useResolvedEdge(edge: GraphEdge | undefined): EdgeAppearance | undefined {
  const project = useActiveProject();
  return useMemo(() => (edge ? createStyleResolver(project).edge(edge) : undefined), [project, edge]);
}
