import { useUiStore } from '../../store/uiStore';
import { FoldablePanel } from '../common/FoldablePanel';
import { Inspector } from '../rightPanel/Inspector';
import { ViewInfoPanel } from '../viewMode/ViewInfoPanel';

/**
 * Edit mode: full inspector (metadata / appearance / data / triggers) for the selection.
 * View mode: read-only info panel limited to the metadata chosen in edit mode.
 */
export function RightPanel() {
  const mode = useUiStore((s) => s.mode);
  const panel = useUiStore((s) => s.rightPanel);
  const toggle = useUiStore((s) => s.toggleRightPanel);

  return (
    <FoldablePanel
      side="right"
      title={mode === 'edit' ? 'Inspector' : 'Info'}
      open={panel.open}
      width={panel.width}
      onToggle={toggle}
    >
      {mode === 'edit' ? <Inspector /> : <ViewInfoPanel />}
    </FoldablePanel>
  );
}
