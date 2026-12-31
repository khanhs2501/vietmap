import { useState, useEffect, useMemo, useRef, useCallback, type ReactNode } from 'react';
import {
  Search,
  X,
  CornerUpRight,
  Clock,
  Star,
  MapPin,
  Bookmark,
  Trash2,
  Loader2,
  Compass,
} from 'lucide-react';
import type { LatLng, MapBounds, Place } from '../types/map';
import { useDebounce } from '../hooks/useDebounce';
import {
  GeocodingError,
  searchPlaces,
  stripVietnameseDiacritics,
} from '../services/geocodingService';
import { formatDistance, haversineDistance } from '../utils/formatters';

interface SearchBarProps {
  query: string;
  onQueryChange: (q: string) => void;
  mapCenter: LatLng;
  mapBounds?: MapBounds | null;
  userLocation?: LatLng | null;
  history: Place[];
  favorites: Place[];
  onSelectPlace: (place: Place) => void;
  onQuickDirectionsTo?: (place: Place) => void;
  onOpenDirections: () => void;
  onOpenSaved: () => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
  onError: (message: string) => void;
  isDark?: boolean;
  compact?: boolean;
}

/**
 * Highlight the matched Vietnamese substring inside `text` even when the user
 * searches without diacritics (e.g. "ho guom" or "hoan kiem" -> "Hồ Hoàn Kiếm").
 */
function renderHighlightedText(text: string, rawQuery: string, isDark: boolean): ReactNode {
  const normQuery = stripVietnameseDiacritics(rawQuery);
  if (normQuery.length < 2) return text;

  // Build normalized string alongside original character index mapping
  let normalized = '';
  const mapToOrigStart: number[] = [];
  const mapToOrigEnd: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const clean = ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .toLowerCase();
    for (let j = 0; j < clean.length; j++) {
      normalized += clean[j];
      mapToOrigStart.push(i);
      mapToOrigEnd.push(i + 1);
    }
  }

  const matchIdx = normalized.indexOf(normQuery);
  if (matchIdx === -1) return text;

  const start = mapToOrigStart[matchIdx];
  const end = mapToOrigEnd[matchIdx + normQuery.length - 1];
  if (start === undefined || end === undefined || end <= start) return text;

  return (
    <>
      {text.slice(0, start)}
      <span className={isDark ? 'text-blue-400 font-bold' : 'text-blue-600 font-bold'}>
        {text.slice(start, end)}
      </span>
      {text.slice(end)}
    </>
  );
}

interface MergedSearchItem {
  place: Place;
  source: 'fav' | 'hist' | 'remote';
}

