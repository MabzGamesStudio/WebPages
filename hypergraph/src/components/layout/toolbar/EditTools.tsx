import type { ToolId } from '../../../types';
import { useUiStore } from '../../../store/uiStore';
import { IconButton } from '../../common/IconButton';

const TOOL_BUTTONS: Array<{ id: ToolId; icon: string; title: string }> = [
  { id: 'select', icon: '↖', title: 'Select (V)' },
  { id: 'multiSelect', icon: '⬚', title: 'Multiselect (M)' },
  { id: 'multiSelectNodes', icon: '◯', title: 'Multiselect nodes' },
  { id: 'multiSelectEdges', icon: '⟋', title: 'Multiselect edges' },
  { id: 'createNode', icon: '＋', title: 'Create node (N)' },
  { id: 'createEdge', icon: '⤳', title: 'Create edge (E)' },
  { id: 'pan', icon: '✋', title: 'Pan (H)' },
];

/** Tool picker + grid/snap toggles (edit mode). */
export function EditTools() {
  const activeTool = useUiStore((s) => s.activeTool);
  const setTool = useUiStore((s) => s.setTool);
  const showGrid = useUiStore((s) => s.showGrid);
  const snapToGrid = useUiStore((s) => s.snapToGrid);
  const toggleGrid = useUiStore((s) => s.toggleGrid);
  const toggleSnap = useUiStore((s) => s.toggleSnap);

  return (
    <>
      <div className="hg-toolbar__group" aria-label="Tools">
        {TOOL_BUTTONS.map((t) => (
          <IconButton key={t.id} icon={t.icon} title={t.title} active={activeTool === t.id} onClick={() => setTool(t.id)} />
        ))}
      </div>
      <div className="hg-toolbar__group" aria-label="Grid">
        <IconButton icon="▦" title="Show grid (G)" active={showGrid} onClick={toggleGrid} />
        <IconButton icon="⌗" title="Snap to grid (Shift+G)" active={snapToGrid} onClick={toggleSnap} />
      </div>
    </>
  );
}
