import { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Construction,
  Droplets,
  ExternalLink,
  Loader2,
  TrafficCone,
  X,
} from 'lucide-react';
import type { CommunityReportKind, LatLng, ReportSeverity } from '../types/map';

interface CommunityReportModalProps {
  open: boolean;
  location: LatLng;
  signedIn: boolean;
  authFallbackUrl?: string | null;
  submitting: boolean;
  onSubmit: (payload: {
    kind: CommunityReportKind;
    severity: ReportSeverity;
    lat: number;
    lng: number;
    note: string;
    speedLimit: number;
  }) => Promise<boolean>;
  onClose: () => void;
  isDark?: boolean;
}

const REPORT_KINDS: Array<{
  id: CommunityReportKind;
  label: string;
  desc: string;
  icon: typeof Camera;
  accent: string;
}> = [
  {
    id: 'traffic_jam',
    label: 'Kẹt xe',
    desc: 'Ùn tắc / di chuyển chậm',
    icon: TrafficCone,
    accent: 'text-orange-600 bg-orange-500/15 border-orange-500/30',
  },
  {
    id: 'camera',
    label: 'Camera phạt nguội',
    desc: 'Bắn tốc độ / đèn đỏ',
    icon: Camera,
    accent: 'text-purple-600 bg-purple-500/15 border-purple-500/30',
  },
  {
    id: 'flood',
    label: 'Ngập nước',
    desc: 'Đường ngập / khó đi',
    icon: Droplets,
    accent: 'text-sky-600 bg-sky-500/15 border-sky-500/30',
  },
  {
    id: 'roadwork',
    label: 'Công trình',
    desc: 'Rào chắn / sửa đường',
    icon: Construction,
    accent: 'text-amber-600 bg-amber-500/15 border-amber-500/30',
  },
  {
    id: 'accident',
    label: 'Tai nạn',
    desc: 'Va chạm / cảnh báo gấp',
    icon: AlertTriangle,
    accent: 'text-rose-600 bg-rose-500/15 border-rose-500/30',
  },
];

const SEVERITIES: Array<{ id: ReportSeverity; label: string }> = [
  { id: 'low', label: 'Nhẹ' },
  { id: 'medium', label: 'Vừa' },
  { id: 'high', label: 'Nghiêm trọng' },
];

export default function CommunityReportModal({
  open,
  location,
  signedIn,
  authFallbackUrl,
  submitting,
  onSubmit,
  onClose,
  isDark = false,
}: CommunityReportModalProps) {
  const [kind, setKind] = useState<CommunityReportKind>('traffic_jam');
  const [severity, setSeverity] = useState<ReportSeverity>('medium');
  const [note, setNote] = useState('');
  const [speedLimit, setSpeedLimit] = useState('');
  const [localError, setLocalError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    const parsedSpeed = kind === 'camera' && speedLimit.trim() ? Number(speedLimit) : 0;
    if (
      kind === 'camera' &&
      speedLimit.trim() &&
      (!Number.isInteger(parsedSpeed) || parsedSpeed < 10 || parsedSpeed > 150)
    ) {
      setLocalError('Giới hạn tốc độ cần là số nguyên từ 10 đến 150 km/h.');
      return;
    }

    setLocalError('');
    const ok = await onSubmit({
      kind,
      severity,
      lat: location.lat,
      lng: location.lng,
      note: note.trim().slice(0, 180),
      speedLimit: parsedSpeed,
    });
    if (ok) {
      setNote('');
      setSpeedLimit('');
      onClose();
    } else {
      setLocalError('Chưa gửi được báo cáo. Hãy kiểm tra kết nối và đăng nhập lại.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-end md:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Báo cáo giao thông cộng đồng"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className={`w-full md:max-w-md rounded-t-3xl md:rounded-3xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isDark ? 'border-slate-800' : 'border-slate-100'
          }`}
        >
          <div>
            <h2 className="text-base font-bold">Báo cáo sự cố / camera</h2>
            <p className={`text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-full cursor-pointer ${
              isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
            }`}
            aria-label="Đóng cửa sổ báo cáo"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 max-h-[75dvh] overflow-y-auto map-scroll">
          <div className="grid grid-cols-2 gap-2">
            {REPORT_KINDS.map((item) => {
              const Icon = item.icon;
              const selected = kind === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setKind(item.id)}
                  aria-pressed={selected}
                  className={`flex items-start gap-2 p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    selected
                      ? 'border-blue-600 bg-blue-600/10 ring-1 ring-blue-500/40'
                      : isDark
                        ? 'border-slate-700/80 bg-slate-800/60 hover:bg-slate-800'
                        : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
                  }`}
                >
                  <span className={`p-1.5 rounded-xl border shrink-0 ${item.accent}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold leading-tight">{item.label}</p>
                    <p className={`text-[10px] mt-0.5 leading-snug ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <div>
            <p className={`text-xs font-semibold mb-1.5 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              Mức độ ảnh hưởng
            </p>
            <div className="grid grid-cols-3 gap-2">
              {SEVERITIES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSeverity(s.id)}
                  aria-pressed={severity === s.id}
                  className={`min-h-10 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    severity === s.id
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : isDark
                        ? 'border-slate-700 bg-slate-800 text-slate-300'
                        : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {kind === 'camera' && (
            <label className="block">
              <span className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                Tốc độ giới hạn (km/h, tùy chọn)
              </span>
              <input
                type="number"
                min={10}
                max={150}
                inputMode="numeric"
                value={speedLimit}
                onChange={(e) => setSpeedLimit(e.target.value)}
                placeholder="Ví dụ: 50, 60, 80..."
                className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 ${
                  isDark
                    ? 'bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-500'
                    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400'
                }`}
              />
            </label>
          )}

          <label className="block">
            <span className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              Ghi chú ngắn ({note.length}/180)
            </span>
            <textarea
              maxLength={180}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ví dụ: Ngập sâu nửa bánh xe gần ngã tư..."
              className={`mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none resize-none focus:ring-2 focus:ring-blue-500 ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-500'
                  : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400'
              }`}
            />
          </label>

          {!signedIn && (
            <p className={`text-[11px] rounded-xl px-3 py-2 ${isDark ? 'bg-blue-950/50 text-blue-200' : 'bg-blue-50 text-blue-900'}`}>
              Bạn sẽ đăng nhập Google nhanh khi bấm gửi để tránh báo cáo giả. Chỉ tên hiển thị công khai được lưu (không lộ email).
            </p>
          )}

          {authFallbackUrl && (
            <a
              href={authFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 w-full min-h-10 rounded-xl border border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-200 text-xs font-bold"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Mở trên trình duyệt để đăng nhập
            </a>
          )}

          {localError && (
            <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-300">
              {localError}
            </p>
          )}
        </div>

        <div
          className={`flex items-center gap-2 p-3 border-t ${
            isDark ? 'border-slate-800 bg-slate-950/40' : 'border-slate-100 bg-slate-50'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-4 min-h-11 rounded-xl border text-xs font-bold cursor-pointer ${
              isDark
                ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                : 'border-slate-200 text-slate-700 hover:bg-white'
            }`}
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 flex items-center justify-center gap-2 min-h-11 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {signedIn ? 'Gửi báo cáo lên bản đồ' : 'Đăng nhập Google & Gửi'}
          </button>
        </div>
      </form>
    </div>
  );
}
