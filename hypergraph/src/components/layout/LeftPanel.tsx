import type { LeftTabId } from '../../types';
import { useUiStore } from '../../store/uiStore';
import { FoldablePanel } from '../common/FoldablePanel';
import { Tabs } from '../common/Tabs';
import { GlobalOptionsTab } from '../leftPanel/GlobalOptionsTab';
import { PresetsTab } from '../leftPanel/PresetsTab';
import { RegistryTab } from '../leftPanel/RegistryTab';
import { ViewsTab } from '../leftPanel/ViewsTab';

const TABS: Array<{ id: LeftTabId; label: string }> = [
  { id: 'presets', label: 'Presets' },
  { id: 'globalOptions', label: 'Global' },
  { id: 'registry', label: 'Registry' },
  { id: 'views', label: 'Views' },
];

/** Edit mode only. Foldable. */
export function LeftPanel() {
  const panel = useUiStore((s) => s.leftPanel);
  const tab = useUiStore((s) => s.leftTab);
  const setTab = useUiStore((s) => s.setLeftTab);
  const toggle = useUiStore((s) => s.toggleLeftPanel);

  return (
    <FoldablePanel side="left" title="Library" open={panel.open} width={panel.width} onToggle={toggle}>
      <Tabs tabs={TABS} active={tab} onChange={setTab} />
      <div className="hg-panel__content">
        {tab === 'presets' && <PresetsTab />}
        {tab === 'globalOptions' && <GlobalOptionsTab />}
        {tab === 'registry' && <RegistryTab />}
        {tab === 'views' && <ViewsTab />}
      </div>
    </FoldablePanel>
  );
}
