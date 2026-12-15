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
        className="clay-card w-full max-w-md p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 ${
              isDanger ? 'border-rose-200 bg-rose-50 text-rose-600' : 'border-orange-200 bg-orange-50 text-orange-600'
            }`}
          >
            {isDanger ? <AlertTriangle className="h-5 w-5" /> : <HelpCircle className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="pcms-confirm-title" className="font-display text-base font-extrabold text-[#2D1B12]">
              {dialog.title}
            </h3>
            <p className="mt-1.5 whitespace-pre-line text-xs font-medium leading-relaxed text-[#5C3D2E]">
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
