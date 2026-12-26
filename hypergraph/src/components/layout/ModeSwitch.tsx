import { switchMode } from '../../store/modeController';
import { useUiStore } from '../../store/uiStore';

/** Edit / View segmented toggle. */
export function ModeSwitch() {
  const mode = useUiStore((s) => s.mode);
  return (
    <div className="hg-mode-switch" role="group" aria-label="Mode">
      <button
        type="button"
        className={`hg-mode-switch__option${mode === 'edit' ? ' is-active' : ''}`}
        onClick={() => switchMode('edit')}
      >
        Edit
      </button>
      <button
        type="button"
        className={`hg-mode-switch__option${mode === 'view' ? ' is-active' : ''}`}
        onClick={() => switchMode('view')}
      >
        View
      </button>
    </div>
  );
}
