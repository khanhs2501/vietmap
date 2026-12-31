import { Loader2, LocateFixed, ShieldAlert, X } from 'lucide-react';
import type { LocationPermissionState } from '../hooks/useGeolocation';

interface LocationPermissionPromptProps {
  permissionState: LocationPermissionState;
  loading: boolean;
  error?: string | null;
  onRequestLocation: () => void;
  onDismiss: () => void;
  isDark?: boolean;
}

export default function LocationPermissionPrompt({
  permissionState,
  loading,
  error,
  onRequestLocation,
  onDismiss,
  isDark = false,
}: LocationPermissionPromptProps) {
  const isInsecure = typeof window !== 'undefined' && !window.isSecureContext;
  const isDenied = permissionState === 'denied';

  return (
    <div
      className={`fixed bottom-4 left-3 right-3 md:left-4 md:right-auto md:w-[360px] z-[1160] rounded-2xl border shadow-2xl backdrop-blur-md p-3.5 animate-slide-down ${
        isDark
          ? 'bg-slate-900/96 border-slate-700/80 text-slate-100'
          : 'bg-white/98 border-slate-200/90 text-slate-800'
      }`}
      role="dialog"
      aria-label="Yêu cầu quyền truy cập vị trí"
    >
      <div className="flex items-start gap-3">
        <span
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
            isDenied || isInsecure
              ? 'bg-amber-500/15 text-amber-500'
              : 'bg-blue-500/15 text-blue-600'
          }`}
        >
          {isDenied || isInsecure ? (
            <ShieldAlert className="w-5 h-5" />
          ) : (
            <LocateFixed className="w-5 h-5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-snug">
            {isInsecure
              ? 'Cần mở bằng HTTPS để dùng GPS'
              : isDenied
                ? 'Quyền vị trí đang bị chặn'
                : 'Bật vị trí của bạn'}
          </p>
          <p
            className={`text-xs mt-1 leading-relaxed ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            {isInsecure
              ? 'Trình duyệt điện thoại chỉ cấp quyền GPS trên HTTPS. Hãy truy cập https://vietmap.cloud.run.'
              : isDenied
                ? 'Hãy kiểm tra cả quyền Vị trí của trình duyệt (AA / Ổ khóa) và bật Dịch vụ vị trí (GPS) trong Cài đặt điện thoại. Nếu mở từ Zalo/Facebook, hãy mở trực tiếp bằng Safari hoặc Chrome rồi nhấn Thử lại.'
                : error ?? 'Cho phép truy cập GPS để định vị, xem tốc độ thực tế và dẫn đường 3D chính xác.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className={`p-1 rounded-full transition-colors cursor-pointer shrink-0 ${
            isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-400 hover:bg-slate-100'
          }`}
          aria-label="Đóng thông báo quyền vị trí"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!isInsecure && (
        <div className="flex items-center gap-2 mt-3">
          <button
            id="grant-location-btn"
            type="button"
            onClick={onRequestLocation}
            disabled={loading}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-70"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang xác định...
              </>
            ) : (
              <>
                <LocateFixed className="w-4 h-4" />
                {isDenied ? 'Thử lại' : 'Cho phép vị trí'}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
              isDark
                ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            Để sau
          </button>
        </div>
      )}
    </div>
  );
}
