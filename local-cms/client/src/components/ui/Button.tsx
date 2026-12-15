import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'success' | 'warning' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'clay-btn clay-btn-primary',
  secondary: 'clay-btn clay-btn-soft',
  ghost:
    'text-[#5C3D2E] hover:bg-orange-100/70 hover:text-[#2D1B12] dark:text-[#E7D5C7] dark:hover:bg-[#3A2D28] dark:hover:text-white',
  success: 'clay-btn clay-btn-mint',
  warning:
    'clay-btn border-2 border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200/80',
  danger:
    'clay-btn border-2 border-rose-600 bg-gradient-to-b from-rose-400 to-rose-600 text-white shadow-sm'
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-xl',
  md: 'h-9 px-4 text-xs gap-1.5 rounded-2xl',
  lg: 'h-11 px-5 text-sm gap-2 rounded-2xl'
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  disabled,
  className = '',
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" /> : icon}
      {children}
    </button>
  );
}
