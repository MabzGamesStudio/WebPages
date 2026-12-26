import type { GraphEdge, GraphNode } from '../../types';

/** What every inspector tab receives. */
export interface InspectorSelection {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface InspectorTabProps {
  selection: InspectorSelection;
}
