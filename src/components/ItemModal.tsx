import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { InventoryItem } from '../types/inventory';
import { extractFlavorName, parseNonNegativeInt } from '../utils/inventory';

interface ItemModalProps {
  open: boolean;
  editingItem: InventoryItem | null;
  departments: string[];
  allItems: InventoryItem[];
  customSubcategories: Record<string, string[]>;
  defaultDepartment: string;
  defaultBrand: string;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    department: string;
    brand: string;
    fullName: string;
    flavor: string;
    orderQty: number;
    notes?: string;
  }) => void;
}

const NEW_BRAND_SENTINEL = '__NEW_BRAND__';
const NEW_DEPT_SENTINEL = '__NEW_DEPT__';

export function ItemModal({
  open,
  editingItem,
  departments,
  allItems,
  customSubcategories,
  defaultDepartment,
  defaultBrand,
  onClose,
  onSave,
}: ItemModalProps) {
  const [deptSelect, setDeptSelect] = useState('');
  const [customDept, setCustomDept] = useState('');
  const [brandSelect, setBrandSelect] = useState('');
  const [customBrand, setCustomBrand] = useState('');
  const [fullName, setFullName] = useState('');
  const [orderQty, setOrderQty] = useState('0');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<{ department?: string; brand?: string; fullName?: string }>({});

  const getSubcategoriesForDept = (dept: string) => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of allItems) {
      if (item.department === dept && !seen.has(item.brand)) {
        seen.add(item.brand);
        list.push(item.brand);
      }
    }
    for (const extra of customSubcategories[dept] ?? []) {
      if (extra && !seen.has(extra)) {
        seen.add(extra);
        list.push(extra);
      }
    }
    return list;
  };

  const brandsForSelectedDept = useMemo(() => {
    if (deptSelect === NEW_DEPT_SENTINEL) return [];
    return getSubcategoriesForDept(deptSelect);
  }, [allItems, customSubcategories, deptSelect]);

  const wasOpenRef = useRef(false);
  const prevEditingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      prevEditingIdRef.current = null;
      return;
    }

    const nextEditingId = editingItem?.id ?? null;
    if (wasOpenRef.current && prevEditingIdRef.current === nextEditingId) {
      return;
    }
    wasOpenRef.current = true;
    prevEditingIdRef.current = nextEditingId;

    if (editingItem) {
      const hasDept = departments.includes(editingItem.department);
      setDeptSelect(hasDept ? editingItem.department : NEW_DEPT_SENTINEL);
      setCustomDept(hasDept ? '' : editingItem.department);
      setBrandSelect(editingItem.brand);
      setCustomBrand('');
      setFullName(editingItem.fullName);
      setOrderQty(String(editingItem.orderQty));
      setNotes(editingItem.notes ?? '');
    } else {
      const initialDept =
        defaultDepartment !== 'ALL' && departments.includes(defaultDepartment)
          ? defaultDepartment
          : departments[0] ?? NEW_DEPT_SENTINEL;
      setDeptSelect(initialDept);
      setCustomDept('');

      const deptBrands = getSubcategoriesForDept(initialDept);
      const initialBrand =
        defaultBrand !== 'ALL' && deptBrands.includes(defaultBrand)
          ? defaultBrand
          : deptBrands[0] ?? NEW_BRAND_SENTINEL;
      setBrandSelect(initialBrand);
      setCustomBrand('');
      setFullName('');
      setOrderQty('1');
      setNotes('');
    }
    setErrors({});
  }, [open, editingItem, departments, allItems, customSubcategories, defaultDepartment, defaultBrand]);

  if (!open) return null;

  const handleDepartmentChange = (nextDept: string) => {
    setDeptSelect(nextDept);
    setErrors((prev) => ({ ...prev, department: undefined }));
    if (nextDept === NEW_DEPT_SENTINEL) {
      setBrandSelect(NEW_BRAND_SENTINEL);
      return;
    }
    const nextBrands = getSubcategoriesForDept(nextDept);
    setBrandSelect(nextBrands[0] ?? NEW_BRAND_SENTINEL);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedDept = deptSelect === NEW_DEPT_SENTINEL ? customDept.trim() : deptSelect.trim();
    const resolvedBrand = brandSelect === NEW_BRAND_SENTINEL ? customBrand.trim() : brandSelect.trim();
    const trimmedName = fullName.trim();

    const nextErrors: { department?: string; brand?: string; fullName?: string } = {};
    if (!resolvedDept) {
      nextErrors.department = 'Please select or enter a category tab.';
    }
    if (!resolvedBrand) {
      nextErrors.brand = 'Please select or enter a subcategory.';
    }
    if (!trimmedName) {
      nextErrors.fullName = 'Item / flavor name is required.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSave({
      id: editingItem?.id,
      department: resolvedDept,
      brand: resolvedBrand,
      fullName: trimmedName,
      flavor: extractFlavorName(trimmedName, resolvedBrand),
      orderQty: parseNonNegativeInt(orderQty),
      notes: notes.trim() || undefined,
    });
  };

  const brandOptions =
    editingItem &&
    editingItem.department === deptSelect &&
    !brandsForSelectedDept.includes(editingItem.brand)
      ? [editingItem.brand, ...brandsForSelectedDept]
      : brandsForSelectedDept;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/35 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-modal-title"
    >
      <div className="ios-glass-modal rounded-t-3xl sm:rounded-3xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-white/65 flex items-center justify-between">
          <h2 id="item-modal-title" className="text-base font-bold text-slate-900">
            {editingItem ? 'Edit Item' : 'Add Item to Order Catalog'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item dialog"
            className="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white/70 rounded-xl"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          <div>
            <label htmlFor="item-dept-select" className="block text-xs font-bold text-slate-700 mb-1">
              Category (Tab)
            </label>
            <select
              id="item-dept-select"
              value={deptSelect}
              onChange={(e) => handleDepartmentChange(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl bg-white text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
            >
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
              <option value={NEW_DEPT_SENTINEL}>+ Create new category tab...</option>
            </select>

            {deptSelect === NEW_DEPT_SENTINEL && (
              <input
                type="text"
                value={customDept}
                onChange={(e) => {
                  setCustomDept(e.target.value);
                  setErrors((prev) => ({ ...prev, department: undefined }));
                }}
                placeholder="e.g. HOOKAH & SHISHA"
                aria-label="New category tab name"
                className="mt-2 w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
              />
            )}

            {errors.department && (
              <p role="alert" className="mt-1 text-xs text-red-700">
                {errors.department}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="item-brand-select" className="block text-xs font-bold text-slate-700 mb-1">
              Subcategory
            </label>
            <select
              id="item-brand-select"
              value={brandSelect}
              onChange={(e) => {
                setBrandSelect(e.target.value);
                setErrors((prev) => ({ ...prev, brand: undefined }));
              }}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl bg-white text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
            >
              {brandOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
              <option value={NEW_BRAND_SENTINEL}>+ Create new subcategory...</option>
            </select>

            {brandSelect === NEW_BRAND_SENTINEL && (
              <input
                type="text"
                value={customBrand}
                onChange={(e) => {
                  setCustomBrand(e.target.value);
                  setErrors((prev) => ({ ...prev, brand: undefined }));
                }}
                placeholder="e.g. Backwoods, Craft Sodas, or RAZ 25K"
                aria-label="New subcategory name"
                className="mt-2 w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
              />
            )}

            {errors.brand && (
              <p role="alert" className="mt-1 text-xs text-red-700">
                {errors.brand}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="item-name-input" className="block text-xs font-bold text-slate-700 mb-1">
              Item / Flavor Name
            </label>
            <input
              id="item-name-input"
              type="text"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setErrors((prev) => ({ ...prev, fullName: undefined }));
              }}
              placeholder="e.g. Backwoods Honey Berry or Red Bull Original 12oz"
              className={`w-full px-3 py-2.5 text-sm border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 ${
                errors.fullName
                  ? 'border-red-400 focus:border-red-600 focus:ring-red-600'
                  : 'border-slate-300 focus:border-indigo-600 focus:ring-indigo-600'
              }`}
            />
            {errors.fullName && (
              <p role="alert" className="mt-1 text-xs text-red-700">
                {errors.fullName}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="item-order-input" className="block text-xs font-bold text-slate-700 mb-1">
                Order Quantity
              </label>
              <input
                id="item-order-input"
                type="number"
                min={0}
                inputMode="numeric"
                value={orderQty}
                onChange={(e) => setOrderQty(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono font-semibold tabular-nums border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label htmlFor="item-notes-input" className="block text-xs font-bold text-slate-700 mb-1">
                Notes (optional)
              </label>
              <input
                id="item-notes-input"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. 2 cases / box of 10"
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 min-h-[42px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 min-h-[42px] text-xs font-bold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors"
            >
              {editingItem ? 'Save Changes' : 'Save Item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
