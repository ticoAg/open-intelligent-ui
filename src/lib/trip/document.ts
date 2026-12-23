import { z } from "zod/v4";

const stop = z.object({
  name: z.string().min(1),
  time: z.string().optional().describe('Start, e.g. "09:30"'),
  note: z.string().optional().describe("One short line: why, or what to know"),
  lat: z.number().min(-90).max(90).optional().describe("With lng, puts the stop on the map; leave both out if unsure"),
  lng: z.number().min(-180).max(180).optional(),
});

/** The itinerary beside the chat. */
export const tripDocument = {
  schema: z.object({
    title: z.string().describe('E.g. "Four days in Kyoto"'),
    days: z
      .array(z.object({ title: z.string().describe('Its area or theme, without the day number, e.g. "Gion and Higashiyama"'), stops: z.array(stop).max(20) }))
      .max(30)
      .describe("In order; stops in the order they are visited"),
  }),
  initial: { title: "", days: [] },
};

export type TripDocument = z.output<typeof tripDocument.schema>;
export type TripStop = TripDocument["days"][number]["stops"][number];

/**
 * Moves a stop one place up (-1) or down (1), into the next day at the end of one.
 * Within a day the two stops trade times, so that the day stays in order; a new day has no time for it yet.
 */
export function moveStop(trip: TripDocument, day: number, index: number, by: -1 | 1): TripDocument {
  const days = trip.days.map((d) => ({ ...d, stops: [...d.stops] }));
  const { stops } = days[day];
  const other = stops[index + by];
  const moved = { ...stops[index], time: other?.time };
  if (other) {
    stops[index] = { ...other, time: stops[index].time };
    stops[index + by] = moved;
    return { ...trip, days };
  }
  stops.splice(index, 1);
  if (by < 0 && days[day - 1]) days[day - 1].stops.push(moved);
  else if (by > 0 && days[day + 1]) days[day + 1].stops.unshift(moved);
  else return trip;
  return { ...trip, days };
}

export function removeStop(trip: TripDocument, day: number, index: number): TripDocument {
  return { ...trip, days: trip.days.map((d, i) => (i === day ? { ...d, stops: d.stops.filter((_, j) => j !== index) } : d)) };
}
