import type { ReactNode } from 'react';

interface FoldablePanelProps {
  side: 'left' | 'right';
  title: string;
  open: boolean;
  width: number;
  onToggle(): void;
  children: ReactNode;
}

/**
 * Side panel that folds into a thin rail. Used by both the left (presets/global options)
 * and right (inspector / info) panels. TODO: drag handle to resize -> uiStore.setPanelWidth.
 */
export function FoldablePanel({ side, title, open, width, onToggle, children }: FoldablePanelProps) {
  const foldGlyph = side === 'left' ? (open ? '‹' : '›') : open ? '›' : '‹';
  return (
    <aside
      className={`hg-panel hg-panel--${side}${open ? '' : ' is-folded'}`}
      style={open ? { width } : undefined}
      aria-label={title}
    >
      <header className="hg-panel__header">
        {open && <h2 className="hg-panel__title">{title}</h2>}
        <button
          type="button"
          className="hg-panel__fold"
          onClick={onToggle}
          title={open ? `Fold ${title}` : `Open ${title}`}
          aria-expanded={open}
        >
          {foldGlyph}
        </button>
      </header>
      {open && <div className="hg-panel__body">{children}</div>}
    </aside>
  );
}
