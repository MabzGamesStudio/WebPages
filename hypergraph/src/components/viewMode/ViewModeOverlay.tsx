import { createUserEvent } from '../../core/triggers/triggerEvents';
import { dispatchTrigger } from '../../store/engines';
import { currentViewIdNow } from '../../store/navigationController';
import { useActiveProject } from '../../store/selectors';
import { Button } from '../common/Button';

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

/**
 * View-mode HUD over the canvas: the project's global buttons (Global options), each raising its
 * global event when clicked. The wrapper lets clicks through to the canvas; only the buttons catch them.
 */
export function ViewModeOverlay() {
  const buttons = useActiveProject().settings.globalButtons;
  if (buttons.length === 0) return null;

  return (
    <div className="hg-view-overlay">
      {CORNERS.map((corner) => {
        const here = buttons.filter((b) => b.corner === corner);
        if (here.length === 0) return null;
        return (
          <div key={corner} className={`hg-view-overlay__corner hg-view-overlay__corner--${corner}`}>
            {here.map((b) => (
              <Button key={b.id} variant="primary" onClick={() => dispatchTrigger(createUserEvent(b.event, currentViewIdNow()))}>
                {b.label}
              </Button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
