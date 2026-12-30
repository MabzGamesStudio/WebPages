import { useUiStore } from '../../store/uiStore';
import { ModeSwitch } from './ModeSwitch';
import { EditTools } from './toolbar/EditTools';
import { FileTools } from './toolbar/FileTools';
import { HistoryTools } from './toolbar/HistoryTools';
import { ViewTools } from './toolbar/ViewTools';

/** Top bar. Edit mode: files, history, tools, grid. View mode: history (session), camera actions. */
export function Toolbar() {
  const mode = useUiStore((s) => s.mode);
  return (
    <header className="hg-toolbar" role="toolbar">
      <ModeSwitch />
      {mode === 'edit' && <FileTools />}
      <HistoryTools />
      {mode === 'edit' ? <EditTools /> : <ViewTools />}
      <div className="hg-toolbar__group hg-toolbar__group--end">
        <button type="button" className="safe-space-trigger" data-safe-space-open title="Safe screen space">
          Safe space
        </button>
      </div>
    </header>
  );
}
