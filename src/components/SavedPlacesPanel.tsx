import { useState } from 'react';
import { Star, Clock, Trash2, X, MapPin } from 'lucide-react';
import type { Place } from '../types/map';

interface SavedPlacesPanelProps {
  favorites: Place[];
  history: Place[];
  onSelectPlace: (place: Place) => void;
  onRemoveFavorite: (id: string) => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
  onClose: () => void;
  isDark?: boolean;
}

export default function SavedPlacesPanel({
  favorites,
  history,
  onSelectPlace,
  onRemoveFavorite,
  onRemoveHistory,
  onClearHistory,
  onClose,
  isDark = false,
}: SavedPlacesPanelProps) {
  const [tab, setTab] = useState<'favorites' | 'history'>('favorites');
  const list = tab === 'favorites' ? favorites : history;

  return (
    <div className="flex flex-col h-full">
      <div
        className={`flex items-center justify-between px-4 py-3 border-b ${
          isDark ? 'border-slate-800' : 'border-slate-100'
        }`}
      >
        <h2 className={`text-base font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
          Địa điểm của bạn
        </h2>
        <button
          type="button"
          onClick={onClose}
          className={`p-1.5 rounded-full transition-colors cursor-pointer ${
            isDark
              ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
              : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
          }`}
          aria-label="Đóng danh sách đã lưu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div
        className={`grid grid-cols-2 p-1.5 mx-4 mt-3 rounded-xl ${
          isDark ? 'bg-slate-800/80' : 'bg-slate-100'
        }`}
      >
        <button
          type="button"
          onClick={() => setTab('favorites')}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            tab === 'favorites'
              ? isDark
                ? 'bg-slate-900 text-amber-400 shadow-sm'
                : 'bg-white text-amber-600 shadow-sm'
              : isDark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Star className="w-3.5 h-3.5" />
          Đã lưu ({favorites.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            tab === 'history'
              ? isDark
                ? 'bg-slate-900 text-blue-400 shadow-sm'
                : 'bg-white text-blue-600 shadow-sm'
              : isDark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          Gần đây ({history.length})
        </button>
      </div>

      {tab === 'history' && history.length > 0 && (
        <div className="flex justify-end px-4 pt-2">
          <button
            type="button"
            onClick={onClearHistory}
            className="text-xs font-medium text-rose-500 hover:underline cursor-pointer"
          >
            Xóa toàn bộ lịch sử
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto map-scroll py-2">
        {list.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <div
              className={`w-11 h-11 rounded-full mx-auto mb-3 flex items-center justify-center ${
                isDark ? 'bg-slate-800 text-slate-500' : 'bg-slate-100 text-slate-400'
              }`}
            >
              {tab === 'favorites' ? (
                <Star className="w-5 h-5" />
              ) : (
                <Clock className="w-5 h-5" />
              )}
            </div>
            <p className={`text-sm font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              {tab === 'favorites' ? 'Chưa có địa điểm yêu thích' : 'Chưa có lịch sử tìm kiếm'}
            </p>
            <p className={`text-xs mt-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              {tab === 'favorites'
                ? 'Chọn một địa điểm trên bản đồ và nhấn "Lưu" để truy cập nhanh sau này.'
                : 'Các địa điểm bạn tìm kiếm sẽ tự động hiển thị tại đây.'}
            </p>
          </div>
        ) : (
          <div className={`divide-y ${isDark ? 'divide-slate-800/70' : 'divide-slate-100'}`}>
            {list.map((place) => (
              <div
                key={place.id}
                className={`flex items-center gap-2 px-4 py-2.5 transition-colors ${
                  isDark ? 'hover:bg-slate-800/70' : 'hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectPlace(place)}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                >
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      tab === 'favorites'
                        ? 'bg-amber-500/15 text-amber-500'
                        : isDark
                          ? 'bg-slate-800 text-slate-400'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {tab === 'favorites' ? (
                      <Star className="w-4 h-4 fill-amber-500" />
                    ) : (
                      <MapPin className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-semibold truncate ${
                        isDark ? 'text-slate-100' : 'text-slate-800'
                      }`}
                    >
                      {place.name}
                    </p>
                    <p
                      className={`text-xs truncate ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      {place.address}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    tab === 'favorites'
                      ? onRemoveFavorite(place.id)
                      : onRemoveHistory(place.id)
                  }
                  className={`p-1.5 rounded-lg transition-colors shrink-0 cursor-pointer ${
                    isDark
                      ? 'text-slate-500 hover:text-rose-400 hover:bg-slate-700'
                      : 'text-slate-400 hover:text-rose-600 hover:bg-slate-200/60'
                  }`}
                  aria-label={`Xóa ${place.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
