/** Test helper: a project + history wired exactly like the stores wire them (portals + registry post-processors). */
import type { GraphEdge, GraphNode, GraphView, Id, MutationMeta, Project, ProjectRecipe } from '../../types';
import { createProjectHistory } from '../history/createHistory';
import { createEdgeBetween, createEmptyProject, createNode } from '../model/factories';
import { addEdge, addNode } from '../model/mutations';

export function createHarness(options: { now?: () => number } = {}) {
  const history = createProjectHistory(options);
  let project = createEmptyProject();
  const rootId = project.rootViewId;

  const run = (label: string, recipe: ProjectRecipe, meta: MutationMeta = { source: 'user' }): Project => {
    project = history.apply(project, label, recipe, meta);
    return project;
  };

  return {
    history,
    rootId,
    get project(): Project {
      return project;
    },
    set project(next: Project) {
      project = next;
    },
    run,
    undo: () => (project = history.undo(project)),
    redo: () => (project = history.redo(project)),
    view: (id: Id = rootId): GraphView => project.views[id],
    /** Adds a named node at a position; returns it. */
    node(name: string, x = 0, y = 0, viewId: Id = rootId): GraphNode {
      const node = createNode({ x, y }, { name });
      run(`Add ${name}`, (d) => addNode(d, viewId, node));
      return node;
    },
    /** Adds a directed edge between two existing nodes; returns it. */
    edge(tail: GraphNode, head: GraphNode, name = 'Edge', viewId: Id = rootId): GraphEdge {
      const edge = createEdgeBetween(tail, head, { name });
      run(`Add ${name}`, (d) => addEdge(d, viewId, edge));
      return edge;
    },
  };
}

export function portalsOf(project: Project, viewId: Id): GraphNode[] {
  return Object.values(project.views[viewId].nodes).filter((n) => n.portal !== null);
}
