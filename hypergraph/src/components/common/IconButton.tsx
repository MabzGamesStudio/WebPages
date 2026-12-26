interface IconButtonProps {
  /** Short glyph / text shown in the button. TODO: replace with an SVG icon set. */
  icon: string;
  /** Tooltip + accessible name. Include the shortcut, e.g. "Undo (Ctrl+Z)". */
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick?(): void;
}

export function IconButton({ icon, title, active = false, disabled = false, onClick }: IconButtonProps) {
  return (
    <button
      type="button"
      className={`hg-icon-button${active ? ' is-active' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}
