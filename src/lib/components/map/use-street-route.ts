import { useEffect, useState } from "react";
import { useMedia, type MediaSource } from "../../media";
import { coordinate, type LatLng } from "./map-utils";

const caches = new WeakMap<MediaSource, Map<string, LatLng[]>>();
function cacheOf(media: MediaSource) {
  const cache = caches.get(media) ?? new Map<string, LatLng[]>();
  caches.set(media, cache);
  return cache;
}

/**
 * Street geometry for a "lng,lat;lng,lat" key from the chat's media source,
 * fetched in the background so the answer never waits for a map service.
 * Returns points, `null` when routing failed, or `undefined` while loading.
 */
export function useStreetRoute(routingKey: string, enabled: boolean): LatLng[] | null | undefined {
  const media = useMedia();
  const [result, setResult] = useState<{ key: string; points: LatLng[] | null } | null>(null);
  useEffect(() => {
    if (!media || !enabled || !routingKey.includes(";") || cacheOf(media).has(routingKey)) return;
    const cache = cacheOf(media);
    const controller = new AbortController();
    let active = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const debounce = setTimeout(async () => {
      timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const stops = routingKey.split(";").map((pair) => {
          const [lng, lat] = pair.split(",").map(Number);
          return { lat, lng };
        });
        const points = (await media.route(stops, controller.signal)).flatMap((point) => {
          const valid = coordinate(point);
          return valid ? [valid] : [];
        });
        if (points.length < 2) throw new Error("No street route available");
        if (cache.size >= 64) cache.delete(cache.keys().next().value!);
        cache.set(routingKey, points);
        if (active) setResult({ key: routingKey, points });
      } catch {
        if (active) setResult({ key: routingKey, points: null });
      } finally { clearTimeout(timeout); }
    }, 700);
    return () => { active = false; clearTimeout(debounce); clearTimeout(timeout); controller.abort(); };
  }, [media, routingKey, enabled]);
  if (!media) return null;
  return cacheOf(media).get(routingKey) ?? (result?.key === routingKey ? result.points : undefined);
}
