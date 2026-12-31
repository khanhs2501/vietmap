import { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Ban,
  Bike,
  Bookmark,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Crosshair,
  Download,
  Footprints,
  GripVertical,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  Play,
  Plus,
  Share2,
  Star,
  Ticket,
  Trash2,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  CommunityReport,
  CorridorPoi,
  CorridorPoiCategory,
  LatLng,
  MapBounds,
  MapPickTarget,
  Place,
  RouteOption,
  RouteStep,
  RouteTollBooth,
  TravelMode,
  VehicleTollGroup,
  Waypoint,
} from '../types/map';
import { useDebounce } from '../hooks/useDebounce';
import {
  CORRIDOR_POI_CATEGORIES,
  GeocodingError,
  searchPlaces,
  stripVietnameseDiacritics,
} from '../services/geocodingService';
import { formatVnd, VEHICLE_TOLL_GROUPS } from '../services/tollService';
import { estimateTrafficAdjustedEta } from '../utils/trafficEta';
import {
  formatDistance,
  formatDuration,
  formatEta,
  getWaypointLabel,
  haversineDistance,
} from '../utils/formatters';
import { ManeuverGlyph } from './ManeuverGlyph';

function MotorcycleIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="5.5" cy="17.5" r="3" />
      <circle cx="18.5" cy="17.5" r="3" />
      <path d="M5.5 14.5l4-5h4l2.5 5" />
      <path d="M13.5 9.5L15 6h2.5" />
      <path d="M8.5 17.5h7" />
      <path d="M9.5 9.5H7" />
    </svg>
  );
}

interface DirectionsPanelProps {
  waypoints: Waypoint[];
  travelMode: TravelMode;
  avoidHighways: boolean;
  tollBooths?: RouteTollBooth[];
  vehicleTollGroup?: VehicleTollGroup;
  onChangeVehicleTollGroup?: (group: VehicleTollGroup) => void;
  communityReports?: CommunityReport[];
  corridorCategory?: CorridorPoiCategory | null;
  corridorPois?: CorridorPoi[];
  loadingCorridorPois?: boolean;
  onSearchCorridor?: (category: CorridorPoiCategory | null) => void;
  onAddCorridorStop?: (place: Place) => void;
  offlineSaved?: boolean;
  downloadingOffline?: boolean;
  offlineProgress?: { done: number; total: number } | null;
  onDownloadOffline?: () => void;
  routes: RouteOption[];
  selectedRouteIndex: number;
  activeStepId: string | null;
  loadingRoute: boolean;
  routeError: string | null;
  mapCenter: LatLng;
  mapBounds?: MapBounds | null;
  favorites?: Place[];
  history?: Place[];
  mapPickTarget: MapPickTarget;
  locatingGps: boolean;
  onClose: () => void;
  onChangeMode: (mode: TravelMode) => void;
  onToggleAvoidHighways: () => void;
  onSelectTollBooth?: (booth: RouteTollBooth) => void;
  onUpdateWaypointLabel: (id: string, label: string) => void;
  onSetWaypointPlace: (id: string, place: Place | null) => void;
  onUseCurrentLocation: (id: string) => void;
  onStartPickOnMap: (target: MapPickTarget) => void;
  onSwapWaypoints: () => void;
  onReorderWaypoints: (fromIndex: number, toIndex: number) => void;
  onAddWaypoint: () => void;
  onRemoveWaypoint: (id: string) => void;
  onSelectRoute: (index: number) => void;
  onSelectStep: (step: RouteStep) => void;
  onStartNavigation: () => void;
  onStartSimulation: () => void;
  routeSaved?: boolean;
  onToggleSavedRoute?: () => void;
  onShareRoute: () => void;
  onRetryRoute: () => void;
  onNotifyError: (msg: string) => void;
  isDark?: boolean;
}

const TRAVEL_MODES: Array<{ id: TravelMode; label: string }> = [
  { id: 'driving', label: 'Ô tô' },
  { id: 'motorcycle', label: 'Xe máy' },
  { id: 'cycling', label: 'Xe đạp' },
  { id: 'walking', label: 'Đi bộ' },
];

function TravelModeIcon({ id }: { id: TravelMode }) {
  switch (id) {
    case 'driving':
      return <Car className="w-3.5 h-3.5" />;
    case 'motorcycle':
      return <MotorcycleIcon className="w-4 h-4" />;
    case 'cycling':
      return <Bike className="w-3.5 h-3.5" />;
    case 'walking':
      return <Footprints className="w-3.5 h-3.5" />;
  }
}

function getManeuverTileClass(
  iconType: RouteStep['iconType'],
  isActive: boolean,
  isDark: boolean,
): string {
  if (isActive) return 'bg-blue-600 text-white shadow-sm';
  if (iconType === 'depart') return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400';
  if (iconType === 'arrive') return 'bg-rose-500/15 text-rose-600 dark:text-rose-400';
  if (iconType.startsWith('roundabout')) {
    return isDark ? 'bg-indigo-500/20 text-indigo-300' : 'bg-indigo-50 text-indigo-700';
  }
  if (iconType.startsWith('uturn')) {
    return isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-50 text-amber-700';
  }
  if (
    iconType.startsWith('ramp') ||
    iconType.startsWith('fork') ||
    iconType.startsWith('merge')
  ) {
    return isDark ? 'bg-sky-500/20 text-sky-300' : 'bg-sky-50 text-sky-700';
  }
  return isDark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700';
}

