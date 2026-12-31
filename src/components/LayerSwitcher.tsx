import { useState, useRef, useEffect } from 'react';
import { Check, Layers, Gauge, AlertTriangle, Activity } from 'lucide-react';
import type { CameraPerspective, TileLayerId } from '../types/map';
import CameraPerspectiveSwitcher from './CameraPerspectiveSwitcher';

interface LayerSwitcherProps {
  navigating?: boolean;
  perspective?: CameraPerspective;
  onChangePerspective?: (next: CameraPerspective) => void;
  activeLayer: TileLayerId;
  showSatelliteLabels: boolean;
  showSpeedSigns: boolean;
  showCommunityReports?: boolean;
  onToggleCommunityReports?: () => void;
  hasTomTomKey?: boolean;
  showTrafficOverlay?: boolean;
  onToggleTrafficOverlay?: () => void;
  onRestore3D?: () => void;
  onChangeLayer: (layer: TileLayerId) => void;
  onToggleSatelliteLabels: () => void;
  onToggleSpeedSigns: () => void;
}

interface LayerOption {
  id: TileLayerId;
  label: string;
  desc: string;
}

const LAYER_OPTIONS: LayerOption[] = [
  { id: 'standard', label: 'Tiêu chuẩn', desc: 'OpenStreetMap' },
  { id: 'satellite', label: 'Vệ tinh', desc: 'Esri Imagery' },
  { id: 'dark', label: 'Chế độ tối', desc: 'Esri Dark Gray' },
];

function LayerPreview({ id, compact = false }: { id: TileLayerId; compact?: boolean }) {
  const heightCls = compact ? 'w-full h-full' : 'w-full h-11 rounded-lg';
  if (id === 'satellite') {
    return (
      <div className={`${heightCls} overflow-hidden relative bg-[#1e3a2f]`}>
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 28% 35%, #2d5a43 0%, #1c3a2d 42%, #132833 100%)',
          }}
        />
        <svg viewBox="0 0 80 44" className="absolute inset-0 w-full h-full" preserveAspectRatio="xMidYMid slice">
          <path d="M0 30 Q25 18 45 26 T80 18 L80 44 L0 44 Z" fill="#1a4e68" opacity="0.85" />
          <path d="M12 0 L34 44 M0 20 L80 12" stroke="#d1fae5" strokeWidth="0.9" opacity="0.35" />
          <circle cx="52" cy="14" r="3" fill="#4d7c59" />
          <circle cx="62" cy="24" r="4" fill="#3a6b4c" />
        </svg>
      </div>
    );
  }
  if (id === 'dark') {
    return (
      <div className={`${heightCls} overflow-hidden relative bg-[#0f172a]`}>
        <svg viewBox="0 0 80 44" className="absolute inset-0 w-full h-full" preserveAspectRatio="xMidYMid slice">
          <rect width="80" height="44" fill="#111827" />
          <path d="M0 34 Q24 22 48 30 T80 22 L80 44 L0 44 Z" fill="#0b2239" />
          <path d="M0 14 L80 20" stroke="#475569" strokeWidth="2.5" />
          <path d="M24 0 L34 44" stroke="#334155" strokeWidth="2" />
          <path d="M56 0 L50 44" stroke="#64748b" strokeWidth="1.5" />
          <circle cx="28" cy="16" r="2.2" fill="#3b82f6" />
        </svg>
      </div>
    );
  }
  return (
    <div className={`${heightCls} overflow-hidden relative bg-[#eef2f0]`}>
      <svg viewBox="0 0 80 44" className="absolute inset-0 w-full h-full" preserveAspectRatio="xMidYMid slice">
        <rect width="80" height="44" fill="#f3f1ec" />
        <path d="M0 32 Q22 20 46 29 T80 20 L80 44 L0 44 Z" fill="#aad3df" />
        <rect x="44" y="4" width="18" height="12" rx="2" fill="#cbe6c2" />
        <path d="M0 16 L80 18" stroke="#f59e0b" strokeWidth="2.5" />
        <path d="M22 0 L30 44" stroke="#ffffff" strokeWidth="3" />
        <path d="M22 0 L30 44" stroke="#cbd5e1" strokeWidth="0.7" />
        <path d="M62 0 L56 44" stroke="#ffffff" strokeWidth="2" />
        <circle cx="25" cy="16.5" r="2.2" fill="#ea4335" />
      </svg>
    </div>
  );
}

