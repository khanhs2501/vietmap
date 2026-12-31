export const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const endpointCooldowns = new Map<string, number>();

function canUseSameOriginProxy(): boolean {
  return typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol);
}

export async function queryOverpass<T = Record<string, unknown>>(
  query: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<T[] | null> {
  const candidates = canUseSameOriginProxy()
    ? ['/api/overpass', ...OVERPASS_ENDPOINTS]
    : OVERPASS_ENDPOINTS;

  for (const endpoint of candidates) {
    if (externalSignal?.aborted) return null;
    if ((endpointCooldowns.get(endpoint) ?? 0) > Date.now()) continue;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: new URLSearchParams({ data: query }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (endpoint === '/api/overpass' && (res.status === 404 || res.status >= 500)) {
          endpointCooldowns.set(endpoint, Date.now() + 20_000);
          continue;
        }
        if (res.status === 429 || res.status >= 500) {
          const retryAfterSec = Number(res.headers.get('Retry-After'));
          endpointCooldowns.set(endpoint, Date.now() + Math.max(30, retryAfterSec || 0) * 1000);
        }
        continue;
      }

      const data = (await res.json()) as { remark?: unknown; elements?: T[] };
      if (!data.remark && Array.isArray(data.elements)) {
        return data.elements;
      }
    } catch {
      if (externalSignal?.aborted) return null;
      endpointCooldowns.set(endpoint, Date.now() + (endpoint === '/api/overpass' ? 20_000 : 30_000));
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  return null;
}