interface WaypointInputRowProps {
  waypoint: Waypoint;
  index: number;
  total: number;
  mapCenter: LatLng;
  mapBounds?: MapBounds | null;
  favorites: Place[];
  history: Place[];
  isPickingThis: boolean;
  locatingGps: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isDragging: boolean;
  isDragOver: boolean;
  onLabelChange: (val: string) => void;
  onSelectPlace: (place: Place | null) => void;
  onUseCurrentLocation: () => void;
  onPickOnMap: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onRemove?: () => void;
  onNotifyError: (msg: string) => void;
  isDark: boolean;
}

function WaypointInputRow({
  waypoint,
  index,
  total,
  mapCenter,
  mapBounds,
  favorites,
  history,
  isPickingThis,
  locatingGps,
  canMoveUp,
  canMoveDown,
  isDragging,
  isDragOver,
  onLabelChange,
  onSelectPlace,
  onUseCurrentLocation,
  onPickOnMap,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onRemove,
  onNotifyError,
  isDark,
}: WaypointInputRowProps) {
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [handleActive, setHandleActive] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  const shouldSearch =
    focused && waypoint.label.trim().length >= 2 && waypoint.place?.name !== waypoint.label;
  const debouncedInput = useDebounce(shouldSearch ? waypoint.label : '', 400);

  const localMatches = useMemo(() => {
    const q = stripVietnameseDiacritics(waypoint.label);
    if (!shouldSearch || q.length < 2) return [];
    const seen = new Set<string>();
    const list: Array<{ place: Place; source: 'fav' | 'hist' }> = [];

    for (const p of favorites) {
      const hay = stripVietnameseDiacritics(`${p.name} ${p.address}`);
      if (hay.includes(q) && !seen.has(p.id)) {
        seen.add(p.id);
        list.push({ place: p, source: 'fav' });
      }
    }
    for (const p of history) {
      const hay = stripVietnameseDiacritics(`${p.name} ${p.address}`);
      if (hay.includes(q) && !seen.has(p.id)) {
        seen.add(p.id);
        list.push({ place: p, source: 'hist' });
      }
    }
    return list.slice(0, 3);
  }, [favorites, history, waypoint.label, shouldSearch]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (rowRef.current && !rowRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    const q = debouncedInput.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);

    searchPlaces(q, mapCenter, controller.signal, mapBounds ?? undefined)
      .then((res) => {
        if (controller.signal.aborted) return;
        setSuggestions(res.slice(0, 6));
        setSearching(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setSuggestions([]);
        setSearching(false);
        if (err instanceof GeocodingError && err.code !== 'ABORTED') {
          onNotifyError(err.message);
        }
      });

    return () => controller.abort();
  }, [debouncedInput, mapCenter.lat.toFixed(2), mapCenter.lng.toFixed(2), mapBounds, onNotifyError]);

  const isOrigin = index === 0;
  const isDest = index === total - 1;
  const badgeText = getWaypointLabel(index, total);
  const placeholder = isOrigin
    ? 'Chọn điểm đi (A)...'
    : isDest
      ? 'Chọn điểm đến (B)...'
      : `Chọn điểm dừng ${index}...`;

  const badgeClass = isOrigin
    ? 'bg-emerald-600 text-white'
    : isDest
      ? 'bg-rose-600 text-white'
      : 'bg-amber-500 text-white';

  const dedupedRemoteSuggestions = useMemo(() => {
    const localIds = new Set(localMatches.map((m) => m.place.id));
    return suggestions.filter((s) => !localIds.has(s.id));
  }, [localMatches, suggestions]);

  return (
    <div
      ref={rowRef}
      draggable={handleActive}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
        onDragStart();
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={() => {
        setHandleActive(false);
        onDragEnd();
      }}
      className={`relative flex items-center gap-1 rounded-xl transition-all ${
        isDragging ? 'opacity-45 scale-[0.99]' : ''
      } ${
        isDragOver
          ? 'ring-2 ring-blue-500 bg-blue-500/10'
          : ''
      }`}
    >
      {/* Drag handle + A/1/B badge */}
      <div
        className="flex items-center shrink-0 cursor-grab active:cursor-grabbing select-none"
        onMouseDown={() => setHandleActive(true)}
        onMouseUp={() => setHandleActive(false)}
        onMouseLeave={() => {
          if (!isDragging) setHandleActive(false);
        }}
        title="Kéo để đổi vị trí điểm này"
        aria-label={`Kéo để đổi vị trí ${isOrigin ? 'Điểm đi A' : isDest ? 'Điểm đến B' : `Điểm dừng ${index}`}`}
      >
        <GripVertical
          className={`w-3.5 h-3.5 -mr-0.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}
        />
        <span
          className={`relative z-10 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shadow-xs ${badgeClass}`}
        >
          {badgeText}
        </span>
      </div>

      {/* Input box */}
      <div
        className={`flex-1 min-w-0 flex items-center gap-1 rounded-xl border px-2 py-1.5 transition-all ${
          isPickingThis
            ? 'border-blue-500 ring-2 ring-blue-500/25 bg-blue-500/10'
            : focused
              ? isDark
                ? 'bg-slate-800 border-blue-500/70'
                : 'bg-white border-blue-500/70'
              : isDark
                ? 'bg-slate-800/70 border-slate-700/80'
                : 'bg-slate-50 border-slate-200'
        }`}
      >
        <input
          type="text"
          value={waypoint.label}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            onLabelChange(e.target.value);
            if (waypoint.place) onSelectPlace(null);
            setFocused(true);
          }}
          placeholder={placeholder}
          className={`flex-1 min-w-0 bg-transparent text-xs sm:text-sm outline-none placeholder:text-slate-400 ${
            isDark ? 'text-slate-100' : 'text-slate-800'
          }`}
          autoComplete="off"
        />

        {searching && <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin shrink-0" />}

        {waypoint.label && !searching && (
          <button
            type="button"
            onClick={() => {
              onLabelChange('');
              onSelectPlace(null);
              setSuggestions([]);
            }}
            className={`p-1 rounded-full transition-colors cursor-pointer shrink-0 ${
              isDark ? 'text-slate-400 hover:text-slate-100' : 'text-slate-400 hover:text-slate-700'
            }`}
            aria-label="Xóa nội dung ô này"
            title="Xóa chữ"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setFocused(false);
            onPickOnMap();
          }}
          className={`p-1 rounded-lg transition-colors cursor-pointer shrink-0 ${
            isPickingThis
              ? 'bg-blue-600 text-white'
              : isDark
                ? 'text-slate-400 hover:text-blue-400 hover:bg-slate-700'
                : 'text-slate-400 hover:text-blue-600 hover:bg-slate-200/70'
          }`}
          title="Chọn trực tiếp trên bản đồ"
          aria-label="Chọn điểm trên bản đồ"
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Explicit Up / Down reorder buttons for effortless mobile & desktop control */}
      <div className="flex flex-col shrink-0">
        <button
          type="button"
          onClick={onMoveUp}
          disabled={!canMoveUp}
          className={`p-0.5 rounded transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
            isDark
              ? 'text-slate-400 hover:text-blue-400 hover:bg-slate-800'
              : 'text-slate-500 hover:text-blue-600 hover:bg-slate-200/70'
          }`}
          title="Đưa điểm này lên trên"
          aria-label="Đưa điểm lên trên"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={!canMoveDown}
          className={`p-0.5 rounded transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
            isDark
              ? 'text-slate-400 hover:text-blue-400 hover:bg-slate-800'
              : 'text-slate-500 hover:text-blue-600 hover:bg-slate-200/70'
          }`}
          title="Đưa điểm này xuống dưới"
          aria-label="Đưa điểm xuống dưới"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Delete ANY waypoint when there are more than 2 stops */}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className={`p-1 rounded-lg transition-colors cursor-pointer shrink-0 ${
            isDark
              ? 'text-slate-400 hover:text-rose-400 hover:bg-slate-800'
              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
          }`}
          title="Xóa điểm này khỏi lộ trình"
          aria-label="Xóa điểm này khỏi lộ trình"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}

      {focused && (
        <div
          className={`absolute top-full left-10 right-0 mt-1.5 rounded-xl border shadow-xl overflow-hidden z-[1250] max-h-64 overflow-y-auto map-scroll animate-slide-down ${
            isDark
              ? 'bg-slate-900 border-slate-700 text-slate-100'
              : 'bg-white border-slate-200 text-slate-800'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setFocused(false);
              onUseCurrentLocation();
            }}
            disabled={locatingGps}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-left border-b transition-colors cursor-pointer ${
              isDark
                ? 'border-slate-800 text-blue-400 hover:bg-slate-800'
                : 'border-slate-100 text-blue-600 hover:bg-blue-50'
            }`}
          >
            {locatingGps ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <LocateFixed className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Vị trí hiện tại của tôi</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFocused(false);
              onPickOnMap();
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-left border-b transition-colors cursor-pointer ${
              isDark
                ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                : 'border-slate-100 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
            <span>Chọn một điểm trên bản đồ</span>
          </button>

          {localMatches.map(({ place, source }) => (
            <button
              key={`local_${source}_${place.id}`}
              type="button"
              onClick={() => {
                onSelectPlace(place);
                setFocused(false);
              }}
              className={`w-full flex items-start gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-50'
              }`}
            >
              {source === 'fav' ? (
                <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0 mt-0.5" />
              ) : (
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold truncate">{place.name}</p>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    {formatDistance(haversineDistance(mapCenter, place))}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 truncate">{place.address}</p>
              </div>
            </button>
          ))}

          {searching && (
            <div className="px-3 py-3 flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Đang tìm kiếm thông minh...
            </div>
          )}

          {!searching &&
            dedupedRemoteSuggestions.map((place) => (
              <button
                key={place.id}
                type="button"
                onClick={() => {
                  onSelectPlace(place);
                  setFocused(false);
                }}
                className={`w-full flex items-start gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-50'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold truncate">{place.name}</p>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {formatDistance(haversineDistance(mapCenter, place))}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    {place.category && (
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-px rounded shrink-0 ${
                          isDark
                            ? 'bg-blue-500/20 text-blue-300'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {place.category}
                      </span>
                    )}
                    <p className="text-[11px] text-slate-400 truncate">{place.address}</p>
                  </div>
                </div>
              </button>
            ))}

          {!searching &&
            shouldSearch &&
            localMatches.length === 0 &&
            dedupedRemoteSuggestions.length === 0 &&
            debouncedInput.trim().length >= 2 && (
              <p className="px-3 py-2.5 text-xs text-slate-400 text-center">
                Không tìm thấy gợi ý phù hợp.
              </p>
            )}
        </div>
      )}
    </div>
  );
}

