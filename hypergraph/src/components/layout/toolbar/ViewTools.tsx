import { exitSubgraph, resetCamera, zoomToFit } from '../../../app/actions';
import { resetViewSession } from '../../../store/modeController';
import { useUiStore } from '../../../store/uiStore';
import { Button } from '../../common/Button';
import { IconButton } from '../../common/IconButton';

/** View-mode actions: change the view, leave a subgraph, restart the temporary session. */
export function ViewTools() {
  const showGrid = useUiStore((s) => s.showGrid);
  const toggleGrid = useUiStore((s) => s.toggleGrid);
  return (
    <div className="hg-toolbar__group" aria-label="View">
      <IconButton icon="⤢" title="Zoom to fit" onClick={zoomToFit} />
      <IconButton icon="⌖" title="Reset camera" onClick={resetCamera} />
      <IconButton icon="↰" title="Up one level (Esc)" onClick={exitSubgraph} />
      <IconButton icon="▦" title="Show grid (G)" active={showGrid} onClick={toggleGrid} />
      <Button variant="ghost" onClick={resetViewSession} title="Discard all temporary changes made in view mode">
        Reset session
      </Button>
    </div>
  );
}
