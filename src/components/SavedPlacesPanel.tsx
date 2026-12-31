import { useEffect, useState } from 'react';
import {
  Star,
  Clock,
  Trash2,
  X,
  MapPin,
  Route,
  Database,
  Upload,
  Download,
  Cloud,
  LogOut,
  ExternalLink,
  HardDrive,
} from 'lucide-react';
import type { DeviationEntry, OfflineRoutePack, Place, SpeedSign } from '../types/map';
import { parseCustomCameraGeoJson } from '../utils/customCameras';
import { buildUrlQuery, parseUrlState } from '../utils/urlSync';
import { clearOfflineTileCache, getOfflineTileCacheCount } from '../utils/offlineTiles';
import { clearOfflineRoutePacks } from '../utils/offlineStore';

interface TravelDataProps {
  cameraCount: number;
  onCameras: (cameras: SpeedSign[]) => void;
  showVnCuratedCameras: boolean;
  onToggleVnCuratedCameras: (enabled: boolean) => void;
  tomtomApiKey: string;
  onTomTomApiKeyChange: (key: string) => void;
  showTrafficOverlay: boolean;
  onToggleTrafficOverlay: (enabled: boolean) => void;
  offlinePacks: OfflineRoutePack[];
  onRefreshOfflinePacks: () => void;
  logEnabled: boolean;
  onLogEnabled: (enabled: boolean) => void;
  deviations: DeviationEntry[];
  onClearLog: () => void;
}

interface CloudAccountProps {
  signedIn: boolean;
  displayName: string | null;
  syncing: boolean;
  error?: string | null;
  fallbackUrl?: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
}

