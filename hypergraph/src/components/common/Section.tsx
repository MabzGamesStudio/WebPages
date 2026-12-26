import type { ReactNode } from 'react';

interface SectionProps {
  title: string;
  children: ReactNode;
  /** Open at first. Sections remember nothing: they are cheap to reopen. */
  defaultOpen?: boolean;
  /** Small control shown on the right of the title (a reset button, a toggle). */
  action?: ReactNode;
}

/** A titled group of fields that can be folded away, so a long inspector stays navigable. */
export function Section({ title, children, defaultOpen = true, action }: SectionProps) {
  return (
    <details className="hg-section" open={defaultOpen}>
      <summary className="hg-section__summary">
        <span className="hg-section__title">{title}</span>
        {action && (
          <span className="hg-section__action" onClick={(e) => e.preventDefault()}>
            {action}
          </span>
        )}
      </summary>
      <div className="hg-section__body">{children}</div>
    </details>
  );
}
