import { Ruler, Undo2, X } from 'lucide-react';
import type { LatLng } from '../types/map';
import { computePolylineLength, formatDistance } from '../utils/formatters';

interface MeasureCardProps {
  points: LatLng[];
  onUndo: () => void;
  onClear: () => void;
  isDark?: boolean;
}

export default function MeasureCard({
  points,
  onUndo,
  onClear,
  isDark = false,
}: MeasureCardProps) {
  const totalMeters = computePolylineLength(points);

  return (
    <div
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[1140] w-[calc(100vw-2rem)] max-w-sm rounded-2xl border shadow-2xl backdrop-blur-md px-4 py-3 animate-slide-down ${
        isDark
          ? 'bg-slate-900/95 border-slate-700/80 text-slate-100'
          : 'bg-white/97 border-slate-200/90 text-slate-800'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center shrink-0">
            <Ruler className="w-4 h-4" />
          </span>
          <div>
            <p className="text-sm font-bold leading-tight">
              Tổng khoảng cách:{' '}
              <span className="text-blue-600 dark:text-blue-400">
                {formatDistance(totalMeters)}
              </span>
            </p>
            <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {points.length} điểm đo • Nhấn lên bản đồ để thêm điểm mới
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClear}
          className={`p-1 rounded-full transition-colors cursor-pointer ${
            isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-400 hover:bg-slate-100'
          }`}
          aria-label="Đóng công cụ đo khoảng cách"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2 mt-2.5">
        <button
          type="button"
          onClick={onUndo}
          disabled={points.length <= 1}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            isDark
              ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Undo2 className="w-3.5 h-3.5" />
          Hoàn tác
        </button>
        <button
          type="button"
          onClick={onClear}
          className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          Xóa phép đo
        </button>
      </div>
    </div>
  );
}
