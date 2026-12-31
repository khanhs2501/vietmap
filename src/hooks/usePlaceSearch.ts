import { useEffect, useMemo, useState } from 'react';
import type { LatLng, MapBounds, Place } from '../types/map';
import {
  coordinatePlace, detectNearbyIntent, GeocodingError, searchPlaces, searchPopularVietnamPlaces,
} from '../services/geocodingService';

interface SearchState {
  query: string;
  places: Place[];
  error?: string;
}

export function usePlaceSearch(input: string, center: LatLng, bounds?: MapBounds | null) {
  const query = input.trim();
  const location = useMemo(() => coordinatePlace(query), [query]);
  const nearby = useMemo(() => detectNearbyIntent(query), [query]);
  const [submitted, setSubmitted] = useState<{ query: string } | null>(null);
  const [state, setState] = useState<SearchState | null>(null);
  const explicit = submitted?.query === query;

  useEffect(() => {
    if (submitted && !explicit) setSubmitted(null);
    setState(null);
    if (query.length < 2 || location || (nearby && !explicit)) return;
    if (!navigator.onLine) {
      setState({
        query, places: searchPopularVietnamPlaces(query),
        error: 'Đang ngoại tuyến. Hãy nhập tọa độ hoặc chọn địa điểm đã lưu.',
      });
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const places = await searchPlaces(query, center, signal, bounds ?? undefined, explicit ? 'submit' : 'suggest');
        if (!signal.aborted) setState({ query, places });
      } catch (error) {
        if (signal.aborted) return;
        setState({
          query, places: [],
          error: error instanceof GeocodingError ? error.message : 'Chưa thể tìm kiếm. Hãy thử lại.',
        });
      }
    }, explicit ? 0 : 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, location, nearby, submitted, explicit, center.lat.toFixed(2), center.lng.toFixed(2), bounds]);

  const current = state?.query === query ? state : null;
  const needsSubmit = Boolean(nearby && !explicit);
  return {
    results: location ? [location] : current?.places ?? [],
    loading: query.length >= 2 && !location && !current && !needsSubmit,
    hasSearched: Boolean(current || location || needsSubmit),
    error: needsSubmit ? 'Nhấn Enter để tìm quanh đây.' : current?.error,
    submit: () => setSubmitted({ query }),
  };
}
