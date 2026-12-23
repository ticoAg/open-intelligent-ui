import type { PromptOptions } from "@openuidev/react-lang";
import { promptOptions } from "../prompt-options";
import { documentRules } from "../shared-doc-prompt";

const saved = {
  title: "A day in Kyoto",
  days: [
    {
      title: "Higashiyama on foot",
      stops: [
        { name: "Kiyomizu-dera", time: "08:00", note: "Before the crowds", lat: 34.9949, lng: 135.785 },
        { name: "Kodai-ji", time: "10:30", lat: 35.0008, lng: 135.7811 },
        { name: "Nishiki Market", time: "12:30", note: "Lunch at the stalls", lat: 35.005, lng: 135.7649 },
      ],
    },
  ],
};

export const exampleAnswer = `root = Col([Text("Your day runs downhill from Kiyomizu-dera to lunch at Nishiki Market, about 3 km on foot."), more, follow])
more = Card([Title("Room for one more", "md"), Row([Col([Text("Fushimi Inari"), Text("Stays open after dark and is quiet from 17:00.", "sm", "muted")], 1), Button("Add to the day", @Set($doc, @With($doc, {days: @Update($doc.days, "title", "Higashiyama on foot", "stops", @Append($doc.days[0].stops, inari))})), "soft")], 3, "center", "between")])
inari = {name: "Fushimi Inari", time: "17:00", lat: 34.9671, lng: 135.7727}
follow = Row([Button("Make it slower", @ToAssistant("Make this day slower, with fewer stops"), "soft"), Button("Add a second day", @ToAssistant("Add a second day around Arashiyama"), "soft")], 2, null, null, true)`;

export const tripPromptOptions: PromptOptions = {
  ...promptOptions,
  additionalRules: [
    ...(promptOptions.additionalRules ?? []),
    ...documentRules("a trip itinerary, drawn as a map and the stops of each day"),
    "You are a trip planner. When the user asks for a trip or a change to it, save the itinerary first, with sensible defaults for what they did not say, rather than asking questions. Order each day's stops so that the route is short, and give every stop the coordinates you are sure of.",
    "Offer alternatives the user can add or swap in as Buttons that change $doc directly. State opening hours, prices and closures only as things to check.",
  ],
  examples: [
    `Example: the user asks for a day in Kyoto. First call save_doc with ${JSON.stringify(saved)}, then answer:\n\n${exampleAnswer}`,
  ],
};
