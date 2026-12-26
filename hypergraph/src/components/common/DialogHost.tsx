import { useEffect, useRef } from 'react';
import { openProjectById } from '../../app/actions';
import { useDialogStore } from '../../store/dialogStore';
import { Button } from './Button';
import { CodeDialog } from './CodeDialog';

const formatDate = (iso: string): string => {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? '' : new Date(time).toLocaleString();
};

/** Renders the dialog the app asked for. One at a time; Escape and the backdrop cancel. */
export function DialogHost() {
  const dialog = useDialogStore((s) => s.dialog);
  const close = useDialogStore((s) => s.close);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!dialog) return undefined;
    first.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dialog, close]);

  if (!dialog) return null;
  if (dialog.kind !== 'openProject') {
    return (
      <div className="hg-dialog__backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
        <CodeDialog key={`${dialog.kind}:${dialog.nodeId}`} dialog={dialog} />
      </div>
    );
  }

  return (
    <div className="hg-dialog__backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="hg-dialog" role="dialog" aria-modal="true" aria-labelledby="hg-dialog-title">
        <h2 className="hg-dialog__title" id="hg-dialog-title">Open project</h2>
        <ul className="hg-dialog__list">
          {[...dialog.projects]
            .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
            .map((project, index) => (
              <li key={project.id}>
                <button ref={index === 0 ? first : undefined} type="button" className="hg-dialog__item" onClick={() => void openProjectById(project.id)}>
                  <strong>{project.name || '(untitled)'}</strong>
                  <span>{formatDate(project.updatedAt)}</span>
                </button>
              </li>
            ))}
        </ul>
        <div className="hg-row hg-row--end">
          <Button onClick={close}>Cancel</Button>
        </div>
      </div>
    </div>
  );
}
