"use client";

import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useState } from "react";
import type { DocViewProps } from "../chat-doc";
import { StreetMap, type Place } from "../components/map/map";
import { moveStop, removeStop, type TripDocument } from "./document";
import "./trip.css";

const keyOf = (day: number, index: number) => `${day}.${index}`;

export function TripPane({ data, change, readOnly }: DocViewProps<TripDocument>) {
  const [only, setOnly] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const shown = only !== null && only < data.days.length ? only : null;

  const stops = data.days.flatMap((day, d) => day.stops.map((stop, i) => ({ ...stop, day: d, order: i, key: keyOf(d, i) })));
  const places = stops.flatMap(({ day, order, key, name, lat, lng }): Place[] =>
    lat === undefined || lng === undefined || (shown !== null && day !== shown) ? [] : [{ key, label: name, lat, lng, icon: null, order }],
  );
  const last = data.days.length - 1;

  return (
    <div className="trip">
      <h2>{data.title}</h2>
      {places.length > 0 && <StreetMap places={places} route={shown !== null} selected={selected} onSelect={setSelected} height={300} />}
      {data.days.map((day, d) => (
        <section key={d} data-dim={(shown !== null && shown !== d) || undefined}>
          <button type="button" className="trip-day" aria-pressed={shown === d} onClick={() => setOnly(shown === d ? null : d)}>
            <span>Day {d + 1}</span>
            {day.title}
          </button>
          <ol>
            {day.stops.map((stop, i) => (
              <li key={keyOf(d, i)} data-selected={selected === stop.name || undefined}>
                <button type="button" className="trip-stop" onClick={() => setSelected(stop.name)}>
                  <time>{stop.time}</time>
                  <span>
                    {stop.name}
                    {stop.note && <small>{stop.note}</small>}
                  </span>
                </button>
                {!readOnly && (
                  <span className="trip-tools">
                    <button type="button" aria-label={`Move ${stop.name} up`} disabled={d === 0 && i === 0} onClick={() => change(moveStop(data, d, i, -1))}><ArrowUp size={15} /></button>
                    <button type="button" aria-label={`Move ${stop.name} down`} disabled={d === last && i === day.stops.length - 1} onClick={() => change(moveStop(data, d, i, 1))}><ArrowDown size={15} /></button>
                    <button type="button" aria-label={`Remove ${stop.name}`} onClick={() => change(removeStop(data, d, i))}><X size={15} /></button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
