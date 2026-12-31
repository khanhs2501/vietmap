import { CornerUpRight, Info, MapPin, MoreVertical, X } from 'lucide-react';
import type { Place } from '../types/map';
import { formatCoords } from '../utils/formatters';

interface QuickInspectCardProps {
  place: Place;
  loading: boolean;
  onDirectionsTo: (place: Place) => void;
  onViewDetail: (place: Place) => void;
  onMore: (x: number, y: number) => void;
  onClose: () => void;
  isDark?: boolean;
}

export default function QuickInspectCard({
  place,
  loading,
  onDirectionsTo,
  onViewDetail,
  onMore,
  onClose,
  isDark = false,
}: QuickInspectCardProps) {
  return (
    <div
      aria-label="Vị trí đã ghim"
      role="region"
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[1120] w-[calc(100vw-2rem)] max-w-sm rounded-2xl border shadow-2xl backdrop-blur-md p-3 animate-slide-down ${
        isDark
          ? 'bg-slate-900/95 border-slate-700/80 text-slate-100'
          : 'bg-white/97 border-slate-200/90 text-slate-800'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span className="w-8 h-8 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0 mt-0.5">
          <MapPin className="w-4 h-4" />
        </span>

        <div className="min-w-0 flex-1">
          {loading ? (
            <div className="space-y-1.5 animate-pulse py-0.5">
              <div className={`h-3.5 rounded w-3/4 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />
              <div className={`h-2.5 rounded w-full ${isDark ? 'bg-slate-800/70' : 'bg-slate-100'}`} />
            </div>
          ) : (
            <>
              <p className="text-sm font-bold truncate leading-snug">{place.name}</p>
              <p className={`text-xs truncate mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {place.address}
              </p>
            </>
          )}
          <p className="text-[10px] font-mono text-slate-400 mt-1">
            {formatCoords(place.lat, place.lng, 5)}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className={`p-1 rounded-full transition-colors cursor-pointer shrink-0 ${
            isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-400 hover:bg-slate-100'
          }`}
          aria-label="Đóng thẻ xem nhanh"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2 mt-2.5">
        <button
          type="button"
          onClick={() => onDirectionsTo(place)}
          className="flex-1 flex items-center justify-center gap-1.5 min-h-10 px-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <CornerUpRight className="w-3.5 h-3.5" />
          Chỉ đường
        </button>
        <button
          type="button"
          onClick={() => onViewDetail(place)}
          className={`flex items-center justify-center gap-1.5 min-h-10 px-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
            isDark
              ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Info className="w-3.5 h-3.5" />
          Chi tiết
        </button>
        <button
          type="button"
          aria-label="Thao tác với vị trí đã ghim"
          aria-haspopup="menu"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            onMore(rect.right - 252, rect.top - 280);
          }}
          className="grid size-10 place-items-center rounded-xl border border-slate-400/35"
        >
          <MoreVertical size={18} />
        </button>
      </div>
    </div>
  );
}
