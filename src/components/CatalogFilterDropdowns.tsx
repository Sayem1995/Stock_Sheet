import { Layers } from 'lucide-react';
import { getDepartmentTheme } from '../utils/departmentTheme';

interface CatalogFilterDropdownsProps {
  departments: string[];
  selectedDepartment: string;
  onSelectDepartment: (dept: string) => void;
}

export function CatalogFilterDropdowns({
  departments,
  selectedDepartment,
  onSelectDepartment,
}: CatalogFilterDropdownsProps) {
  return (
    <div
      role="region"
      aria-label="Categories bar"
      className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,136px)] gap-2"
    >
      {/* Compact Equal-Size All Categories Liquid Glass Pill */}
      <button
        type="button"
        onClick={() => onSelectDepartment('ALL')}
        aria-pressed={selectedDepartment === 'ALL'}
        className={`w-full min-h-[38px] px-3 py-1 rounded-full border transition-all flex items-center gap-1.5 text-left ${
          selectedDepartment === 'ALL'
            ? 'bg-slate-900/82 text-white border-white/45 ring-1 ring-white/50'
            : 'liquid-glass-btn text-slate-900'
        }`}
      >
        <Layers
          className={`w-3.5 h-3.5 shrink-0 ${
            selectedDepartment === 'ALL' ? 'text-white' : 'text-indigo-600'
          }`}
          aria-hidden="true"
        />
        <span className="text-[10px] font-bold leading-[1.15] line-clamp-2 flex-1 min-w-0">
          ALL CATEGORIES
        </span>
      </button>

      {/* Compact Equal-Size Category Liquid Glass Pills */}
      {departments.map((dept) => {
        const theme = getDepartmentTheme(dept);
        const isSelected = selectedDepartment === dept;

        return (
          <button
            key={dept}
            type="button"
            onClick={() => onSelectDepartment(dept)}
            aria-pressed={isSelected}
            className={`w-full min-h-[38px] px-3 py-1 rounded-full border transition-all flex items-center gap-1.5 text-left ${
              isSelected
                ? `${theme.solidBg} ${theme.solidText} border-white/55 ring-1 ring-white/70`
                : 'liquid-glass-btn text-slate-900'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isSelected ? 'bg-white' : theme.swatchBg
              }`}
              aria-hidden="true"
            />
            <span className="text-[10px] font-bold leading-[1.15] line-clamp-2 flex-1 min-w-0">
              {dept}
            </span>
          </button>
        );
      })}
    </div>
  );
}
