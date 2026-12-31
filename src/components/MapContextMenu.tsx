import { useEffect, useRef } from 'react';
import { Navigation, Flag, MapPin, Copy, Ruler, AlertTriangle } from 'lucide-react';
import type { ContextMenuState } from '../types/map';
import { formatCoords } from '../utils/formatters';

interface MapContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
  onDirectionsFrom: (lat: number, lng: number) => void;
  onDirectionsTo: (lat: number, lng: number) => void;
  onLookupAddress: (lat: number, lng: number) => void;
  onStartMeasure: (lat: number, lng: number) => void;
  onCopyCoords: (lat: number, lng: number) => void;
  onReportHere?: (lat: number, lng: number) => void;
  isDark?: boolean;
}

export default function MapContextMenu({
  menu,
  onClose,
  onDirectionsFrom,
  onDirectionsTo,
  onLookupAddress,
  onStartMeasure,
  onCopyCoords,
  onReportHere,
  isDark = false,
}: MapContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const menuWidth = 252;
  const menuHeight = onReportHere ? 320 : 272;
  const left = Math.min(Math.max(8, menu.x), Math.max(8, window.innerWidth - menuWidth - 8));
  const top = Math.min(Math.max(8, menu.y), Math.max(8, window.innerHeight - menuHeight - 8));
  const { lat, lng } = menu.latlng;

  const itemClass = `w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium text-left transition-colors cursor-pointer ${
    isDark ? 'text-slate-100 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-100'
  }`;

  return (
    <div
      ref={menuRef}
      style={{ left, top, width: menuWidth }}
      className={`fixed z-[1300] rounded-2xl shadow-2xl border overflow-hidden backdrop-blur-md animate-fade-in ${
        isDark ? 'bg-slate-900/96 border-slate-700/80' : 'bg-white/98 border-slate-200/90'
      }`}
      role="menu"
      aria-label="Menu thao tác nhanh trên bản đồ"
    >
      <div className="py-1.5">
        <button
          type="button"
          className={itemClass}
          onClick={() => {
            onDirectionsFrom(lat, lng);
            onClose();
          }}
          role="menuitem"
        >
          <span className="w-7 h-7 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
            <Navigation className="w-3.5 h-3.5" />
          </span>
          Chỉ đường từ đây
        </button>

        <button
          type="button"
          className={itemClass}
          onClick={() => {
            onDirectionsTo(lat, lng);
            onClose();
          }}
          role="menuitem"
        >
          <span className="w-7 h-7 rounded-full bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0">
            <Flag className="w-3.5 h-3.5" />
          </span>
          Chỉ đường đến đây
        </button>

        <button
          type="button"
          className={itemClass}
          onClick={() => {
            onLookupAddress(lat, lng);
            onClose();
          }}
          role="menuitem"
        >
          <span className="w-7 h-7 rounded-full bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
            <MapPin className="w-3.5 h-3.5" />
          </span>
          Xem địa chỉ tại đây
        </button>

        <button
          type="button"
          className={itemClass}
          onClick={() => {
            onStartMeasure(lat, lng);
            onClose();
          }}
          role="menuitem"
        >
          <span className="w-7 h-7 rounded-full bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
            <Ruler className="w-3.5 h-3.5" />
          </span>
          Đo khoảng cách từ đây
        </button>

        {onReportHere && (
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onReportHere(lat, lng);
              onClose();
            }}
            role="menuitem"
          >
            <span className="w-7 h-7 rounded-full bg-purple-500/15 text-purple-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
            </span>
            Báo cáo sự cố / camera tại đây
          </button>
        )}

        <button
          type="button"
          className={itemClass}
          onClick={() => {
            onCopyCoords(lat, lng);
            onClose();
          }}
          role="menuitem"
        >
          <span
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
              isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <Copy className="w-3.5 h-3.5" />
          </span>
          Sao chép tọa độ
        </button>
      </div>

      <div
        className={`px-3.5 py-2 text-[11px] font-mono border-t flex items-center justify-between ${
          isDark
            ? 'bg-slate-950/60 border-slate-800 text-slate-400'
            : 'bg-slate-50 border-slate-100 text-slate-500'
        }`}
      >
        <span>{formatCoords(lat, lng, 5)}</span>
      </div>
    </div>
  );
}
