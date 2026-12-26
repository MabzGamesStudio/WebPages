import { useMemo } from 'react';
import type { GraphView, Id, ObjectRef, Project } from '../../types';
import { addView, removeView, renameView, setSubgraph } from '../../core/model/mutations';
import { buildOwnerMap, getDescendantViewIds, own } from '../../core/model/queries';
import { goToView } from '../../store/navigationController';
import { mutateActive } from '../../store/mutator';
import { notify } from '../../store/notificationStore';
import { useActiveProject, useSelectedObjects } from '../../store/selectors';
import { currentViewIdNow } from '../../store/navigationController';
import { useNavigationStore } from '../../store/navigationStore';
import { currentViewId } from '../../core/navigation/graphPath';
import { Button } from '../common/Button';
import { TextInput } from '../common/TextInput';

interface Row {
  view: GraphView;
  depth: number;
  /** The object whose subgraph this is; undefined for the root and for unowned views. */
  ownerName?: string;
}

/** Views reachable from the root in tree order (depth first), then the ones no object owns. */
function buildRows(project: Project): { tree: Row[]; unowned: Row[] } {
  const owners = buildOwnerMap(project);
  const seen = new Set<Id>();
  const tree: Row[] = [];

  const visit = (view: GraphView, depth: number): void => {
    if (seen.has(view.id)) return;
    seen.add(view.id);
    const owner = owners.get(view.id);
    const holder = owner ? own(project.views, owner.viewId) : undefined;
    const object = owner && holder ? (owner.ref.kind === 'node' ? own(holder.nodes, owner.ref.id) : own(holder.edges, owner.ref.id)) : undefined;
    tree.push({ view, depth, ownerName: object ? object.name || object.id : undefined });
    for (const id of view.zOrder) {
      const child = (own(view.nodes, id) ?? own(view.edges, id))?.subgraph;
      const childView = child ? own(project.views, child) : undefined;
      if (childView) visit(childView, depth + 1);
    }
  };

  const root = own(project.views, project.rootViewId);
  if (root) visit(root, 0);
  const unowned = Object.values(project.views).filter((v) => !seen.has(v.id)).map((view): Row => ({ view, depth: 0 }));
  return { tree, unowned };
}

/** Beyond this many, only the surroundings of the open view are listed (codebase graphs make thousands). */
const MAX_ROWS = 200;

/** The rows from the root down to `shown`, plus the views directly inside it, from a depth-first list. */
function nearby(rows: Row[], shown: Id): Row[] {
  const at = Math.max(0, rows.findIndex((row) => row.view.id === shown));
  const path: Row[] = [];
  for (let i = at, depth = rows[at].depth; i >= 0; i -= 1) {
    if (rows[i].depth === depth) {
      path.unshift(rows[i]);
      depth -= 1;
    }
  }
  const children: Row[] = [];
  for (let i = at + 1; i < rows.length && rows[i].depth > rows[at].depth; i += 1) {
    if (rows[i].depth === rows[at].depth + 1) children.push(rows[i]);
  }
  return [...path, ...children.slice(0, MAX_ROWS)];
}

/**
 * The project's views as a tree: the root, the subgraph of every object that has one (indented
 * under the view that holds it), and views no object owns yet. Open one, rename it, add an empty
 * one, delete one (and everything nested in it), or give an unowned view to the selected object.
 */
export function ViewsTab() {
  const project = useActiveProject();
  const path = useNavigationStore((s) => s.path);
  const selected = useSelectedObjects();
  const shown = path.length > 0 ? currentViewId(path) : project.rootViewId;
  const { tree: all, unowned } = useMemo(() => buildRows(project), [project]);
  const tree = useMemo(() => (all.length > MAX_ROWS ? nearby(all, shown) : all), [all, shown]);

  const single: ObjectRef | undefined = (() => {
    const all = [...selected.nodes.map((n): ObjectRef => ({ kind: 'node', id: n.id })), ...selected.edges.map((e): ObjectRef => ({ kind: 'edge', id: e.id }))];
    return all.length === 1 ? all[0] : undefined;
  })();
  const selectedObject = single ? (single.kind === 'node' ? selected.nodes[0] : selected.edges[0]) : undefined;

  const remove = (view: GraphView): void => {
    const nested = getDescendantViewIds(project, view.id).length;
    const what = nested > 0 ? `"${view.name}" and the ${nested} view${nested === 1 ? '' : 's'} inside it` : `"${view.name}"`;
    if (!window.confirm(`Delete ${what}? Undo brings it back.`)) return;
    mutateActive('Delete view', (draft) => void removeView(draft, view.id));
  };

  const link = (view: GraphView): void => {
    if (!single) return;
    let failure: string | null = null;
    mutateActive('Link subgraph', (draft) => {
      const result = setSubgraph(draft, currentViewIdNow(), single, view.id);
      if (!result.ok) failure = result.reason;
    });
    if (failure) notify.error(failure);
  };

  const renderRow = ({ view, depth, ownerName }: Row, orphan: boolean) => (
    <li key={view.id} className={`hg-views__row${view.id === shown ? ' is-current' : ''}`} style={{ paddingLeft: 4 + depth * 14 }}>
      <TextInput value={view.name} onCommit={(name) => name.trim() && mutateActive('Rename view', (draft) => renameView(draft, view.id, name.trim()), { source: 'user' })} />
      {ownerName && <span className="hg-hint hg-views__owner" title="The object this view belongs to">in {ownerName}</span>}
      <span className="hg-row hg-row--tight">
        {!orphan && <Button title="Open this view" disabled={view.id === shown} onClick={() => goToView(view.id)}>Open</Button>}
        {orphan && <Button title={single ? 'Make this the selected object’s subgraph' : 'Select one object first'} disabled={!single || selectedObject?.kind === 'node' && selectedObject.portal !== null} onClick={() => link(view)}>Link</Button>}
        {view.id !== project.rootViewId && <Button variant="danger" title="Delete view" onClick={() => remove(view)}>×</Button>}
      </span>
    </li>
  );

  return (
    <div className="hg-views">
      {tree.length < all.length && <p className="hg-hint">{all.length} views: showing the way to the open one and what is directly inside it.</p>}
      <ul className="hg-views__list">{tree.map((row) => renderRow(row, false))}</ul>
      {unowned.length > 0 && (
        <>
          <h4 className="hg-section-title">Not linked to any object</h4>
          <p className="hg-hint">These cannot be opened by clicking through. Link one to the selected object.</p>
          <ul className="hg-views__list">{unowned.map((row) => renderRow(row, true))}</ul>
        </>
      )}
      <Button onClick={() => mutateActive('Add view', (draft) => void addView(draft, `View ${Object.keys(project.views).length + 1}`), { source: 'user' })}>+ New empty view</Button>
    </div>
  );
}
