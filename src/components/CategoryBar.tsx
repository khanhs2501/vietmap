import {
  Utensils,
  Coffee,
  Fuel,
  BedDouble,
  Hospital,
  ShoppingCart,
  Banknote,
  Loader2,
  X,
} from 'lucide-react';
import type { CategoryId, CategoryItem } from '../types/map';

export const EXPLORE_CATEGORIES: CategoryItem[] = [
  { id: 'restaurant', label: 'Nhà hàng', query: 'nhà hàng', color: '#ea580c' },
  { id: 'cafe', label: 'Cà phê', query: 'cafe', color: '#92400e' },
  { id: 'fuel', label: 'Trạm xăng', query: 'trạm xăng', color: '#dc2626' },
  { id: 'hotel', label: 'Khách sạn', query: 'khách sạn', color: '#2563eb' },
  { id: 'hospital', label: 'Bệnh viện', query: 'bệnh viện', color: '#e11d48' },
  { id: 'supermarket', label: 'Siêu thị', query: 'siêu thị', color: '#059669' },
  { id: 'atm', label: 'ATM', query: 'ATM', color: '#0284c7' },
];

const ICONS: Record<CategoryId, typeof Utensils> = {
  restaurant: Utensils,
  cafe: Coffee,
  fuel: Fuel,
  hotel: BedDouble,
  hospital: Hospital,
  supermarket: ShoppingCart,
  atm: Banknote,
};

interface CategoryBarProps {
  activeCategory: CategoryId | null;
  loading: boolean;
  onSelectCategory: (cat: CategoryItem | null) => void;
  isDark?: boolean;
}

export default function CategoryBar({
  activeCategory,
  loading,
  onSelectCategory,
  isDark = false,
}: CategoryBarProps) {
  return (
    <div
      aria-label="Khám phá quanh đây"
      role="group"
      className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-0.5 pb-2 pr-2 max-md:-mr-16"
    >
      {EXPLORE_CATEGORIES.map((cat) => {
        const Icon = ICONS[cat.id];
        const isActive = activeCategory === cat.id;
        return (
          <button
            key={cat.id}
            aria-pressed={isActive}
            type="button"
            onClick={() => onSelectCategory(isActive ? null : cat)}
            className={`inline-flex items-center gap-2 px-3.5 min-h-10 rounded-full text-[13px] font-semibold whitespace-nowrap border shadow-sm backdrop-blur-md transition-all shrink-0 cursor-pointer ${
              isActive
                ? 'bg-blue-600 text-white border-blue-500'
                : isDark
                  ? 'bg-slate-900/90 text-slate-100 border-slate-700/80 hover:bg-slate-800'
                  : 'bg-white/95 text-slate-700 border-slate-200/90 hover:bg-slate-50'
            }`}
          >
            {isActive && loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Icon className="w-4 h-4" style={!isActive ? { color: cat.color } : undefined} />
            )}
            <span>{cat.label}</span>
            {isActive && !loading && <X className="w-3 h-3 ml-0.5 opacity-90" />}
          </button>
        );
      })}
    </div>
  );
}