export default function LayerSwitcher({
  navigating = false,
  perspective,
  onChangePerspective,
  activeLayer,
  showSatelliteLabels,
  showSpeedSigns,
  showCommunityReports = true,
  onToggleCommunityReports,
  hasTomTomKey = false,
  showTrafficOverlay = false,
  onToggleTrafficOverlay,
  onRestore3D,
  onChangeLayer,
  onToggleSatelliteLabels,
  onToggleSpeedSigns,
}: LayerSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const isDark = activeLayer === 'dark';

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      className={`flex flex-col items-end gap-2 ${
        navigating ? 'relative self-end' : 'fixed top-3 right-3 md:top-4 md:right-4 z-[1105]'
      }`}
    >
      <button
        id="layer-switcher-toggle"
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`relative ${navigating ? 'size-10' : 'w-[50px] h-[54px]'} rounded-xl overflow-hidden shadow-lg border-2 transition-all cursor-pointer group ${
          open
            ? 'border-blue-500 ring-2 ring-blue-500/25'
            : isDark
              ? 'border-slate-700 hover:border-slate-500'
              : 'border-white hover:border-blue-300'
        }`}
        aria-expanded={open}
        aria-label="Chuyển đổi lớp bản đồ"
        title="Chuyển đổi lớp bản đồ"
      >
        {navigating ? (
          <span className="grid place-items-center size-full bg-slate-900 text-white">
            <Layers size={19} />
          </span>
        ) : (
          <>
            <LayerPreview id={activeLayer} compact />
            <div className="absolute inset-0 bg-slate-950/28 group-hover:bg-slate-950/15 transition-colors flex flex-col items-center justify-end pb-1">
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-950/70 text-white text-[9px] font-bold leading-none backdrop-blur-xs">
                <Layers className="w-2.5 h-2.5" />
                Lớp
              </span>
            </div>
          </>
        )}
      </button>

      {open && (
        <div
          className={`p-3 rounded-2xl shadow-2xl border backdrop-blur-md w-[min(20rem,calc(100vw-1.5rem))] ${
            navigating ? 'absolute top-12 max-h-[45dvh]' : 'max-h-[calc(100dvh-6rem)]'
          } overflow-y-auto animate-slide-down ${
            isDark
              ? 'bg-slate-900/95 border-slate-700/80 text-slate-100'
              : 'bg-white/98 border-slate-200/90 text-slate-800'
          }`}
          role="menu"
          aria-label="Chọn lớp bản đồ"
        >
          <p
            className={`text-[11px] font-semibold uppercase tracking-wide px-0.5 mb-2 ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            Loại bản đồ
          </p>

          {onRestore3D && (
            <button
              type="button"
              className="mb-2 w-full rounded-lg bg-blue-600 py-2.5 text-white text-xs font-semibold"
              onClick={() => {
                setOpen(false);
                onRestore3D();
              }}
            >
              Thử lại bản đồ 3D
            </button>
          )}

          <div className="grid grid-cols-3 gap-2">
            {LAYER_OPTIONS.map((layer) => {
              const selected = layer.id === activeLayer;
              return (
                <button
                  key={layer.id}
                  id={`layer-option-${layer.id}`}
                  type="button"
                  onClick={() => onChangeLayer(layer.id)}
                  className={`flex flex-col items-center p-1.5 rounded-xl border transition-all cursor-pointer relative ${
                    selected
                      ? isDark
                        ? 'border-blue-500 bg-blue-500/15'
                        : 'border-blue-600 bg-blue-50'
                      : isDark
                        ? 'border-transparent hover:bg-slate-800'
                        : 'border-transparent hover:bg-slate-100'
                  }`}
                  aria-pressed={selected}
                >
                  <LayerPreview id={layer.id} />
                  {selected && (
                    <span className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-sm">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                  <span
                    className={`mt-1.5 text-[11px] font-semibold leading-tight text-center ${
                      selected
                        ? isDark
                          ? 'text-blue-300'
                          : 'text-blue-700'
                        : isDark
                          ? 'text-slate-200'
                          : 'text-slate-700'
                    }`}
                  >
                    {layer.label}
                  </span>
                  <span className="text-[9px] text-slate-400 leading-tight mt-0.5 truncate max-w-full">
                    {layer.desc}
                  </span>
                </button>
              );
            })}
          </div>

          {perspective && onChangePerspective && (
            <div className="mt-3 pt-3 border-t border-slate-400/25">
              <p className="text-[11px] font-semibold uppercase tracking-wide px-0.5 mb-2 opacity-75">
                Góc nhìn
              </p>
              <CameraPerspectiveSwitcher
                value={perspective}
                isDark={isDark}
                onChange={(next) => {
                  onChangePerspective(next);
                  setOpen(false);
                }}
              />
            </div>
          )}

          <div
            className={`mt-3 pt-2.5 border-t space-y-2 ${
              isDark ? 'border-slate-800' : 'border-slate-100'
            }`}
          >
            {activeLayer === 'satellite' && (
              <label className="flex items-center justify-between gap-2 px-1 py-1 rounded-lg cursor-pointer">
                <span className="text-xs font-semibold">Hiển thị nhãn bản đồ</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showSatelliteLabels}
                  onClick={onToggleSatelliteLabels}
                  className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                    showSatelliteLabels ? 'bg-blue-600' : isDark ? 'bg-slate-700' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      showSatelliteLabels ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>
            )}

            <label className="flex items-center justify-between gap-2 px-1 py-1 rounded-lg cursor-pointer">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <Gauge className="w-3.5 h-3.5 text-rose-500" />
                Tốc độ, Đèn &amp; Camera
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={showSpeedSigns}
                onClick={onToggleSpeedSigns}
                className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                  showSpeedSigns ? 'bg-rose-600' : isDark ? 'bg-slate-700' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                    showSpeedSigns ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </label>

            {onToggleCommunityReports && (
              <label className="flex items-center justify-between gap-2 px-1 py-1 rounded-lg cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-purple-500" />
                  Báo cáo cộng đồng
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showCommunityReports}
                  onClick={onToggleCommunityReports}
                  className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                    showCommunityReports ? 'bg-purple-600' : isDark ? 'bg-slate-700' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      showCommunityReports ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>
            )}

            {hasTomTomKey && onToggleTrafficOverlay && (
              <label className="flex items-center justify-between gap-2 px-1 py-1 rounded-lg cursor-pointer">
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <Activity className="w-3.5 h-3.5 text-emerald-500" />
                  Giao thông trực tiếp (TomTom)
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showTrafficOverlay}
                  onClick={onToggleTrafficOverlay}
                  className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                    showTrafficOverlay ? 'bg-emerald-600' : isDark ? 'bg-slate-700' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      showTrafficOverlay ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
