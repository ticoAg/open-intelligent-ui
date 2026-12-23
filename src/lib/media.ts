import { createContext, useContext } from "react";

export type Place = { lat: number; lng: number };

/** What answers look up by themselves. A rejected promise is tried again later. */
export interface MediaSource {
  /** Photo URLs for a description, best first. */
  photos(query: string): Promise<string[]>;
  /** Street geometry through the stops, in order. */
  route(stops: Place[], signal: AbortSignal): Promise<Place[]>;
}

const MediaContext = createContext<MediaSource | null>(null);
export const MediaProvider = MediaContext.Provider;
export const useMedia = () => useContext(MediaContext);