interface SavedPlacesPanelProps {
  travelData: TravelDataProps;
  cloudAccount?: CloudAccountProps;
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
  showVnCuratedCameras,
  onToggleVnCuratedCameras,
  tomtomApiKey,
  onTomTomApiKeyChange,
  showTrafficOverlay,
  onToggleTrafficOverlay,
  offlinePacks,
  onRefreshOfflinePacks,
  logEnabled,
  onLogEnabled,
  deviations,
  onClearLog,
}: TravelDataProps) {
  const [errorMsg, setErrorMsg] = useState('');
  const [tileCount, setTileCount] = useState(0);

  useEffect(() => {
    void getOfflineTileCacheCount().then(setTileCount);
  }, [offlinePacks.length]);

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

  async function handleClearOffline() {
    await clearOfflineRoutePacks();
    await clearOfflineTileCache();
    setTileCount(0);
    onRefreshOfflinePacks();
  }

  return (
    <div className="px-4 pb-4 text-sm leading-relaxed space-y-1">
      <div className="py-3 border-b border-slate-400/25">
        <label className="flex items-center justify-between min-h-10 font-bold gap-2 cursor-pointer">
          <span>Camera phạt nguội VN tích hợp</span>
          <input
            type="checkbox"
            checked={showVnCuratedCameras}
            className="size-5 accent-blue-600"
            onChange={(e) => onToggleVnCuratedCameras(e.target.checked)}
          />
        </label>
        <p className="text-xs opacity-75">
          45 hành lang camera tham khảo tại Hà Nội, TP.HCM, Đà Nẵng, Hải Phòng, Cần Thơ và CT.01/CT.04/CT.05.
        </p>
      </div>

      <div className="py-3 border-b border-slate-400/25">
        <h3 className="font-bold">Camera cá nhân ({cameraCount})</h3>
        <p className="text-xs leading-relaxed mt-1 opacity-80">
          Nhập tệp GeoJSON gồm các điểm camera. Trường maxspeed cho biết tốc độ theo km/h. Tệp mới
          thay danh sách trên máy.
        </p>
        <div className="flex gap-2 mt-3">
          <label className="relative flex items-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold text-white bg-blue-600 focus-within:ring-2 cursor-pointer">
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
              className="px-3 text-xs font-semibold text-rose-600 dark:text-rose-300 cursor-pointer"
              onClick={() => onCameras([])}
            >
              Xóa danh sách
            </button>
          )}
        </div>
        {errorMsg && (
          <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-300">
            {errorMsg}
          </p>
        )}
      </div>

      <div className="py-3 border-b border-slate-400/25">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold flex items-center gap-1.5">
            <HardDrive size={15} className="text-emerald-600" />
            Tuyến ngoại tuyến ({offlinePacks.length})
          </h3>
          {(offlinePacks.length > 0 || tileCount > 0) && (
            <button
              type="button"
              onClick={() => void handleClearOffline()}
              className="text-xs font-semibold text-rose-600 dark:text-rose-300 cursor-pointer"
            >
              Xóa dữ liệu offline
            </button>
          )}
        </div>
        <p className="text-xs opacity-75 mt-1">
          Mở lại chỉ dẫn trong mục Lộ trình. Nền bản đồ chỉ có ở vùng còn trong bộ nhớ đệm
          ({tileCount} ô). Cần mạng để tìm tuyến mới.
        </p>
      </div>

      <div className="py-3 border-b border-slate-400/25">
        <h3 className="font-bold">Giao thông trực tiếp (TomTom)</h3>
        <p className="text-xs opacity-75 mt-0.5">
          Tùy chọn nhập API key TomTom cá nhân (lưu cục bộ trên máy) để phủ lớp màu kẹt xe thật.
        </p>
        <input
          type="password"
          value={tomtomApiKey}
          onChange={(e) => onTomTomApiKeyChange(e.target.value.trim())}
          placeholder="Dán TomTom Traffic API key..."
          className="mt-2 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500"
        />
        {tomtomApiKey.trim().length > 0 && (
          <label className="flex items-center justify-between min-h-10 mt-2 text-xs font-semibold cursor-pointer">
            <span>Hiển thị lớp màu giao thông</span>
            <input
              type="checkbox"
              checked={showTrafficOverlay}
              className="size-4 accent-emerald-600"
              onChange={(e) => onToggleTrafficOverlay(e.target.checked)}
            />
          </label>
        )}
      </div>

      <div className="pt-2">
        <label className="flex items-center justify-between min-h-11 font-bold cursor-pointer">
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
              className="p-3 text-rose-500 cursor-pointer"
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
  cloudAccount,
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
  const offlineSet = new Set(travelData.offlinePacks.map((p) => p.query));
  const routeQueries = [...new Set([...offlineSet, ...savedRoutes])];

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

      {cloudAccount && (
        <div
          className={`mx-2 mt-2 px-3 py-2 rounded-xl border text-xs ${
            isDark ? 'border-slate-700/80 bg-slate-800/60' : 'border-slate-200 bg-slate-50'
          }`}
        >
          {cloudAccount.error && <p role="alert" className="mb-2 text-rose-600 dark:text-rose-300">{cloudAccount.error}</p>}
          {cloudAccount.signedIn ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2">
                <Cloud className="w-4 h-4 text-blue-500 shrink-0" />
                <div className="min-w-0">
                  <p className="font-bold truncate">{cloudAccount.displayName || 'Tài khoản Google'}</p>
                  <p className="text-[10px] opacity-70">
                    {cloudAccount.syncing ? 'Đang đồng bộ đám mây...' : 'Đã sẵn sàng đồng bộ'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={cloudAccount.syncing}
                  onClick={cloudAccount.onSyncNow}
                  className="px-2 py-1 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-300 font-semibold cursor-pointer"
                >
                  Đồng bộ
                </button>
                <button
                  type="button"
                  onClick={cloudAccount.onSignOut}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 cursor-pointer"
                  aria-label="Đăng xuất Google"
                  title="Đăng xuất"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium opacity-85">
                  <Cloud className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                  Đồng bộ yêu thích &amp; báo cáo
                </span>
                <button
                  type="button"
                  onClick={cloudAccount.onSignIn}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer shrink-0"
                >
                  Đăng nhập
                </button>
              </div>
              {cloudAccount.fallbackUrl && (
                <a
                  href={cloudAccount.fallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  Mở trên trình duyệt để đăng nhập
                </a>
              )}
            </div>
          )}
        </div>
      )}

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
            className={`flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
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
            {routeQueries.length === 0 && (
              <p className="py-8 text-sm text-center">
                Nhấn “Lưu tuyến” khi xem chỉ đường để mở lại tại đây.
              </p>
            )}
            {routeQueries.map((routeQuery) => {
              const directions = parseUrlState(routeQuery).directions;
              if (!directions) return null;
              const { waypoints, mode, avoidHighways, avoidTolls } = directions;
              const label = `${waypoints[0].name} → ${waypoints[waypoints.length - 1].name}`;
              const isOffline = offlineSet.has(routeQuery);
              return (
                <div
                  key={routeQuery}
                  className="flex items-center gap-2 py-3 border-b border-slate-400/20"
                >
                  <a
                    className="flex-1 min-w-0 text-sm font-semibold hover:text-blue-600"
                    href={buildUrlQuery({ directions })}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="break-words">{label}</p>
                      {isOffline && (
                        <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                          Offline
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-normal opacity-75">
                      {MODE_LABELS[mode] ?? mode} · {waypoints.length} điểm
                      {avoidHighways ? ' · Tránh cao tốc' : ''}
                      {avoidTolls ? ' · Tránh phí' : ''}
                    </p>
                  </a>
                  <button
                    type="button"
                    className="p-3 text-slate-400 hover:text-rose-500 cursor-pointer"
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
