import { CornerUpRight, Navigation, Star, Share2, Copy, X, MapPin } from 'lucide-react';
import type { Place } from '../types/map';
import { formatCoords } from '../utils/formatters';

interface PlaceDetailPanelProps {
  place: Place;
  isFavorite: boolean;
  loadingAddress?: boolean;
  onClose: () => void;
  onDirectionsTo: (place: Place) => void;
  onDirectionsFrom: (place: Place) => void;
  onToggleFavorite: (place: Place) => void;
  onShare: (place: Place) => void;
  onCopyCoords: (lat: number, lng: number) => void;
  isDark?: boolean;
}

export default function PlaceDetailPanel({
  place,
  isFavorite,
  loadingAddress = false,
  onClose,
  onDirectionsTo,
  onDirectionsFrom,
  onToggleFavorite,
  onShare,
  onCopyCoords,
  isDark = false,
}: PlaceDetailPanelProps) {
  return (
    <div className="flex flex-col min-h-0 overflow-y-auto map-scroll">
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2">
        <div className="min-w-0 flex-1">
          {place.category && (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold mb-1.5 ${
                isDark ? 'bg-blue-500/15 text-blue-300' : 'bg-blue-50 text-blue-700'
              }`}
            >
              {place.category}
            </span>
          )}
          <h2
            className={`text-lg font-bold leading-snug break-words ${
              isDark ? 'text-slate-50' : 'text-slate-900'
            }`}
          >
            {place.name}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          className={`p-1.5 rounded-full transition-colors shrink-0 cursor-pointer ${
            isDark
              ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
              : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
          }`}
          aria-label="Đóng thông tin địa điểm"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Action buttons row */}
      <div
        className={`flex items-center gap-2 px-4 py-3 border-b ${
          isDark ? 'border-slate-800' : 'border-slate-100'
        }`}
      >
        <button
          id="place-directions-to-btn"
          type="button"
          onClick={() => onDirectionsTo(place)}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer shadow-sm"
        >
          <CornerUpRight className="w-4 h-4" />
          Đến đây
        </button>

        <button
          type="button"
          onClick={() => onDirectionsFrom(place)}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl border text-[10px] font-semibold transition-colors cursor-pointer ${
            isDark
              ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
          title="Đặt làm điểm đi"
        >
          <Navigation className="w-4 h-4 text-emerald-500" />
          <span>Từ đây</span>
        </button>

        <button
          id="place-favorite-btn"
          type="button"
          onClick={() => onToggleFavorite(place)}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl border text-[10px] font-semibold transition-colors cursor-pointer ${
            isFavorite
              ? isDark
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-amber-300 bg-amber-50 text-amber-700'
              : isDark
                ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
          aria-pressed={isFavorite}
        >
          <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-500 text-amber-500' : ''}`} />
          <span>{isFavorite ? 'Đã lưu' : 'Lưu'}</span>
        </button>

        <button
          type="button"
          onClick={() => onShare(place)}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl border text-[10px] font-semibold transition-colors cursor-pointer ${
            isDark
              ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
          title="Sao chép liên kết chia sẻ"
        >
          <Share2 className="w-4 h-4 text-blue-500" />
          <span>Chia sẻ</span>
        </button>
      </div>

      {/* Details list */}
      <div className="px-4 py-3 space-y-3">
        <div className="flex items-start gap-3">
          <MapPin className="w-4.5 h-4.5 text-rose-500 shrink-0 mt-0.5" />
          {loadingAddress ? (
            <div className="flex-1 space-y-1.5 animate-pulse">
              <div className={`h-3.5 rounded w-4/5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />
              <div className={`h-3 rounded w-1/2 ${isDark ? 'bg-slate-800/70' : 'bg-slate-100'}`} />
            </div>
          ) : (
            <p className={`text-sm leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              {place.address}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onCopyCoords(place.lat, place.lng)}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
            isDark
              ? 'bg-slate-800/60 border-slate-700/70 text-slate-300 hover:bg-slate-800'
              : 'bg-slate-50 border-slate-200/70 text-slate-600 hover:bg-slate-100'
          }`}
          title="Nhấn để sao chép tọa độ"
        >
          <span className="text-xs font-mono">{formatCoords(place.lat, place.lng)}</span>
          <Copy className="w-3.5 h-3.5 shrink-0 opacity-70" />
        </button>
      </div>
    </div>
  );
}
