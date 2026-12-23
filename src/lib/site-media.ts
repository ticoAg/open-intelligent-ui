import { apiUrl } from "./base-path";
import type { MediaSource } from "./media";

async function getJson(path: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const response = await fetch(apiUrl(path), { signal });
  if (!response.ok) throw new Error(`${path.split("?")[0]} ${response.status}`);
  return response.json();
}

const list = (value: unknown) => (Array.isArray(value) ? value : []);

/** This site's own routes. */
export const siteMedia: MediaSource = {
  // The article with that exact title first (right for a named place, dish or
  // product), then a Wikipedia and Commons search.
  async photos(query) {
    const q = encodeURIComponent(query);
    const [wiki, found] = await Promise.all([
      getJson(`/api/wiki?title=${q}`).catch((): Record<string, unknown> => ({})),
      getJson(`/api/image-search?q=${q}`).catch((): Record<string, unknown> => ({})),
    ]);
    return [...list(wiki.photos), ...list(found.images)];
  },
  async route(stops, signal) {
    const coords = stops.map(({ lat, lng }) => `${lng},${lat}`).join(";");
    const { points } = await getJson(`/api/street-route?coords=${encodeURIComponent(coords)}`, signal);
    return list(points).map((point) => ({ lat: point?.[0], lng: point?.[1] }));
  },
};
