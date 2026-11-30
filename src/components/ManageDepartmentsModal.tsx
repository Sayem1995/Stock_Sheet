import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { DepartmentSummary } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';

interface ManageDepartmentsModalProps {
  open: boolean;
  departments: DepartmentSummary[];
  onClose: () => void;
  onAddDepartment: (name: string) => void;
  onRenameDepartment: (oldName: string, newName: string) => void;
  onDeleteDepartment: (name: string) => void;
}

export function ManageDepartmentsModal({
  open,
  departments,
  onClose,
  onAddDepartment,
  onRenameDepartment,
  onDeleteDepartment,
}: ManageDepartmentsModalProps) {
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState('');
  const [editingDept, setEditingDept] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState('');

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setAddError('Enter a category tab name.');
      return;
    }
    if (departments.some((d) => d.department.toLowerCase() === trimmed.toLowerCase())) {
      setAddError('A tab with that name already exists.');
      return;
    }
    onAddDepartment(trimmed);
    setNewName('');
    setAddError('');
  };

  const startRename = (dept: string) => {
    setEditingDept(dept);
    setRenameDraft(dept);
    setRenameError('');
  };

  const commitRename = (oldName: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenameError('Tab name cannot be empty.');
      return;
    }
    if (
      trimmed.toLowerCase() !== oldName.toLowerCase() &&
      departments.some((d) => d.department.toLowerCase() === trimmed.toLowerCase())
    ) {
      setRenameError('Another tab already uses that name.');
      return;
    }
    onRenameDepartment(oldName, trimmed);
    setEditingDept(null);
    setRenameError('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/35 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-tabs-title"
    >
      <div className="ios-glass-modal rounded-t-3xl sm:rounded-3xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-white/65 flex items-center justify-between">
          <div>
            <h2 id="manage-tabs-title" className="text-base font-bold text-slate-900">
              Manage Categories
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Rename categories to match your store sheet or add new ones.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close manage tabs dialog"
            className="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white/70 rounded-xl"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <form onSubmit={handleAdd} noValidate className="space-y-1.5">
            <label htmlFor="new-dept-input" className="block text-xs font-bold text-slate-700">
              Add New Category
            </label>
            <div className="flex items-center gap-2">
              <input
                id="new-dept-input"
                type="text"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setAddError('');
                }}
                placeholder="e.g. HOOKAH & SHISHA or KRATOM"
                className="flex-1 px-3 py-2.5 text-sm border border-slate-200 bg-white/90 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 min-h-[42px] text-xs font-bold text-white bg-indigo-600/95 rounded-xl hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
            {addError && (
              <p role="alert" className="text-xs text-rose-700">
                {addError}
              </p>
            )}
          </form>

          <div className="border border-white/80 bg-white/55 rounded-2xl divide-y divide-white/70 max-h-[320px] overflow-y-auto">
            {departments.map((d, index) => {
              const isEditing = editingDept === d.department;
              const theme = getDepartmentTheme(d.department, index);
              return (
                <div
                  key={d.department}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                >
                  {isEditing ? (
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => {
                            setRenameDraft(e.target.value);
                            setRenameError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitRename(d.department);
                            }
                            if (e.key === 'Escape') {
                              setEditingDept(null);
                            }
                          }}
                          aria-label={`Rename ${d.department}`}
                          autoFocus
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-indigo-600 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-600"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(d.department)}
                          aria-label={`Save name for ${d.department}`}
                          className="p-2 text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDept(null)}
                          aria-label="Cancel rename"
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-white rounded-lg"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {renameError && (
                        <p role="alert" className="text-xs text-rose-700">
                          {renameError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-3 h-3 rounded-full shrink-0 ring-2 ring-white ${theme.swatchBg}`}
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-slate-900 text-xs truncate">
                          {d.department}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startRename(d.department)}
                          aria-label={`Rename tab ${d.department}`}
                          className="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white rounded-xl transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDepartment(d.department)}
                          disabled={departments.length <= 1}
                          aria-label={`Delete tab ${d.department}`}
                          className="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition-colors disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-2 flex justify-end border-t border-white/65">
            <button
              type="button"
              onClick={onClose}
              className="px-5 min-h-[42px] text-xs font-bold text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
