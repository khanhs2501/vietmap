import { memo, useEffect, useRef } from 'react';
import { Volume2, VolumeX, X, AlertTriangle } from 'lucide-react';
import type { CurrentSpeedLimit } from '../types/map';
import { playNavChime, speakVietnamese } from '../utils/soundAlerts';

interface SpeedHudProps {
  speedKmh: number;
  speedLimit: CurrentSpeedLimit | null;
  alertMuted: boolean;
  voiceEnabled?: boolean;
  onToggleAlertMute: () => void;
  onClose?: () => void;
  isNavigating?: boolean;
  isSimulated?: boolean;
  sidebarOffsetDesktop?: boolean;
  isDark?: boolean;
}

function SpeedHud({
  speedKmh,
  speedLimit,
  alertMuted,
  voiceEnabled = false,
  onToggleAlertMute,
  onClose,
  isNavigating = false,
  isSimulated = false,
  sidebarOffsetDesktop = false,
  isDark = false,
}: SpeedHudProps) {
  const roundedSpeed = Math.max(0, Math.round(speedKmh));
  const limit = speedLimit?.limitKmh ?? null;
  const isOverspeed = speedLimit?.source === 'osm' && limit !== null && roundedSpeed > limit + 3;
  const lastAlertAtRef = useRef<number>(0);
  const lastVoiceAtRef = useRef<number>(0);

  useEffect(() => {
    if (!isOverspeed || alertMuted) return;
    const now = Date.now();
    if (now - lastAlertAtRef.current >= 8000) {
      lastAlertAtRef.current = now;
      playNavChime('overspeed');
    }
    if (voiceEnabled && limit !== null && now - lastVoiceAtRef.current >= 15000) {
      lastVoiceAtRef.current = now;
      speakVietnamese(`Bạn đang vượt tốc độ giới hạn ${limit} ki lô mét trên giờ`);
    }
  }, [isOverspeed, alertMuted, voiceEnabled, limit]);

  const positionClass = isNavigating
    ? 'nav-speed fixed bottom-24 left-4 z-[1140]'
    : sidebarOffsetDesktop
      ? 'fixed bottom-8 left-4 md:left-[432px] z-[1050]'
      : 'fixed bottom-8 left-4 z-[1050]';

  return (
    <div className={`${positionClass} flex flex-col gap-1.5 transition-all duration-300`}>
      {isOverspeed && (
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] font-bold shadow-lg self-start animate-bounce">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Vượt mức ghi trên bản đồ</span>
        </div>
      )}

      <div
        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border ${
          isNavigating ? '' : 'backdrop-blur-md'
        } shadow-xl transition-all ${
          isOverspeed
            ? 'bg-rose-600/95 border-rose-300 text-white animate-overspeed'
            : isDark
              ? 'bg-slate-900/95 border-slate-700/80 text-slate-100'
              : 'bg-white/96 border-slate-200/90 text-slate-900'
        }`}
        aria-label="Đồng hồ tốc độ và biển báo giới hạn"
      >
        {/* Circular Vietnamese Speed Limit Sign */}
        <div className="relative flex flex-col items-center shrink-0">
          <div
            className={`w-12 h-12 rounded-full bg-white border-[4px] border-red-600 flex items-center justify-center shadow-sm ${
              isOverspeed ? 'ring-2 ring-white' : ''
            }`}
            title={
              speedLimit
                ? `Giới hạn ${limit} km/h (${speedLimit.source === 'osm' ? 'Biển báo OSM' : 'Ước tính theo cấp đường'})`
                : 'Chưa có dữ liệu biển báo tốc độ'
            }
          >
            <span
              className={`font-extrabold tabular-nums text-slate-900 leading-none ${
                limit !== null && limit >= 100 ? 'text-[15px]' : 'text-[19px]'
              }`}
            >
              {limit !== null ? limit : '--'}
            </span>
          </div>
          {speedLimit && (
            <span
              className={`mt-0.5 text-[11px] font-semibold uppercase tracking-tight leading-none ${
                isOverspeed
                  ? 'text-rose-100'
                  : isDark
                    ? 'text-slate-400'
                    : 'text-slate-500'
              }`}
            >
              {speedLimit.source === 'osm' ? 'OSM' : 'Ước tính'}
            </span>
          )}
        </div>

        {/* Divider */}
        <div
          className={`w-px h-10 shrink-0 ${
            isOverspeed ? 'bg-white/30' : isDark ? 'bg-slate-700' : 'bg-slate-200'
          }`}
        />

        {/* Digital live speedometer */}
        <div className="flex flex-col min-w-[66px]">
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-extrabold tabular-nums leading-none tracking-tight">
              {roundedSpeed}
            </span>
            <span
              className={`text-[11px] font-bold ${
                isOverspeed ? 'text-rose-100' : isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              km/h
            </span>
          </div>
          <span
            className={`text-[10px] mt-1 truncate max-w-[130px] font-medium ${
              isOverspeed ? 'text-rose-100' : isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
            title={speedLimit?.roadName || 'Tốc độ trực tiếp'}
          >
            {isSimulated
              ? 'Tốc độ mô phỏng'
              : speedLimit?.roadName || 'Tốc độ GPS trực tiếp'}
          </span>
        </div>

        {/* Controls */}
        <div className="flex flex-col gap-1 shrink-0 ml-0.5">
          <button
            type="button"
            onClick={onToggleAlertMute}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isOverspeed
                ? 'hover:bg-white/20 text-white'
                : isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-100 text-slate-600'
            }`}
            title={alertMuted ? 'Bật âm cảnh báo vượt tốc độ' : 'Tắt âm cảnh báo vượt tốc độ'}
            aria-label={alertMuted ? 'Bật âm cảnh báo' : 'Tắt âm cảnh báo'}
          >
            {alertMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          {!isNavigating && onClose && (
            <button
              type="button"
              onClick={onClose}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isOverspeed
                  ? 'hover:bg-white/20 text-white'
                  : isDark
                    ? 'hover:bg-slate-800 text-slate-400'
                    : 'hover:bg-slate-100 text-slate-500'
              }`}
              title="Đóng đồng hồ tốc độ"
              aria-label="Đóng đồng hồ tốc độ"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(SpeedHud);
