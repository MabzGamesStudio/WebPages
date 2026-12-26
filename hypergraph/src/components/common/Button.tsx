import type { ButtonHTMLAttributes } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
}

export function Button({ variant = 'default', className = '', ...rest }: ButtonProps) {
  return <button type="button" className={`hg-button hg-button--${variant} ${className}`} {...rest} />;
}
