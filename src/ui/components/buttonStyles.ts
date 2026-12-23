import { cx } from '../lib/cx';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-teal text-white shadow-cta hover:bg-teal-ink',
  secondary: 'border border-line-strong/70 bg-surface text-teal-ink shadow-card hover:border-teal hover:bg-surface-muted',
  quiet: 'px-1 text-teal underline decoration-teal/40 underline-offset-4 hover:text-teal-ink hover:decoration-teal',
  danger: 'bg-red-ink text-white hover:brightness-110',
};

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  cta?: boolean;
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Class names for a button-looking element (also usable on plain links and labels). */
export function buttonClasses({
  variant = 'primary',
  size = 'md',
  cta = false,
  fullWidth = false,
  disabled = false,
  className,
}: ButtonStyleOptions = {}): string {
  return cx(
    'inline-flex items-center justify-center gap-2 py-2 text-center tracking-[-0.012em] font-semibold',
    'transition-[border-color,background-color,color,transform,box-shadow] duration-150 motion-safe:active:scale-[0.98]',
    variant === 'quiet'
      ? 'min-h-11 text-secondary'
      : size === 'sm'
        ? 'min-h-11 px-4 text-secondary'
        : 'min-h-12 px-4 text-[length:calc(15px*var(--text-scale))] md:px-5',
    cta ? 'rounded-cta md:min-h-[52px] md:px-6' : 'rounded-button',
    VARIANT[variant],
    fullWidth && 'w-full',
    disabled && 'pointer-events-none opacity-60',
    className,
  );
}