export default function DirectionsPanel({
  waypoints,
  travelMode,
  avoidHighways,
  tollBooths = [],
  vehicleTollGroup = 1,
  onChangeVehicleTollGroup,
  communityReports = [],
  corridorCategory = null,
  corridorPois = [],
  loadingCorridorPois = false,
  onSearchCorridor,
  onAddCorridorStop,
  offlineSaved = false,
  downloadingOffline = false,
  offlineProgress = null,
  onDownloadOffline,
  routes,
  selectedRouteIndex,
  activeStepId,
  loadingRoute,
  routeError,
  mapCenter,
  mapBounds = null,
  favorites = [],
  history = [],
  mapPickTarget,
  locatingGps,
  onClose,
  onChangeMode,
  onToggleAvoidHighways,
  onSelectTollBooth,
  onUpdateWaypointLabel,
  onSetWaypointPlace,
  onUseCurrentLocation,
  onStartPickOnMap,
  onSwapWaypoints,
  onReorderWaypoints,
  onAddWaypoint,
  onRemoveWaypoint,
  onSelectRoute,
  onSelectStep,
  onStartNavigation,
  onStartSimulation,
  routeSaved = false,
  onToggleSavedRoute,
  onShareRoute,
  onRetryRoute,
  onNotifyError,
  isDark = false,
}: DirectionsPanelProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const activeRoute = routes[selectedRouteIndex] ?? null;
  const trafficEta = useMemo(
    () => (activeRoute ? estimateTrafficAdjustedEta(activeRoute, travelMode, communityReports) : null),
    [activeRoute, travelMode, communityReports],
  );
  const hasResultsOrError = Boolean(activeRoute) || Boolean(routeError);

  useEffect(() => {
    if (hasResultsOrError && window.matchMedia('(max-width: 47.999rem)').matches) {
      resultsRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [hasResultsOrError]);

  const activeStepIdx = activeRoute
    ? activeRoute.steps.findIndex((s) => s.id === activeStepId)
    : -1;
  const knownTollTotal = useMemo(
    () => tollBooths.reduce((sum, b) => sum + (b.feeVnd ?? 0), 0),
    [tollBooths],
  );
  const hasUnknownToll = useMemo(
    () => tollBooths.some((b) => b.boothRole !== 'entry' && b.feeVnd === null),
    [tollBooths],
  );

  return (
    <div
      ref={scrollContainerRef}
      className="directions-panel min-h-0 overflow-y-auto map-scroll overscroll-contain"
    >
      {/* Header + 4 travel modes */}
      <div
        className={`px-3 pt-3 pb-3 border-b shrink-0 ${
          isDark ? 'border-slate-800' : 'border-slate-100'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5 mb-3">
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
              isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
            aria-label="Quay lại tìm kiếm"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div
            className={`flex-1 grid grid-cols-4 gap-0.5 p-1 rounded-xl ${
              isDark ? 'bg-slate-800/80' : 'bg-slate-100'
            }`}
            role="tablist"
            aria-label="Phương tiện di chuyển"
          >
            {TRAVEL_MODES.map(({ id, label }) => {
              const selected = id === travelMode;
              return (
                <button
                  key={id}
                  id={`travel-mode-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onChangeMode(id)}
                  className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 min-h-10 py-1.5 px-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    selected
                      ? isDark
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-white text-blue-600 shadow-sm'
                      : isDark
                        ? 'text-slate-400 hover:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <TravelModeIcon id={id} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Driving avoid-highways toggle */}
        {travelMode === 'driving' && (
          <div className="mb-2.5">
            <button
              id="avoid-highways-toggle"
              type="button"
              role="switch"
              aria-checked={avoidHighways}
              onClick={onToggleAvoidHighways}
              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                avoidHighways
                  ? isDark
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                    : 'bg-emerald-50/90 border-emerald-300 text-emerald-900'
                  : isDark
                    ? 'bg-slate-800/50 border-slate-700/80 text-slate-300 hover:bg-slate-800'
                    : 'bg-slate-50/90 border-slate-200/90 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Ban
                  className={`w-3.5 h-3.5 shrink-0 ${
                    avoidHighways
                      ? isDark
                        ? 'text-emerald-400'
                        : 'text-emerald-600'
                      : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight">Tránh đường cao tốc</p>
                  {avoidHighways && (
                    <p
                      className={`text-[10px] leading-tight mt-0.5 ${
                        isDark ? 'text-emerald-300/80' : 'text-emerald-700'
                      }`}
                    >
                      Ưu tiên quốc lộ &amp; đường nội đô
                    </p>
                  )}
                </div>
              </div>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  avoidHighways
                    ? 'bg-emerald-600'
                    : isDark
                      ? 'bg-slate-600'
                      : 'bg-slate-300'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    avoidHighways ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          </div>
        )}

        {/* Waypoint list + dotted rail + Swap/Reverse button */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 space-y-2 min-w-0">
            <div
              className={`absolute left-[23px] top-5 bottom-5 border-l-2 border-dotted pointer-events-none ${
                isDark ? 'border-slate-600' : 'border-slate-300'
              }`}
              aria-hidden="true"
            />
            {waypoints.map((wp, idx) => {
              const isPickingThis = mapPickTarget?.waypointId === wp.id;
              return (
                <WaypointInputRow
                  key={wp.id}
                  waypoint={wp}
                  index={idx}
                  total={waypoints.length}
                  mapCenter={mapCenter}
                  mapBounds={mapBounds}
                  favorites={favorites}
                  history={history}
                  isPickingThis={isPickingThis}
                  locatingGps={locatingGps}
                  canMoveUp={idx > 0}
                  canMoveDown={idx < waypoints.length - 1}
                  isDragging={dragIndex === idx}
                  isDragOver={dragOverIndex === idx && dragIndex !== null && dragIndex !== idx}
                  onLabelChange={(val) => onUpdateWaypointLabel(wp.id, val)}
                  onSelectPlace={(place) => onSetWaypointPlace(wp.id, place)}
                  onUseCurrentLocation={() => onUseCurrentLocation(wp.id)}
                  onPickOnMap={() =>
                    onStartPickOnMap(
                      isPickingThis
                        ? null
                        : {
                            waypointId: wp.id,
                            label:
                              idx === 0
                                ? 'Điểm đi (A)'
                                : idx === waypoints.length - 1
                                  ? 'Điểm đến (B)'
                                  : `Điểm dừng ${idx}`,
                          },
                    )
                  }
                  onMoveUp={() => onReorderWaypoints(idx, idx - 1)}
                  onMoveDown={() => onReorderWaypoints(idx, idx + 1)}
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverIndex !== idx) setDragOverIndex(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const rawFrom = e.dataTransfer.getData('text/plain');
                    const fromIdx =
                      dragIndex !== null ? dragIndex : Number.parseInt(rawFrom, 10);
                    if (Number.isInteger(fromIdx) && fromIdx >= 0 && fromIdx !== idx) {
                      onReorderWaypoints(fromIdx, idx);
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onRemove={waypoints.length > 2 ? () => onRemoveWaypoint(wp.id) : undefined}
                  onNotifyError={onNotifyError}
                  isDark={isDark}
                />
              );
            })}
          </div>

          <button
            id="swap-waypoints-btn"
            type="button"
            onClick={onSwapWaypoints}
            className={`p-1.5 rounded-xl border transition-colors shrink-0 cursor-pointer ${
              isDark
                ? 'border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-blue-400'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-blue-600'
            }`}
            title="Đảo ngược toàn bộ lộ trình"
            aria-label="Đảo ngược toàn bộ lộ trình"
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
        </div>

        {/* Add stop + Save + Share */}
        <div className="mt-2 flex items-center justify-between flex-wrap gap-x-1">
          <button
            id="add-waypoint-btn"
            type="button"
            onClick={onAddWaypoint}
            disabled={waypoints.length >= 8}
            className={`inline-flex items-center gap-1 py-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isDark ? 'text-blue-400 hover:text-blue-300' : 'text-blue-600 hover:text-blue-700'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm điểm dừng
          </button>

          {activeRoute && onToggleSavedRoute && (
            <button
              type="button"
              aria-pressed={routeSaved}
              onClick={onToggleSavedRoute}
              className="inline-flex items-center gap-1 py-2.5 text-xs font-semibold text-blue-600 dark:text-blue-300 cursor-pointer"
            >
              <Bookmark size={14} fill={routeSaved ? 'currentColor' : 'none'} />
              {routeSaved ? 'Đã lưu' : 'Lưu tuyến'}
            </button>
          )}

          {activeRoute && onDownloadOffline && (
            <button
              type="button"
              disabled={downloadingOffline}
              onClick={onDownloadOffline}
              className={`inline-flex items-center gap-1 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-60 ${
                offlineSaved
                  ? 'text-emerald-600 dark:text-emerald-300'
                  : 'text-slate-600 dark:text-slate-300 hover:text-blue-600'
              }`}
              title="Tải sẵn tuyến và bản đồ dọc hành lang để dùng khi mất sóng"
            >
              {downloadingOffline ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Download size={13} />
              )}
              {downloadingOffline && offlineProgress
                ? `${offlineProgress.done}/${offlineProgress.total}`
                : offlineSaved
                  ? 'Đã tải offline'
                  : 'Tải offline'}
            </button>
          )}

          {activeRoute && (
            <button
              id="share-route-btn"
              type="button"
              onClick={onShareRoute}
              className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Share2 className="w-3.5 h-3.5 text-blue-500" />
              Chia sẻ
            </button>
          )}
        </div>
        <p className={`mt-1.5 pl-9 text-[10px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
          Kéo thả hoặc nhấn ↑↓ để đổi thứ tự điểm đi, dừng, đến
        </p>
      </div>

      {/* Results & Turn-by-turn steps */}
      <div ref={resultsRef} className="pb-3 scroll-mt-0" aria-live="polite">
        {hasResultsOrError && (
          <button
            type="button"
            onClick={() => scrollContainerRef.current?.scrollTo({ top: 0 })}
            className="md:hidden flex items-center gap-2 w-full px-3.5 min-h-11 text-xs font-semibold text-blue-600 dark:text-blue-300"
          >
            <ArrowLeft size={15} />
            <span className="truncate flex-1 text-left">
              {waypoints[0]?.label} → {waypoints[waypoints.length - 1]?.label}
            </span>
            <span>Sửa</span>
          </button>
        )}
        {loadingRoute ? (
          <div className="p-4 space-y-4">
            <div
              className={`p-3.5 rounded-xl border animate-pulse space-y-2 ${
                isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200/80'
              }`}
            >
              <div className={`h-5 rounded w-2/5 ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`} />
              <div className={`h-3.5 rounded w-3/5 ${isDark ? 'bg-slate-700/70' : 'bg-slate-200/70'}`} />
            </div>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 px-1 animate-pulse">
                <div
                  className={`w-8 h-8 rounded-full shrink-0 ${
                    isDark ? 'bg-slate-800' : 'bg-slate-200'
                  }`}
                />
                <div className="flex-1 space-y-1.5">
                  <div
                    className={`h-3.5 rounded w-4/5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}
                  />
                  <div
                    className={`h-2.5 rounded w-1/3 ${
                      isDark ? 'bg-slate-800/70' : 'bg-slate-100'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : routeError ? (
          <div className="p-5 text-center">
            <div className="w-11 h-11 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center mx-auto mb-3">
              <AlertCircle className="w-5 h-5" />
            </div>
            <p className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>
              Không thể tính toán lộ trình
            </p>
            <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {routeError}
            </p>
            <button
              type="button"
              onClick={onRetryRoute}
              className="mt-3 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : activeRoute ? (
          <div>
            {/* Start Navigation + Simulate Action Bar */}
            <div
              className={`px-3.5 py-3 border-b ${
                isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-100 bg-slate-50/70'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                    {formatDuration(activeRoute.duration)}
                  </span>
                  <span
                    className={`text-sm font-semibold tabular-nums ${
                      isDark ? 'text-slate-300' : 'text-slate-600'
                    }`}
                  >
                    ({formatDistance(activeRoute.distance)})
                  </span>
                </div>
                <span className={`text-[11px] font-semibold ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                  Đến {formatEta(activeRoute.duration)}
                </span>
              </div>

              <p className={`text-xs mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Qua {activeRoute.summary}
              </p>
              {trafficEta && (trafficEta.isRushHour || trafficEta.corridorIncidents.length > 0) ? (
                <p
                  className={`mt-1.5 text-[11px] font-semibold rounded-lg px-2.5 py-1.5 ${
                    isDark ? 'bg-amber-500/15 text-amber-200' : 'bg-amber-50 text-amber-900 border border-amber-200/80'
                  }`}
                >
                  Ước tính thực tế: {formatDuration(trafficEta.minSeconds)} –{' '}
                  {formatDuration(trafficEta.maxSeconds)}
                  {trafficEta.rushLabel ? ` (${trafficEta.rushLabel})` : ''}
                  {trafficEta.corridorIncidents.length > 0
                    ? ` · ${trafficEta.corridorIncidents.length} báo cáo sự cố dọc tuyến`
                    : ''}
                </p>
              ) : (
                <p className="mt-1 text-xs opacity-75">
                  Giờ đến dự kiến chưa tính thời gian kẹt xe (ngoài giờ cao điểm).
                </p>
              )}

              {travelMode === 'driving' && activeRoute.provider === 'OSRM' && (
                <div
                  role="status"
                  className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-950"
                >
                  Đang dùng tuyến dự phòng OSRM.
                  <button
                    type="button"
                    onClick={onRetryRoute}
                    className="ml-1 underline font-bold"
                  >
                    Thử lại Valhalla
                  </button>
                </div>
              )}

              {/* Metadata chips */}
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {travelMode === 'motorcycle' && activeRoute.avoidsHighway && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    Tránh cao tốc ô tô
                  </span>
                )}
                {travelMode === 'driving' && avoidHighways && activeRoute.avoidsHighway && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    Đã tránh đường cao tốc
                  </span>
                )}
                {travelMode === 'driving' && avoidHighways && !activeRoute.avoidsHighway && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    {activeRoute.avoidsHighway === false
                      ? 'Tuyến này có đoạn cao tốc'
                      : 'Tuyến dự phòng · Chưa xác minh việc tránh cao tốc'}
                  </span>
                )}
                {activeRoute.hasFerry && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    Có đi phà
                  </span>
                )}
                {(activeRoute.hasToll || (travelMode === 'driving' && tollBooths.length > 0)) && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300">
                    Có trạm thu phí
                  </span>
                )}
                <span className={`text-[10px] font-medium ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                  Kéo thả A/B trên bản đồ để đổi lộ trình
                </span>
              </div>

              {/* Toll Fee Breakdown Card (driving mode only) */}
              {travelMode === 'driving' && tollBooths.length > 0 && (
                <div
                  className={`mt-2.5 rounded-xl border overflow-hidden ${
                    isDark
                      ? 'bg-amber-950/35 border-amber-500/35 text-amber-100'
                      : 'bg-amber-50/90 border-amber-300/80 text-amber-950'
                  }`}
                >
                  <div
                    className={`flex items-center justify-between gap-2 px-3 py-2 border-b ${
                      isDark ? 'border-amber-500/25' : 'border-amber-200/80'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Ticket className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="text-[11px] font-bold truncate">
                        Phí dự kiến (Nhóm {vehicleTollGroup})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                          isDark
                            ? 'bg-amber-500/25 text-amber-200'
                            : 'bg-amber-200/90 text-amber-950'
                        }`}
                      >
                        {knownTollTotal > 0
                          ? `~${formatVnd(knownTollTotal)}${hasUnknownToll ? '+' : ''}`
                          : 'Có trạm thu phí'}
                      </span>
                      {!avoidHighways && (
                        <button
                          type="button"
                          onClick={onToggleAvoidHighways}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                            isDark
                              ? 'border-amber-400/50 text-amber-200 hover:bg-amber-500/20'
                              : 'border-amber-400 text-amber-900 bg-white/70 hover:bg-white'
                          }`}
                        >
                          Tránh cao tốc
                        </button>
                      )}
                    </div>
                  </div>
                  {onChangeVehicleTollGroup && (
                    <div
                      className={`flex items-center gap-1 px-2.5 py-1.5 overflow-x-auto no-scrollbar border-b ${
                        isDark ? 'border-amber-500/15' : 'border-amber-200/60'
                      }`}
                    >
                      {VEHICLE_TOLL_GROUPS.map((item) => (
                        <button
                          key={item.group}
                          type="button"
                          title={item.description}
                          aria-pressed={vehicleTollGroup === item.group}
                          onClick={() => onChangeVehicleTollGroup(item.group)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer transition-colors ${
                            vehicleTollGroup === item.group
                              ? 'bg-amber-600 text-white'
                              : isDark
                                ? 'bg-amber-900/40 text-amber-200 hover:bg-amber-900/70'
                                : 'bg-white/80 text-amber-900 hover:bg-white'
                          }`}
                        >
                          {item.shortLabel}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className={`divide-y ${isDark ? 'divide-amber-500/15' : 'divide-amber-200/60'}`}>
                    {tollBooths.map((booth) => {
                      const isEntry = booth.boothRole === 'entry';
                      const hasFee = booth.feeVnd !== null && booth.feeVnd > 0;
                      return (
                        <button
                          key={booth.id}
                          type="button"
                          onClick={() => onSelectTollBooth?.(booth)}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                            isDark ? 'hover:bg-amber-900/30' : 'hover:bg-amber-100/70'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold truncate">{booth.name}</p>
                            <p
                              className={`text-[10px] truncate ${
                                isDark ? 'text-amber-200/70' : 'text-amber-800/80'
                              }`}
                            >
                              {booth.expresswayName} · {booth.feeNote}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums shrink-0 ${
                              isEntry
                                ? isDark
                                  ? 'bg-teal-500/25 text-teal-200'
                                  : 'bg-teal-100 text-teal-800'
                                : hasFee
                                  ? isDark
                                    ? 'bg-amber-500/30 text-amber-100'
                                    : 'bg-amber-600 text-white'
                                  : isDark
                                    ? 'bg-slate-700 text-slate-200'
                                    : 'bg-amber-200/70 text-amber-900'
                            }`}
                          >
                            {isEntry
                              ? 'ETC Vào'
                              : booth.feeVnd !== null
                                ? formatVnd(booth.feeVnd)
                                : 'Chưa rõ giá'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p
                    className={`px-3 py-1.5 text-[9.5px] border-t ${
                      isDark
                        ? 'border-amber-500/20 text-amber-200/65'
                        : 'border-amber-200/70 text-amber-800/75'
                    }`}
                  >
                    Biểu giá tham khảo VEC/VIDIFI/BOT ·{' '}
                    {VEHICLE_TOLL_GROUPS.find((g) => g.group === vehicleTollGroup)?.description}.
                  </p>
                </div>
              )}

              {/* Search Along Route quick chips */}
              {onSearchCorridor && (
                <div className="mt-2.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className={`text-[10.5px] font-bold uppercase tracking-wide ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Dọc tuyến
                    </span>
                    {corridorCategory && (
                      <button
                        type="button"
                        onClick={() => onSearchCorridor(null)}
                        className="text-[10px] font-semibold text-blue-600 dark:text-blue-300 cursor-pointer"
                      >
                        Ẩn kết quả
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                    {CORRIDOR_POI_CATEGORIES.map((cat) => {
                      const active = corridorCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onSearchCorridor(active ? null : cat.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-semibold border shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : isDark
                                ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {active && loadingCorridorPois && <Loader2 className="w-3 h-3 animate-spin" />}
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                  {corridorCategory && !loadingCorridorPois && corridorPois.length > 0 && (
                    <div
                      className={`mt-1.5 max-h-40 overflow-y-auto map-scroll rounded-xl border divide-y ${
                        isDark
                          ? 'border-slate-700/80 divide-slate-800 bg-slate-900/70'
                          : 'border-slate-200 divide-slate-100 bg-white'
                      }`}
                    >
                      {corridorPois.slice(0, 8).map((poi) => (
                        <div key={poi.id} className="flex items-center justify-between gap-2 px-2.5 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold truncate">{poi.name}</p>
                            <p className={`text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              Cách đầu tuyến {formatDistance(poi.alongRouteMeters)} · lệch {poi.detourMeters} m
                            </p>
                          </div>
                          {onAddCorridorStop && (
                            <button
                              type="button"
                              onClick={() => onAddCorridorStop(poi)}
                              className="px-2 py-1 rounded-lg bg-blue-600/15 text-blue-700 dark:text-blue-300 text-[10px] font-bold shrink-0 cursor-pointer hover:bg-blue-600/25"
                            >
                              + Điểm dừng
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 mt-3">
                <button
                  id="start-navigation-btn"
                  type="button"
                  onClick={onStartNavigation}
                  className="flex-1 flex items-center justify-center gap-1.5 min-h-11 py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                >
                  <Navigation className="w-4 h-4 fill-white/20" />
                  Dẫn đường
                </button>
                <button
                  id="simulate-route-btn"
                  type="button"
                  onClick={onStartSimulation}
                  className={`flex items-center justify-center gap-1.5 min-h-11 py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                    isDark
                      ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                  title="Chạy thử hành trình để kiểm tra dẫn đường, tốc độ & cảnh báo"
                >
                  <Play className="w-3.5 h-3.5 text-blue-600 fill-blue-600" />
                  Mô phỏng
                </button>
              </div>
            </div>

            {/* Alternative routes selector */}
            {routes.length > 1 && (
              <div
                className={`px-3.5 pt-3 pb-2 border-b space-y-1.5 ${
                  isDark ? 'border-slate-800' : 'border-slate-100'
                }`}
              >
                <p
                  className={`text-[11px] font-semibold uppercase tracking-wide ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  Các tuyến đường đề xuất ({routes.length})
                </p>
                {routes.map((route, idx) => {
                  const isSelected = idx === selectedRouteIndex;
                  return (
                    <button
                      key={route.id}
                      type="button"
                      onClick={() => onSelectRoute(idx)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? isDark
                            ? 'bg-blue-500/15 border-blue-500 text-slate-50'
                            : 'bg-blue-50/90 border-blue-500 text-slate-900'
                          : isDark
                            ? 'bg-slate-800/40 border-slate-700/80 text-slate-300 hover:bg-slate-800'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-sm font-bold ${
                              isSelected ? 'text-blue-600 dark:text-blue-400' : ''
                            }`}
                          >
                            {formatDuration(route.duration)}
                          </span>
                          <span className="text-xs text-slate-400">•</span>
                          <span className="text-xs font-semibold">
                            {formatDistance(route.distance)}
                          </span>
                        </div>
                        <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {idx === 0 ? 'Đề xuất • ' : `Tuyến ${idx + 1} • `}
                          qua {route.summary}
                        </p>
                      </div>
                      {isSelected && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-600 text-white shrink-0">
                          Đang chọn
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Step touring controls */}
            {activeRoute.steps.length > 0 && (
              <div
                className={`flex items-center justify-between px-4 py-2 border-b text-xs ${
                  isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-500'
                }`}
              >
                <span className="font-semibold">
                  Chi tiết {activeRoute.steps.length} ngã rẽ
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const prev =
                        activeStepIdx <= 0 ? activeRoute.steps.length - 1 : activeStepIdx - 1;
                      onSelectStep(activeRoute.steps[prev]);
                    }}
                    className={`p-1 rounded-lg transition-colors cursor-pointer ${
                      isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
                    }`}
                    title="Ngã rẽ trước"
                    aria-label="Ngã rẽ trước"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next =
                        activeStepIdx < 0 || activeStepIdx >= activeRoute.steps.length - 1
                          ? 0
                          : activeStepIdx + 1;
                      onSelectStep(activeRoute.steps[next]);
                    }}
                    className={`p-1 rounded-lg transition-colors cursor-pointer ${
                      isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
                    }`}
                    title="Ngã rẽ tiếp theo"
                    aria-label="Ngã rẽ tiếp theo"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Turn-by-turn steps */}
            <ol className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-slate-100'}`}>
              {activeRoute.steps.map((step) => {
                const isActive = step.id === activeStepId;
                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      onClick={() => onSelectStep(step)}
                      className={`w-full flex items-start gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
                        isActive
                          ? isDark
                            ? 'bg-blue-500/20'
                            : 'bg-blue-50'
                          : isDark
                            ? 'hover:bg-slate-800/70'
                            : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${getManeuverTileClass(
                          step.iconType,
                          isActive,
                          isDark,
                        )}`}
                      >
                        <ManeuverGlyph
                          type={step.iconType}
                          exitNumber={step.roundaboutExit}
                          bearingAfter={step.bearingAfter}
                          className="w-7 h-7"
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm leading-snug ${
                            isActive
                              ? 'font-bold text-blue-600 dark:text-blue-300'
                              : isDark
                                ? 'font-medium text-slate-100'
                                : 'font-medium text-slate-800'
                          }`}
                        >
                          {step.instruction}
                          {step.sign && (
                            <span className="block font-semibold text-emerald-700 dark:text-emerald-300">
                              Theo biển {step.sign}
                            </span>
                          )}
                          {step.laneHint && (
                            <span className="block font-semibold">{step.laneHint}</span>
                          )}
                        </p>
                        {(step.distance > 0 || (step.roundaboutExit && step.roundaboutExit > 0)) && (
                          <div className="flex items-center gap-2 flex-wrap mt-1">
                            {step.roundaboutExit && step.roundaboutExit > 0 && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                  isDark
                                    ? 'bg-indigo-500/25 text-indigo-200'
                                    : 'bg-indigo-100 text-indigo-800'
                                }`}
                              >
                                Lối ra số {step.roundaboutExit}
                              </span>
                            )}
                            {step.distance > 0 && (
                              <span
                                className={`text-xs font-semibold ${
                                  isDark ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                {formatDistance(step.distance)}
                              </span>
                            )}
                            {step.duration >= 30 && (
                              <>
                                <span className="text-slate-400 text-[10px]">•</span>
                                <span className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                                  {formatDuration(step.duration)}
                                </span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : (
          <div className="px-6 py-10 text-center">
            <div
              className={`w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center ${
                isDark ? 'bg-slate-800 text-blue-400' : 'bg-blue-50 text-blue-600'
              }`}
            >
              <Navigation className="w-5 h-5" />
            </div>
            <p className={`text-sm font-semibold ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
              {waypoints.length > 2
                ? 'Chọn đủ các điểm hoặc xóa điểm trống'
                : 'Chọn điểm đi và điểm đến'}
            </p>
            <p className={`text-xs mt-1.5 leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Hỗ trợ <strong>Ô tô, Xe máy (tránh cao tốc), Xe đạp &amp; Đi bộ</strong>. Nhập địa
              điểm, tọa độ hoặc chọn điểm trên bản đồ.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