export default function SearchBar({
  query,
  onQueryChange,
  mapCenter,
  mapBounds = null,
  userLocation = null,
  history,
  favorites,
  onSelectPlace,
  onQuickDirectionsTo,
  onOpenDirections,
  onOpenSaved,
  onRemoveHistory,
  onClearHistory,
  onError,
  isDark = false,
  compact = false,
}: SearchBarProps) {
  const [focused, setFocused] = useState(false);
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debouncedQuery = useDebounce(query, 400);
  const biasPoint = userLocation ?? mapCenter;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = debouncedQuery.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setHasSearched(false);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setHasSearched(false);

    searchPlaces(trimmed, biasPoint, controller.signal, mapBounds ?? undefined)
      .then((places) => {
        if (controller.signal.aborted) return;
        setResults(places);
        setHasSearched(true);
        setActiveIndex(-1);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setResults([]);
        setHasSearched(true);
        setLoading(false);
        if (err instanceof GeocodingError && err.code !== 'ABORTED') {
          onError(err.message);
        }
      });

    return () => controller.abort();
  }, [debouncedQuery, biasPoint.lat.toFixed(2), biasPoint.lng.toFixed(2), mapBounds, onError]);

  const handleChoosePlace = useCallback(
    (place: Place) => {
      onQueryChange(place.name);
      setFocused(false);
      setActiveIndex(-1);
      inputRef.current?.blur();
      onSelectPlace(place);
    },
    [onQueryChange, onSelectPlace],
  );

  const trimmedQuery = query.trim();
  const isShowingEmptyPanel = trimmedQuery.length < 2;

  // Instant 0ms local matches from favorites & history (diacritic-insensitive)
  const localSavedMatches = useMemo<MergedSearchItem[]>(() => {
    if (isShowingEmptyPanel) return [];
    const normQ = stripVietnameseDiacritics(trimmedQuery);
    if (normQ.length < 2) return [];
    const items: MergedSearchItem[] = [];
    const seen = new Set<string>();

    for (const p of favorites) {
      const hay = stripVietnameseDiacritics(`${p.name} ${p.address}`);
      if (hay.includes(normQ) && !seen.has(p.id)) {
        seen.add(p.id);
        items.push({ place: p, source: 'fav' });
      }
    }
    for (const p of history) {
      const hay = stripVietnameseDiacritics(`${p.name} ${p.address}`);
      if (hay.includes(normQ) && !seen.has(p.id)) {
        seen.add(p.id);
        items.push({ place: p, source: 'hist' });
      }
    }
    return items.slice(0, 4);
  }, [favorites, history, trimmedQuery, isShowingEmptyPanel]);

  const mergedResults = useMemo<MergedSearchItem[]>(() => {
    const usedIds = new Set(localSavedMatches.map((m) => m.place.id));
    const remote: MergedSearchItem[] = [];
    for (const p of results) {
      if (usedIds.has(p.id)) continue;
      const dupNear = localSavedMatches.some(
        (m) =>
          Math.abs(m.place.lat - p.lat) < 0.0002 &&
          Math.abs(m.place.lng - p.lng) < 0.0002,
      );
      if (dupNear) continue;
      remote.push({ place: p, source: 'remote' });
    }
    return [...localSavedMatches, ...remote];
  }, [localSavedMatches, results]);

  const showDropdown = focused;
  const navItems: Place[] = isShowingEmptyPanel
    ? [...favorites.slice(0, 3), ...history.slice(0, 5)]
    : mergedResults.map((m) => m.place);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown) return;
    if (e.key === 'Escape') {
      setFocused(false);
      inputRef.current?.blur();
      return;
    }
    if (navItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % navItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? navItems.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = activeIndex >= 0 ? navItems[activeIndex] : navItems[0];
      if (target) handleChoosePlace(target);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full shrink-0">
      <div
        className={`search-dock flex items-center gap-1.5 rounded-2xl border shadow-lg backdrop-blur-md transition-all ${
          compact ? 'px-1.5 py-1.5' : 'flex-wrap p-3'
        } ${
          focused
            ? isDark
              ? 'bg-slate-900 border-blue-500/70 ring-2 ring-blue-500/20'
              : 'bg-white border-blue-500/60 ring-2 ring-blue-500/15'
            : isDark
              ? 'bg-slate-900/94 border-slate-700/80 hover:border-slate-600'
              : 'bg-white/97 border-slate-200/90 hover:border-slate-300'
        }`}
      >
        {!compact && (
          <div className="flex flex-1 items-center gap-2">
            <span className="brand-mark">
              <Compass size={21} strokeWidth={2.2} />
            </span>
            <span className="text-lg font-bold tracking-tight">Bản Đồ Việt</span>
          </div>
        )}

        <button
          id="open-saved-btn"
          type="button"
          onClick={() => {
            setFocused(false);
            onOpenSaved();
          }}
          className={`flex gap-1.5 items-center p-2 rounded-xl transition-colors shrink-0 cursor-pointer ${
            isDark
              ? 'text-slate-300 hover:bg-slate-800 hover:text-blue-400'
              : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'
          }`}
          title="Địa điểm đã lưu & lịch sử"
          aria-label="Mở địa điểm đã lưu và lịch sử"
        >
          <Bookmark className="w-4.5 h-4.5" />
          {!compact && <span className="text-xs font-semibold">Đã lưu</span>}
        </button>

        <div
          className={`flex items-center min-w-0 ${
            compact
              ? 'flex-1'
              : 'order-last w-full mt-1.5 rounded-xl px-3 py-3 border border-slate-400/20 bg-slate-400/10'
          }`}
        >
          <Search className="w-4 h-4 shrink-0 mr-2 text-slate-400" />
          <input
            ref={inputRef}
            id="map-search-input"
            type="text"
            value={query}
            onFocus={() => setFocused(true)}
            onChange={(e) => {
              setActiveIndex(-1);
              setHasSearched(false);
              onQueryChange(e.target.value);
              setFocused(true);
            }}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing) handleKeyDown(e);
            }}
            enterKeyHint="search"
            placeholder={compact ? 'Địa điểm, tọa độ' : 'Tìm địa điểm, địa chỉ hoặc tọa độ'}
            aria-controls={showDropdown ? 'map-suggestions' : undefined}
            aria-autocomplete="list"
            aria-expanded={showDropdown}
            role="combobox"
            className={`w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-slate-500 ${
              isDark ? 'text-slate-100' : 'text-slate-800'
            }`}
            autoComplete="off"
            aria-label="Tìm kiếm địa điểm hoặc tọa độ"
          />
          {loading && <Loader2 className="w-4 h-4 text-blue-500 animate-spin shrink-0 mx-1" />}
          {query && !loading && (
            <button
              type="button"
              onClick={() => {
                onQueryChange('');
                setResults([]);
                setHasSearched(false);
                inputRef.current?.focus();
              }}
              className={`p-1.5 rounded-full transition-colors shrink-0 cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
              }`}
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          {!compact && !query && !focused && (
            <kbd className="ml-2 border border-slate-400/30 rounded-md px-1.5 text-xs opacity-70">
              /
            </kbd>
          )}
        </div>

        <button
          id="open-directions-btn"
          type="button"
          onClick={() => {
            setFocused(false);
            onOpenDirections();
          }}
          className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition-colors shrink-0 cursor-pointer"
          title="Chỉ đường"
          aria-label="Mở bảng chỉ đường"
        >
          <CornerUpRight className="w-4 h-4" />
          <span className="text-xs font-semibold hidden sm:inline">Chỉ đường</span>
        </button>
      </div>

      {showDropdown && (
        <div
          className={`absolute top-full left-0 -right-14 md:right-0 mt-2 rounded-2xl border shadow-2xl overflow-hidden z-[1200] max-h-[60vh] overflow-y-auto map-scroll animate-slide-down ${
            isDark
              ? 'bg-slate-900/98 border-slate-700/80 text-slate-100'
              : 'bg-white border-slate-200/90 text-slate-800'
          }`}
          id="map-suggestions"
          role="listbox"
          aria-label="Gợi ý địa điểm"
        >
          {isShowingEmptyPanel ? (
            <div>
              <p className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-400/20">
                Nhập vĩ độ, kinh độ ·{' '}
                <span className="font-semibold tabular-nums">12.40104, 108.35587</span>
              </p>
              {favorites.length > 0 && (
                <div className="py-1.5">
                  <div
                    className={`px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide flex items-center justify-between ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    <span>Địa điểm đã lưu</span>
                    <button
                      type="button"
                      onClick={() => {
                        setFocused(false);
                        onOpenSaved();
                      }}
                      className="text-blue-600 hover:underline normal-case font-medium cursor-pointer"
                    >
                      Xem tất cả
                    </button>
                  </div>
                  {favorites.slice(0, 3).map((item, idx) => (
                    <button
                      key={`fav_${item.id}`}
                      type="button"
                      onClick={() => handleChoosePlace(item)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        activeIndex === idx
                          ? isDark
                            ? 'bg-slate-800'
                            : 'bg-blue-50'
                          : isDark
                            ? 'hover:bg-slate-800/80'
                            : 'hover:bg-slate-50'
                      }`}
                    >
                      <span className="w-8 h-8 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                        <Star className="w-4 h-4 fill-amber-500" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold truncate">{item.name}</p>
                        <p
                          className={`text-xs truncate ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          {item.address}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {history.length > 0 && (
                <div
                  className={`py-1.5 ${
                    favorites.length > 0
                      ? isDark
                        ? 'border-t border-slate-800'
                        : 'border-t border-slate-100'
                      : ''
                  }`}
                >
                  <div
                    className={`px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide flex items-center justify-between ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    <span>Tìm kiếm gần đây</span>
                    <button
                      type="button"
                      onClick={onClearHistory}
                      className="text-rose-500 hover:underline normal-case font-medium cursor-pointer"
                    >
                      Xóa hết
                    </button>
                  </div>
                  {history.slice(0, 5).map((item, hIdx) => {
                    const navIdx = Math.min(3, favorites.length) + hIdx;
                    return (
                      <div
                        key={`hist_${item.id}`}
                        className={`flex items-center gap-2 px-3.5 py-2 transition-colors ${
                          activeIndex === navIdx
                            ? isDark
                              ? 'bg-slate-800'
                              : 'bg-blue-50'
                            : isDark
                              ? 'hover:bg-slate-800/80'
                              : 'hover:bg-slate-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleChoosePlace(item)}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <span
                            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                              isDark ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            <Clock className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">{item.name}</p>
                            <p
                              className={`text-xs truncate ${
                                isDark ? 'text-slate-400' : 'text-slate-500'
                              }`}
                            >
                              {item.address}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveHistory(item.id);
                          }}
                          className={`p-1.5 rounded-lg transition-colors shrink-0 cursor-pointer ${
                            isDark
                              ? 'text-slate-500 hover:text-rose-400 hover:bg-slate-700'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-slate-200/70'
                          }`}
                          aria-label={`Xóa ${item.name} khỏi lịch sử`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {favorites.length === 0 && history.length === 0 && (
                <div className="px-4 py-6 text-center">
                  <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    Tìm theo tên, địa chỉ hoặc dán liên kết bản đồ
                  </p>
                  <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                    Nhấn giữ trên bản đồ để ghim một vị trí.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div>
              {mergedResults.length > 0 && (
                <div className="py-1.5">
                  {mergedResults.map(({ place: item, source }, idx) => {
                    const dist = haversineDistance(biasPoint, { lat: item.lat, lng: item.lng });
                    return (
                      <div
                        key={`${source}_${item.id}`}
                        className={`flex items-center gap-2 px-3 py-2 transition-colors ${
                          activeIndex === idx
                            ? isDark
                              ? 'bg-slate-800'
                              : 'bg-blue-50'
                            : isDark
                              ? 'hover:bg-slate-800/80'
                              : 'hover:bg-slate-50'
                        }`}
                        role="option"
                        aria-selected={activeIndex === idx}
                      >
                        <button
                          type="button"
                          onClick={() => handleChoosePlace(item)}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <span
                            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                              source === 'fav'
                                ? 'bg-amber-500/15 text-amber-500'
                                : source === 'hist'
                                  ? isDark
                                    ? 'bg-slate-800 text-slate-400'
                                    : 'bg-slate-100 text-slate-500'
                                  : isDark
                                    ? 'bg-blue-500/15 text-blue-400'
                                    : 'bg-blue-50 text-blue-600'
                            }`}
                          >
                            {source === 'fav' ? (
                              <Star className="w-4 h-4 fill-amber-500" />
                            ) : source === 'hist' ? (
                              <Clock className="w-4 h-4" />
                            ) : (
                              <MapPin className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-semibold truncate">
                                {renderHighlightedText(item.name, trimmedQuery, isDark)}
                              </p>
                              <span
                                className={`text-[11px] shrink-0 font-medium ${
                                  isDark ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                {formatDistance(dist)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                              {item.category && (
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-px rounded shrink-0 ${
                                    isDark
                                      ? 'bg-blue-500/20 text-blue-300'
                                      : 'bg-blue-50 text-blue-700'
                                  }`}
                                >
                                  {item.category}
                                </span>
                              )}
                              <p
                                className={`text-xs truncate ${
                                  isDark ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                {item.address}
                              </p>
                            </div>
                          </div>
                        </button>

                        {onQuickDirectionsTo && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFocused(false);
                              setActiveIndex(-1);
                              inputRef.current?.blur();
                              onQuickDirectionsTo(item);
                            }}
                            className={`p-2 rounded-xl transition-colors shrink-0 cursor-pointer ${
                              isDark
                                ? 'text-blue-400 hover:bg-blue-500/20'
                                : 'text-blue-600 hover:bg-blue-50'
                            }`}
                            title="Chỉ đường đến đây"
                            aria-label={`Chỉ đường đến ${item.name}`}
                          >
                            <CornerUpRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {loading && (
                <div className="p-3 space-y-2.5">
                  {[1, 2].map((k) => (
                    <div key={k} className="flex items-center gap-3 animate-pulse">
                      <div
                        className={`w-8 h-8 rounded-full shrink-0 ${
                          isDark ? 'bg-slate-800' : 'bg-slate-200'
                        }`}
                      />
                      <div className="flex-1 space-y-1.5">
                        <div
                          className={`h-3.5 rounded w-3/5 ${
                            isDark ? 'bg-slate-800' : 'bg-slate-200'
                          }`}
                        />
                        <div
                          className={`h-2.5 rounded w-4/5 ${
                            isDark ? 'bg-slate-800/70' : 'bg-slate-100'
                          }`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {!loading && hasSearched && mergedResults.length === 0 && (
                <div className="px-4 py-6 text-center">
                  <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    Không tìm thấy địa điểm phù hợp cho &ldquo;{trimmedQuery}&rdquo;
                  </p>
                  <p className={`text-xs mt-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                    Hãy thử từ khóa ngắn hơn, gõ không dấu, hoặc dán tọa độ / link Google Maps.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
