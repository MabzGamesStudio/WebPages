import type { RightTabId } from '../../types';
import { useSelectedObjects } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { Tabs } from '../common/Tabs';
import { AppearanceTab } from './AppearanceTab';
import { DataTab } from './DataTab';
import { MetadataTab } from './MetadataTab';
import { TriggersTab } from './TriggersTab';

const TABS: Array<{ id: RightTabId; label: string }> = [
  { id: 'metadata', label: 'Metadata' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'data', label: 'Data' },
  { id: 'triggers', label: 'Triggers' },
];

/**
 * Edit-mode inspector for the current selection: one node, one edge, several nodes, several
 * edges, or a mix. Tabs receive the whole selection; fields whose values differ across the
 * selection show a "mixed" state, and editing one applies it to every selected object
 * in ONE undoable mutation.
 */
export function Inspector() {
  const tab = useUiStore((s) => s.rightTab);
  const setTab = useUiStore((s) => s.setRightTab);
  const selection = useSelectedObjects();
  const count = selection.nodes.length + selection.edges.length;

  if (count === 0) return <p className="hg-empty">Select a node or edge to inspect it.</p>;

  return (
    <>
      <Tabs tabs={TABS} active={tab} onChange={setTab} />
      <div className="hg-panel__content">
        {tab === 'metadata' && <MetadataTab selection={selection} />}
        {tab === 'appearance' && <AppearanceTab selection={selection} />}
        {tab === 'data' && <DataTab selection={selection} />}
        {tab === 'triggers' && <TriggersTab selection={selection} />}
      </div>
    </>
  );
}
