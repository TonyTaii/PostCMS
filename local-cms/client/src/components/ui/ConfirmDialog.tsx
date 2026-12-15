import { useEffect } from 'react';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';
import { Button } from './Button.js';

export interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary' | 'success';
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  dialog,
  onClose
}: {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog, onClose]);

  if (!dialog) return null;

  const isDanger = dialog.tone === 'danger';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pcms-confirm-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              isDanger ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'
            }`}
          >
            {isDanger ? <AlertTriangle className="h-5 w-5" /> : <HelpCircle className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="pcms-confirm-title" className="text-sm font-bold text-slate-900">
              {dialog.title}
            </h3>
            <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-600">
              {dialog.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại xác nhận"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button variant="secondary" size="md" onClick={onClose}>
            {dialog.cancelLabel || 'Hủy'}
          </Button>
          <Button
            variant={dialog.tone === 'danger' ? 'danger' : dialog.tone === 'success' ? 'success' : 'primary'}
            size="md"
            onClick={() => {
              const fn = dialog.onConfirm;
              onClose();
              void fn();
            }}
          >
            {dialog.confirmLabel || 'Xác nhận'}
          </Button>
        </div>
      </div>
    </div>
  );
}
