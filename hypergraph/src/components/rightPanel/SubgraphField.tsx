import { useMemo } from 'react';
import { getDescendantViewIds, buildOwnerMap, own } from '../../core/model/queries';
import { createSubgraph, setSubgraph } from '../../core/model/mutations';
import { enterSubgraph, currentViewIdNow } from '../../store/navigationController';
import { notify } from '../../store/notificationStore';
import { mutateActive } from '../../store/mutator';
import { useActiveProject } from '../../store/selectors';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import type { InspectorTabProps } from './selectionTypes';

const NONE = '';

/**
 * The selected object's subgraph: the view that opens when you go "into" it. Choose an existing
 * view, create a new empty one, unlink, or open it. A view can belong to one object only, so
 * views that are the root, already owned, or would nest into themselves are not offered.
 * One object at a time: links are 1:1, so a multi-selection cannot share one.
 */
export function SubgraphField({ selection }: InspectorTabProps) {
  const project = useActiveProject();
  const objects = [...selection.nodes, ...selection.edges];
  const object = objects.length === 1 ? objects[0] : undefined;

  const options = useMemo(() => {
    if (!object) return [];
    const viewId = currentViewIdNow();
    const owners = buildOwnerMap(project);
    const ownRef = { kind: object.kind, id: object.id };
    return Object.values(project.views)
      .filter((view) => {
        if (view.id === project.rootViewId || view.id === viewId) return false;
        const owner = owners.get(view.id);
        if (owner && !(owner.ref.kind === ownRef.kind && owner.ref.id === ownRef.id)) return false;
        return !getDescendantViewIds(project, view.id).includes(viewId);
      })
      .map((view) => ({ value: view.id, label: view.name }));
  }, [project, object]);

  if (!object) return <p className="hg-hint">Select a single node or edge to give it a subgraph.</p>;
  if (object.kind === 'node' && object.portal) return <p className="hg-hint">Portal nodes stand for something outside this view and cannot hold a subgraph.</p>;

  const ref = { kind: object.kind, id: object.id } as const;
  const linked = object.subgraph !== null && own(project.views, object.subgraph) !== undefined;

  const link = (target: string): void => {
    let failure: string | null = null;
    mutateActive(target === NONE ? 'Unlink subgraph' : 'Link subgraph', (draft) => {
      const result = setSubgraph(draft, currentViewIdNow(), ref, target === NONE ? null : target);
      if (!result.ok) failure = result.reason;
    });
    if (failure) notify.error(failure);
  };

  return (
    <div className="hg-subgraph-field">
      <Select
        value={linked ? object.subgraph! : NONE}
        options={[{ value: NONE, label: 'None' }, ...options]}
        onChange={link}
      />
      <span className="hg-row">
        {!linked && (
          <Button onClick={() => mutateActive('Create subgraph', (draft) => void createSubgraph(draft, currentViewIdNow(), ref))}>
            Create new subgraph
          </Button>
        )}
        {linked && <Button variant="primary" onClick={() => enterSubgraph(ref)}>Open</Button>}
        {linked && <Button onClick={() => link(NONE)}>Unlink</Button>}
      </span>
      {linked && <p className="hg-hint">Linked views get automatic portal nodes for the {object.kind === 'node' ? 'edges entering and leaving this node' : 'two ends of this edge'}.</p>}
    </div>
  );
}
