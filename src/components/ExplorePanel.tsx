import { CornerUpRight, Loader2, MapPin, RefreshCw, X } from 'lucide-react';
import type { CategoryItem, LatLng, Place } from '../types/map';
import { formatDistance, haversineDistance } from '../utils/formatters';

interface ExplorePanelProps {
  category: CategoryItem;
  places: Place[];
  loading: boolean;
  mapCenter: LatLng;
  onSelectPlace: (place: Place) => void;
  onDirectionsTo: (place: Place) => void;
  onRefresh: () => void;
  onClose: () => void;
  isDark?: boolean;
}

export default function ExplorePanel({
  category,
  places,
  loading,
  mapCenter,
  onSelectPlace,
  onDirectionsTo,
  onRefresh,
  onClose,
  isDark = false,
}: ExplorePanelProps) {
  return (
    <div className="flex flex-col h-full">
      <div
        className={`flex items-center justify-between px-4 py-3 border-b ${
          isDark ? 'border-slate-800' : 'border-slate-100'
        }`}
      >
        <div className="min-w-0">
          <h2 className={`text-base font-bold truncate ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
            {category.label} quanh đây
          </h2>
          <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {loading ? 'Đang tìm trong khu vực bản đồ...' : `${places.length} địa điểm trong khu vực`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`p-1.5 rounded-full transition-colors cursor-pointer ${
            isDark
              ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
              : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
          }`}
          aria-label="Đóng danh sách khám phá"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={onRefresh}
        className="flex items-center justify-center gap-2 py-3 font-semibold text-xs text-blue-600 dark:text-blue-300 hover:underline disabled:opacity-50"
      >
        <RefreshCw size={14} />
        Tìm lại ở khu vực này
      </button>

      <div className="flex-1 overflow-y-auto map-scroll">
        {loading ? (
          <div className="px-4 py-8 flex items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="w-4.5 h-4.5 animate-spin text-blue-500" />
            <span>Đang tìm {category.label.toLowerCase()}...</span>
          </div>
        ) : places.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <MapPin className="w-8 h-8 mx-auto mb-2 text-slate-400 opacity-70" />
            <p className={`text-sm font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              Không tìm thấy {category.label.toLowerCase()} ở vùng này
            </p>
            <p className={`text-xs mt-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              Hãy thu nhỏ bản đồ hoặc di chuyển tới khu vực khác rồi nhấn lại.
            </p>
          </div>
        ) : (
          <div className={`divide-y ${isDark ? 'divide-slate-800/70' : 'divide-slate-100'}`}>
            {places.map((place) => {
              const dist = haversineDistance(mapCenter, { lat: place.lat, lng: place.lng });
              return (
                <div
                  key={place.id}
                  className={`flex items-center gap-2.5 px-4 py-2.5 transition-colors ${
                    isDark ? 'hover:bg-slate-800/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectPlace(place)}
                    className="flex items-start gap-3 flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <span
                      className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-white shadow-xs"
                      style={{ backgroundColor: category.color }}
                    >
                      <MapPin className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-sm font-semibold truncate ${
                            isDark ? 'text-slate-100' : 'text-slate-800'
                          }`}
                        >
                          {place.name}
                        </p>
                        <span className="text-[11px] font-medium text-slate-400 shrink-0">
                          {formatDistance(dist)}
                        </span>
                      </div>
                      <p
                        className={`text-xs truncate mt-0.5 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {place.address}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDirectionsTo(place)}
                    className={`p-2 rounded-xl transition-colors shrink-0 cursor-pointer ${
                      isDark
                        ? 'text-blue-400 hover:bg-slate-700'
                        : 'text-blue-600 hover:bg-blue-50'
                    }`}
                    title="Chỉ đường đến đây"
                    aria-label={`Chỉ đường đến ${place.name}`}
                  >
                    <CornerUpRight className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
