import { Box, Eye, Map as MapIcon } from 'lucide-react';
import type { CameraPerspective } from '../types/map';

interface CameraPerspectiveSwitcherProps {
  value: CameraPerspective;
  onChange: (next: CameraPerspective) => void;
  isDark?: boolean;
}

const OPTIONS: Array<{
  id: CameraPerspective;
  label: string;
  title: string;
  icon: typeof MapIcon;
}> = [
  { id: '2d', label: '2D', title: 'Bản đồ 2D phẳng', icon: MapIcon },
  {
    id: '3d-third',
    label: '3D toàn cảnh',
    title: 'Dẫn đường 3D — Góc nhìn thứ 3 (sau xe)',
    icon: Box,
  },
  {
    id: '3d-first',
    label: 'Góc lái',
    title: 'Dẫn đường 3D — Góc nhìn thứ 1 (người lái)',
    icon: Eye,
  },
];

export default function CameraPerspectiveSwitcher({
  value,
  onChange,
  isDark = false,
}: CameraPerspectiveSwitcherProps) {
  return (
    <div
      className={`grid grid-cols-[1fr_1.7fr_1.2fr] items-center p-1 rounded-xl border ${
        isDark
          ? 'bg-slate-900/92 border-slate-700/80 text-slate-200'
          : 'bg-white/95 border-slate-200/90 text-slate-700'
      }`}
      role="radiogroup"
      aria-label="Chọn góc nhìn 2D hoặc 3D"
    >
      {OPTIONS.map(({ id, label, title, icon: Icon }) => {
        const active = value === id;
        return (
          <button
            key={id}
            id={`perspective-btn-${id}`}
            type="button"
            role="radio"
            aria-checked={active}
            title={title}
            onClick={() => onChange(id)}
            className={`flex items-center justify-center gap-1 min-h-10 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap text-xs ${
              active
                ? 'bg-blue-600 text-white shadow-sm'
                : isDark
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
