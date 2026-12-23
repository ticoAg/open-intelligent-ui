import { Footprints, Map, Mountain, TrainFront } from "lucide-react";
import { apiUrl } from "@/lib/base-path";
import { defineApp } from "@/lib/chat-app";
import { httpBackend } from "@/lib/chat-backend";
import { openAIResponses } from "@/lib/chat-format";
import { siteMedia } from "@/lib/site-media";
import { tripDocument } from "@/lib/trip/document";
import { tripLibrary } from "@/lib/trip/library";
import { TripPane } from "@/lib/trip/trip-pane";
import { site } from "./site";

export const trip = defineApp({
  ...site,
  id: "trip",
  name: "Trip Planner",
  welcome: "Where to?",
  library: tripLibrary,
  document: { ...tripDocument, name: "Itinerary", icon: <Map size="1em" />, view: TripPane },
  backend: httpBackend({ url: apiUrl("/api/trip"), format: openAIResponses, media: siteMedia }),
  starters: [
    { displayText: "Two days in Lisbon", prompt: "Plan two days in Lisbon, mostly on foot", icon: <Footprints size={16} /> },
    { displayText: "Kyoto in November", prompt: "Plan a slow three-day trip to Kyoto in November", icon: <Map size={16} /> },
    { displayText: "Swiss Alps by train", prompt: "Plan four days in the Swiss Alps by train", icon: <TrainFront size={16} /> },
    { displayText: "A weekend of hiking", prompt: "Plan a weekend of easy hikes near Munich", icon: <Mountain size={16} /> },
  ],
});
