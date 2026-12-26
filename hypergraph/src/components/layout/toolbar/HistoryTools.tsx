import { redo, undo } from '../../../app/actions';
import { useHistorySnapshot } from '../../../store/selectors';
import { IconButton } from '../../common/IconButton';

/** Undo / redo for the ACTIVE history (real project in edit mode, session sandbox in view mode). */
export function HistoryTools() {
  const history = useHistorySnapshot();
  return (
    <div className="hg-toolbar__group" aria-label="History">
      <IconButton icon="↶" title={`Undo${history.undoLabel ? `: ${history.undoLabel}` : ''} (Ctrl+Z)`} disabled={!history.canUndo} onClick={undo} />
      <IconButton icon="↷" title={`Redo${history.redoLabel ? `: ${history.redoLabel}` : ''} (Ctrl+Shift+Z)`} disabled={!history.canRedo} onClick={redo} />
    </div>
  );
}
