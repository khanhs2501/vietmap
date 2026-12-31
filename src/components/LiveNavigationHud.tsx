import { memo, useState, type ReactNode } from 'react';
import { AlertTriangle, Fuel, Loader2, LocateFixed, Volume2, VolumeX, X } from 'lucide-react';
import type { CorridorPoiCategory, NavigationProgress, RouteStep } from '../types/map';
import { formatDistance, formatDuration, formatEta } from '../utils/formatters';
import { ManeuverGlyph } from './ManeuverGlyph';

interface LiveNavigationHudProps {
  notice?: string;
  currentStep: RouteStep | null;
  nextStep: RouteStep | null;
  progress: NavigationProgress | null;
  rerouting: boolean;
  autoFollow: boolean;
  voiceEnabled: boolean;
  isSimulated: boolean;
  simSpeedMultiplier: number;
  layerSwitcher?: ReactNode;
  onOpenReport?: () => void;
  onQuickCorridorSearch?: (category: CorridorPoiCategory) => void;
  onToggleVoice: () => void;
  onRecenter: () => void;
  onCycleSimSpeed: () => void;
  onExit: () => void;
}

function LiveNavigationHud({
  notice,
  currentStep,
  nextStep,
  progress,
  rerouting,
  autoFollow,
  voiceEnabled,
  isSimulated,
  simSpeedMultiplier,
  layerSwitcher,
  onOpenReport,
  onQuickCorridorSearch,
  onToggleVoice,
  onRecenter,
  onCycleSimSpeed,
  onExit,
}: LiveNavigationHudProps) {
  const [stopMenuOpen, setStopMenuOpen] = useState(false);
  const remainingDist = progress?.remainingDistance ?? 0;
  const remainingDur = progress?.remainingDuration ?? 0;
  const distToNext = progress?.distanceToNextStep ?? 0;

  return (
    <>
      <div className="nav-banner fixed top-3 left-3 right-3 md:left-1/2 md:-translate-x-1/2 md:w-full md:max-w-lg z-[1150] flex flex-col gap-1.5 animate-slide-down">
        <div className="rounded-2xl bg-emerald-700 text-white shadow-2xl border border-emerald-500/40 overflow-hidden">
          <div className="flex items-center gap-3.5 px-4 py-3">
            <div className="w-14 h-14 rounded-2xl bg-emerald-800/90 border border-white/15 flex items-center justify-center shrink-0">
              {rerouting ? (
                <Loader2 className="w-8 h-8 animate-spin text-white" />
              ) : (
                <ManeuverGlyph
                  type={currentStep?.iconType ?? 'straight'}
                  exitNumber={currentStep?.roundaboutExit}
                  bearingAfter={currentStep?.bearingAfter}
                  className="w-10 h-10 text-white"
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              {rerouting ? (
                <>
                  <p className="text-lg font-extrabold leading-tight">Đang tính lại lộ trình...</p>
                  <p className="text-xs text-emerald-100 mt-0.5">
                    Phát hiện bạn đã rời tuyến đường cũ
                  </p>
                </>
              ) : progress?.isArrived ? (
                <>
                  <p className="text-lg font-extrabold leading-tight">Bạn đã đến nơi!</p>
                  <p className="text-xs text-emerald-100 mt-0.5">Hành trình của bạn đã hoàn tất</p>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xl font-extrabold tabular-nums leading-none">
                      {progress ? `Còn ${formatDistance(distToNext)}` : 'Đang xác định vị trí…'}
                    </p>
                    {currentStep?.roundaboutExit && currentStep.roundaboutExit > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-bold tracking-wide text-emerald-50">
                        Lối ra số {currentStep.roundaboutExit}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-emerald-50 leading-snug mt-1 line-clamp-2">
                    {currentStep?.instruction || 'Tiếp tục theo tuyến đường đã chọn'}
                  </p>
                  {currentStep?.sign && (
                    <p className="text-xs mt-1 font-semibold text-emerald-100">
                      Theo biển {currentStep.sign}
                    </p>
                  )}
                  {currentStep?.laneHint && (
                    <p className="text-xs mt-1 font-semibold text-amber-200">
                      {currentStep.laneHint}
                    </p>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleVoice}
              className="p-2.5 rounded-xl bg-emerald-800/80 hover:bg-emerald-900 transition-colors shrink-0 cursor-pointer"
              title={voiceEnabled ? 'Tắt giọng nói chỉ dẫn' : 'Bật giọng nói chỉ dẫn'}
              aria-label={voiceEnabled ? 'Tắt giọng nói chỉ dẫn' : 'Bật giọng nói chỉ dẫn'}
            >
              {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 bg-emerald-800/90 text-xs text-emerald-100">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {nextStep ? (
                <>
                  <span className="text-emerald-200/85 shrink-0 font-medium">Sau đó:</span>
                  <ManeuverGlyph
                    type={nextStep.iconType}
                    exitNumber={nextStep.roundaboutExit}
                    className="w-4.5 h-4.5 text-emerald-200 shrink-0"
                  />
                  <p className="truncate flex-1">{nextStep.instruction}</p>
                </>
              ) : (
                <p className="truncate">Chế độ dẫn đường trực tiếp</p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isSimulated && (
                <button
                  type="button"
                  onClick={onCycleSimSpeed}
                  className="px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-white font-bold text-[11px] cursor-pointer"
                  title="Đổi tốc độ mô phỏng"
                >
                  {simSpeedMultiplier}x
                </button>
              )}
            </div>
          </div>
        </div>

        {notice && (
          <p
            role="alert"
            className="rounded-xl px-3 py-2 text-xs font-semibold bg-amber-100 text-amber-950 shadow-sm"
          >
            {notice}
          </p>
        )}
        {layerSwitcher}
      </div>

      <div className="nav-trip fixed bottom-3 left-3 right-3 md:left-1/2 md:-translate-x-1/2 md:w-full md:max-w-lg z-[1150] flex items-center justify-between gap-2.5 px-4 py-3 rounded-2xl bg-slate-900/96 text-white shadow-2xl border border-slate-700/80">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-emerald-400 tabular-nums">
                {progress ? formatDuration(remainingDur) : '—'}
              </span>
              <span className="text-xs font-semibold text-slate-300 tabular-nums">
                {progress && `· ${formatDistance(remainingDist)}`}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-medium">
              {progress
                ? progress.isArrived
                  ? 'Đã đến điểm đến'
                  : `Dự kiến đến lúc ${formatEta(remainingDur)}`
                : 'Đang chờ vị trí'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 relative">
          {onQuickCorridorSearch && (
            <div className="relative">
              <button
                type="button"
                aria-label="Tìm điểm dừng nhanh"
                aria-expanded={stopMenuOpen}
                onClick={() => setStopMenuOpen((v) => !v)}
                className="flex items-center justify-center size-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 transition-colors cursor-pointer"
                title="Tìm trạm xăng, sạc EV, dừng nghỉ dọc tuyến"
              >
                <Fuel className="w-4 h-4" />
              </button>
              {stopMenuOpen && (
                <div
                  className="absolute bottom-11 right-0 w-40 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-1.5 space-y-1 z-[1160]"
                  role="menu"
                >
                  {(
                    [
                      { id: 'fuel', label: 'Trạm xăng' },
                      { id: 'ev_charge', label: 'Sạc EV' },
                      { id: 'rest_area', label: 'Dừng nghỉ' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setStopMenuOpen(false);
                        onQuickCorridorSearch(item.id);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-100 hover:bg-slate-800 cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {onOpenReport && (
            <button
              type="button"
              aria-label="Báo cáo sự cố"
              onClick={onOpenReport}
              className="flex items-center justify-center size-9 rounded-xl bg-purple-600/90 hover:bg-purple-600 text-white transition-colors cursor-pointer"
              title="Báo cáo sự cố / camera"
            >
              <AlertTriangle className="w-4 h-4" />
            </button>
          )}
          {!autoFollow && (
            <button
              type="button"
              aria-label="Căn giữa"
              onClick={onRecenter}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold transition-colors cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" />
              <span className="hidden sm:inline">Căn giữa</span>
            </button>
          )}
          <button
            id="exit-navigation-btn"
            type="button"
            onClick={onExit}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Thoát</span>
          </button>
        </div>
      </div>
    </>
  );
}

export default memo(LiveNavigationHud);
