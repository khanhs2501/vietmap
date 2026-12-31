import { Loader2, RefreshCw, WifiOff } from 'lucide-react';
import type { MapLoadState } from '../hooks/useMapLoad';

interface MapLoadOverlayProps {
  state: MapLoadState;
  onUseBasicMap?: () => void;
}

export default function MapLoadOverlay({ state, onUseBasicMap }: MapLoadOverlayProps) {
  const { offline, status, retry } = state;
  if (status === 'ready' && !offline) return null;

  if (offline) {
    return (
      <div role="status" className="offline-status absolute left-2 bottom-8 z-[900] inline-flex items-center gap-1.5 rounded-lg bg-slate-900/85 text-white text-xs font-medium px-2.5 py-1.5 pointer-events-none">
        <WifiOff size={14} /> Ngoại tuyến
      </div>
    );
  }

  const isLoadingOnline = status === 'loading' && !offline;

  return (
    <div
      className="map-availability absolute left-1/2 -translate-x-1/2 z-[1055] max-w-[calc(100%-2rem)] w-max rounded-2xl border border-slate-200/80 shadow-lg bg-white text-slate-800 px-4 py-3 text-xs font-semibold"
      role="status"
    >
      <div className="flex gap-2 items-center justify-center">
        {isLoadingOnline ? (
          <Loader2 size={16} className="animate-spin text-blue-600" />
        ) : (
          <WifiOff size={16} className="text-amber-600" />
        )}
        {isLoadingOnline
            ? 'Đang tải bản đồ…'
            : 'Chưa tải được bản đồ nền'}
      </div>
      {!isLoadingOnline && (
        <div className="flex gap-2 justify-center mt-3">
          <button
            type="button"
            onClick={retry}
            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-blue-600 text-white"
          >
            <RefreshCw size={14} /> Thử lại
          </button>
          {onUseBasicMap && (
            <button
              type="button"
              onClick={onUseBasicMap}
              className="rounded-xl px-3 py-2.5 bg-slate-100"
            >
              Dùng bản đồ 2D
            </button>
          )}
        </div>
      )}
    </div>
  );
}
