import { Chat } from "@ticoag/open-intelligent-ui";
import "@ticoag/open-intelligent-ui/styles.css";
import { createRoot } from "react-dom/client";
import { app } from "./app";

createRoot(document.getElementById("root")!).render(<Chat app={app} />);
