import { X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'primary' | 'danger';
  noteValue?: string;
  noteLabel?: string;
  notePlaceholder?: string;
  onNoteChange?: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  variant = 'primary',
  noteValue,
  noteLabel,
  notePlaceholder,
  onNoteChange,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/35 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="ios-glass-modal rounded-t-3xl sm:rounded-3xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-white/65 flex items-center justify-between">
          <h2 id="confirm-modal-title" className="text-base font-bold text-slate-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white/70 rounded-xl"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">{description}</p>

          {onNoteChange !== undefined && (
            <div>
              <label htmlFor="confirm-note-input" className="block text-xs font-bold text-slate-700 mb-1">
                {noteLabel ?? 'Order Note'}
              </label>
              <input
                id="confirm-note-input"
                type="text"
                value={noteValue ?? ''}
                onChange={(e) => onNoteChange(e.target.value)}
                placeholder={notePlaceholder ?? 'Optional supplier note'}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
              />
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 min-h-[42px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`px-5 min-h-[42px] text-xs font-bold text-white rounded-xl transition-colors ${
                variant === 'danger'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
