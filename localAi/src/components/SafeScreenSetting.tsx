import { useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { clamp, loadSpace, NONE, saveSpace, type Side, type Space } from '../lib/safeScreen';
import './safeScreen.scss';

export function SafeScreenSetting() {
  const [draft, setDraft] = useState<Space | null>(null); // not null = editor open
  const side = useRef<Side | null>(null);

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!side.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const value = { top: y, right: 1 - x, bottom: 1 - y, left: x }[side.current];
    const s = side.current;
    setDraft((d) => d && { ...d, [s]: clamp(Math.round(value * 200) / 2) });
  };

  const start = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.safe__panel')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    // The two diagonals of the X split the screen into four triangles.
    side.current = y < x ? (y < 1 - x ? 'top' : 'right') : y < 1 - x ? 'left' : 'bottom';
    e.currentTarget.setPointerCapture(e.pointerId);
    drag(e);
  };

  return (
    <>
      <button className="button" onClick={() => setDraft(loadSpace() ?? NONE)}>
        Adjust safe screen space
      </button>
      {draft &&
        createPortal(
          <div
            className="safe"
            onPointerDown={start}
            onPointerMove={drag}
            onPointerUp={() => (side.current = null)}
            onPointerCancel={() => (side.current = null)}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <path d="M0 0L100 100M100 0L0 100" />
            </svg>
            <div className="safe__area" style={{ top: `${draft.top}%`, right: `${draft.right}%`, bottom: `${draft.bottom}%`, left: `${draft.left}%` }} />
            {(Object.keys(NONE) as Side[]).map((s) => (
              <span key={s} className={`safe__label safe__label--${s}`}>
                {s} {draft[s]}%
              </span>
            ))}
            <div className="safe__panel">
              <button className="button button--primary" onClick={() => (saveSpace(draft), setDraft(null))}>
                Save
              </button>
              <button className="button" onClick={() => (saveSpace(null), setDraft(null))}>
                Reset
              </button>
              <button className="button" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}