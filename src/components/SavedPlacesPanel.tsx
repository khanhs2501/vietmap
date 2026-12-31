import { useState } from 'react';
import { Star, Clock, Trash2, X, MapPin, Route, Database, Upload, Download } from 'lucide-react';
import type { DeviationEntry, Place, SpeedSign } from '../types/map';
import { parseCustomCameraGeoJson } from '../utils/customCameras';
import { buildUrlQuery, parseUrlState } from '../utils/urlSync';

interface TravelDataProps {
  cameraCount: number;
  onCameras: (cameras: SpeedSign[]) => void;
  logEnabled: boolean;
  onLogEnabled: (enabled: boolean) => void;
  deviations: DeviationEntry[];
  onClearLog: () => void;
}

interface SavedPlacesPanelProps {
  travelData: TravelDataProps;
  savedRoutes: string[];
  onRemoveRoute: (query: string) => void;
  favorites: Place[];
  history: Place[];
  onSelectPlace: (place: Place) => void;
  onRemoveFavorite: (id: string) => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
  onClose: () => void;
  isDark?: boolean;
}

function TravelDataTab({
  cameraCount,
  onCameras,
  logEnabled,
  onLogEnabled,
  deviations,
  onClearLog,
}: TravelDataProps) {
  const [errorMsg, setErrorMsg] = useState('');

  async function handleFileChange(file: File) {
    try {
      if (file.size > 2_000_000) {
        throw new Error('Tệp vượt quá 2 MB.');
      }
      onCameras(parseCustomCameraGeoJson(await file.text()));
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(
        err instanceof SyntaxError
          ? 'Tệp GeoJSON không hợp lệ.'
          : err instanceof Error
            ? err.message
            : String(err),
      );
    }
  }

  return (
    <div className="px-4 pb-4 text-sm leading-relaxed">
      <div className="py-3 border-b border-slate-400/25">
        <h3 className="font-bold">Camera cá nhân ({cameraCount})</h3>
        <p className="text-xs leading-relaxed mt-1 opacity-80">
          Nhập tệp GeoJSON gồm các điểm camera. Trường maxspeed cho biết tốc độ theo km/h. Tệp mới
          thay danh sách trên máy.
        </p>
        <div className="flex gap-2 mt-3">
          <label className="relative flex items-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold text-white bg-blue-600 focus-within:ring-2">
            <Upload size={16} /> Nhập GeoJSON
            <input
              type="file"
              accept=".geojson,.json"
              className="absolute inset-0 w-full opacity-0 cursor-pointer"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileChange(file);
                e.target.value = '';
              }}
            />
          </label>
          {cameraCount > 0 && (
            <button
              type="button"
              className="px-3 text-rose-600 dark:text-rose-300"
              onClick={() => onCameras([])}
            >
              Xóa danh sách
            </button>
          )}
        </div>
        {errorMsg && (
          <p role="alert" className="mt-2 text-rose-600 dark:text-rose-300">
            {errorMsg}
          </p>
        )}
      </div>

      <div className="pt-3">
        <label className="flex items-center justify-between min-h-11 font-bold">
          Ghi nhật ký lệch tuyến
          <input
            type="checkbox"
            checked={logEnabled}
            className="size-5 accent-blue-600"
            onChange={(e) => onLogEnabled(e.target.checked)}
          />
        </label>
        <p className="text-xs leading-relaxed opacity-80">
          Lưu tối đa 100 lần lệch tuyến khi dùng GPS trên máy này, gồm thời gian, phương tiện,
          nguồn tuyến, độ lệch và sai số GPS. Tọa độ được loại bỏ.
        </p>
        {deviations.length > 0 && (
          <div className="flex items-center justify-between mt-2">
            <a
              className="flex gap-2 items-center font-semibold text-blue-600 dark:text-blue-300 py-3"
              download="nhat-ky-lech-tuyen.json"
              href={`data:application/json;charset=utf-8,${encodeURIComponent(
                JSON.stringify(deviations, null, 2),
              )}`}
            >
              <Download size={16} /> Xuất {deviations.length} lần
            </a>
            <button
              type="button"
              onClick={onClearLog}
              aria-label="Xóa nhật ký lệch tuyến"
              className="p-3 text-rose-500"
            >
              <Trash2 size={17} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const MODE_LABELS: Record<string, string> = {
  driving: 'Ô tô',
  motorcycle: 'Xe máy',
  cycling: 'Xe đạp',
  walking: 'Đi bộ',
};

export default function SavedPlacesPanel({
  travelData,
  savedRoutes,
  onRemoveRoute,
  favorites,
  history,
  onSelectPlace,
  onRemoveFavorite,
  onRemoveHistory,
  onClearHistory,
  onClose,
  isDark = false,
}: SavedPlacesPanelProps) {
  const [tab, setTab] = useState<'favorites' | 'history' | 'routes' | 'data'>('favorites');
  const list = tab === 'favorites' ? favorites : history;

  const tabs: Array<{ id: typeof tab; label: string; icon: typeof Star }> = [
    { id: 'favorites', label: 'Địa điểm', icon: Star },
    { id: 'history', label: 'Gần đây', icon: Clock },
    { id: 'routes', label: 'Lộ trình', icon: Route },
    { id: 'data', label: 'Dữ liệu', icon: Database },
  ];

  return (
    <div className="flex flex-col h-full">
      <div
        className={`flex items-center justify-between px-4 py-3 border-b ${
          isDark ? 'border-slate-800' : 'border-slate-100'
        }`}
      >
        <h2 className={`text-base font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
          Thư viện của bạn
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
        className={`grid grid-cols-4 p-1 mx-2 mt-2 rounded-xl ${
          isDark ? 'bg-slate-800' : 'bg-slate-100'
        }`}
      >
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold ${
              tab === id ? 'bg-blue-600 text-white' : ''
            }`}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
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
        {tab === 'data' ? (
          <TravelDataTab {...travelData} />
        ) : tab === 'routes' ? (
          <div className="px-4">
            {savedRoutes.length === 0 && (
              <p className="py-8 text-sm text-center">
                Nhấn “Lưu tuyến” khi xem chỉ đường để mở lại tại đây.
              </p>
            )}
            {savedRoutes.map((routeQuery) => {
              const directions = parseUrlState(routeQuery).directions;
              if (!directions) return null;
              const { waypoints, mode, avoidHighways } = directions;
              const label = `${waypoints[0].name} → ${waypoints[waypoints.length - 1].name}`;
              return (
                <div
                  key={routeQuery}
                  className="flex items-center gap-2 py-3 border-b border-slate-400/20"
                >
                  <a
                    className="flex-1 min-w-0 text-sm font-semibold hover:text-blue-600"
                    href={buildUrlQuery({ directions })}
                  >
                    <p className="break-words">{label}</p>
                    <p className="mt-1 text-xs font-normal opacity-75">
                      {MODE_LABELS[mode] ?? mode} · {waypoints.length} điểm
                      {avoidHighways ? ' · Tránh cao tốc' : ''}
                    </p>
                  </a>
                  <button
                    type="button"
                    className="p-3 text-slate-400 hover:text-rose-500"
                    aria-label={`Xóa lộ trình ${label}`}
                    onClick={() => onRemoveRoute(routeQuery)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : list.length === 0 ? (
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
