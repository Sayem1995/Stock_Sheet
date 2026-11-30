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
      className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,132px)] gap-1.5"
    >
      {/* Compact Equal-Size All Categories Button */}
      <button
        type="button"
        onClick={() => onSelectDepartment('ALL')}
        aria-pressed={selectedDepartment === 'ALL'}
        className={`w-full h-8 px-2 rounded-xl border transition-all flex items-center gap-1.5 text-left ${
          selectedDepartment === 'ALL'
            ? 'bg-slate-900/90 text-white border-white/30'
            : 'bg-white/55 hover:bg-white/75 text-slate-800 border-white/75'
        }`}
      >
        <Layers
          className={`w-3 h-3 shrink-0 ${
            selectedDepartment === 'ALL' ? 'text-white' : 'text-indigo-600'
          }`}
          aria-hidden="true"
        />
        <span className="text-[10px] font-bold leading-[1.15] line-clamp-2 flex-1 min-w-0">
          ALL CATEGORIES
        </span>
      </button>

      {/* Compact Equal-Size Category Buttons (No Dropdown Inside Button) */}
      {departments.map((dept) => {
        const theme = getDepartmentTheme(dept);
        const isSelected = selectedDepartment === dept;

        return (
          <button
            key={dept}
            type="button"
            onClick={() => onSelectDepartment(dept)}
            aria-pressed={isSelected}
            className={`w-full h-8 px-2 rounded-xl border transition-all flex items-center gap-1.5 text-left ${
              isSelected
                ? `${theme.solidBg} ${theme.solidText} border-white/45 ring-1 ring-white/75`
                : 'bg-white/55 hover:bg-white/75 text-slate-800 border-white/75'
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
