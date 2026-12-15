import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200/80',
  brand: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80',
  success: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80',
  warning: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80',
  danger: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80',
  info: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/80'
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-400',
  brand: 'bg-indigo-500',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-rose-500',
  info: 'bg-sky-500'
};

export function Badge({
  tone = 'neutral',
  dot = false,
  icon,
  children,
  title,
  className = ''
}: {
  tone?: BadgeTone;
  dot?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${TONE_CLASSES[tone]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[tone]}`} aria-hidden="true" />}
      {icon}
      {children}
    </span>
  );
}
