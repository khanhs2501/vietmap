import { Box, Eye, Map as MapIcon } from 'lucide-react';
import type { CameraPerspective } from '../types/map';

interface CameraPerspectiveSwitcherProps {
  value: CameraPerspective;
  onChange: (next: CameraPerspective) => void;
  compact?: boolean;
  isDark?: boolean;
}

const OPTIONS: Array<{
  id: CameraPerspective;
  label: string;
  shortLabel: string;
  title: string;
  icon: typeof MapIcon;
}> = [
  { id: '2d', label: '2D', shortLabel: '2D', title: 'Bản đồ 2D phẳng', icon: MapIcon },
  {
    id: '3d-third',
    label: 'Góc 3',
    shortLabel: '3D-3',
    title: 'Dẫn đường 3D — Góc nhìn thứ 3 (sau xe)',
    icon: Box,
  },
  {
    id: '3d-first',
    label: 'Góc 1',
    shortLabel: '3D-1',
    title: 'Dẫn đường 3D — Góc nhìn thứ 1 (người lái)',
    icon: Eye,
  },
];

export default function CameraPerspectiveSwitcher({
  value,
  onChange,
  compact = false,
  isDark = false,
}: CameraPerspectiveSwitcherProps) {
  return (
    <div
      className={`inline-flex items-center p-1 rounded-xl border shadow-lg backdrop-blur-md ${
        isDark
          ? 'bg-slate-900/92 border-slate-700/80 text-slate-200'
          : 'bg-white/95 border-slate-200/90 text-slate-700'
      }`}
      role="radiogroup"
      aria-label="Chọn góc nhìn 2D hoặc 3D"
    >
      {OPTIONS.map(({ id, label, shortLabel, title, icon: Icon }) => {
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
            className={`inline-flex items-center gap-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
              compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]'
            } ${
              active
                ? 'bg-blue-600 text-white shadow-sm'
                : isDark
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
            <span>{compact ? shortLabel : label}</span>
          </button>
        );
      })}
    </div>
  );
}
