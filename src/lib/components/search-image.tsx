"use client";

import { defineComponent } from "@openuidev/react-lang";
import { ImageIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod/v4";
import { useMedia, type MediaSource } from "../media";
import { cx, radius, radiusSchema, webUrl } from "./style";

// The published library's photo class: a Row sets a photo with it beside text (a media row).
const PHOTO_MARKER = "openui-intelligent-photo";

// Image search
const searches = new WeakMap<MediaSource, Map<string, Promise<string[]>>>();

/** Photo URLs for a query. Searches that failed or found nothing are retried next time. */
function searchImages(media: MediaSource, query: string): Promise<string[]> {
  const cache = searches.get(media) ?? new Map<string, Promise<string[]>>();
  searches.set(media, cache);
  let request = cache.get(query);
  if (!request) {
    request = media.photos(query).catch((): string[] => []).then((found) => {
      const urls = [...new Set(found.filter((url) => webUrl(url)))];
      if (!urls.length) cache.delete(query);
      return urls;
    });
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
    cache.set(query, request);
  }
  return request;
}

/** Search results for `query`, or undefined while waiting. The query settles first: it may still be streaming. */
function useImageSearch(query: string | null): string[] | undefined {
  const media = useMedia();
  const [result, setResult] = useState<{ query: string; images: string[] } | null>(null);
  useEffect(() => {
    if (!query || !media) return;
    let active = true;
    const timer = setTimeout(() => {
      searchImages(media, query).then((images) => {
        if (active) setResult({ query, images });
      });
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [media, query]);
  if (!media) return [];
  return query && result?.query === query ? result.images : undefined;
}

type PhotoProps = { query: string; aspectRatio?: number | null; radius?: unknown; fit?: string | null };

/** The best search result for query, moving on to the next when one fails to load. */
function Photo(props: PhotoProps) {
  const alt = typeof props.query === "string" ? props.query.trim() : "";
  const [failed, setFailed] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const needSearch = alt.length > 2;
  const found = useImageSearch(needSearch ? alt : null);
  const current = found?.find((url) => !failed.includes(url));
  const settled = !current && (!needSearch || found !== undefined);
  const ratio = typeof props.aspectRatio === "number" && props.aspectRatio > 0.2 && props.aspectRatio < 5 ? props.aspectRatio : 1.5;
  return (
    <div
      className={cx("iui-image", PHOTO_MARKER, props.fit === "contain" && "is-contain", loaded === current && "is-loaded")}
      style={{ aspectRatio: ratio, borderRadius: radius(props.radius ?? "lg") }}
      role={current ? undefined : "img"}
      aria-label={current ? undefined : alt}
    >
      {current ? (
        <img
          key={current}
          src={current}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(current)}
          onError={() => setFailed((list) => [...list, current])}
        />
      ) : settled ? (
        <ImageIcon aria-hidden className="iui-image-empty" strokeWidth={1.5} />
      ) : null}
    </div>
  );
}

const fit = z.enum(["cover", "contain"]).optional();

export const SearchImage = defineComponent({
  name: "SearchImage",
  props: z.object({ query: z.string(), aspectRatio: z.number().optional(), radius: radiusSchema.optional(), fit }),
  description:
    'A real photo the app finds for query; it needs no URL and no tool. Name the exact thing in 2 to 4 words: "Belém Tower Lisbon", "iPhone 17", "pastel de nata". Use one for every place, dish, product or thing with a look.',
  component: ({ props }) => <Photo {...props} />,
});
