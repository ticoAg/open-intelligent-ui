import { describe, expect, it } from "vitest";
import { draw } from "./mermaid-drawing";

const flow = ["flowchart TD", "  A[Cart] --> B{Signed in?}", "  subgraph W [Warehouse]", "    subgraph P [Packing]", "      E[Pack] --> F[Ship]", "    end", "  end", "  B --> E"];
const sequence = ["sequenceDiagram", "  S->>B: Charge", "  alt approved", "    loop daily", "      B-->>S: Receipt", "    end", "  else refused", "    B-->>S: Reason", "  end"];
const state = ["stateDiagram-v2", "  [*] --> Idle", "  state Active {", "    [*] --> Run", "    Run --> Wait", "  }", "  Idle --> Active"];
const er = ["erDiagram", "  USER ||--o{ ORDER : places", "  ORDER {", "    int id", "  }"];

describe("draw", () => {
  it.each([["flowchart", flow], ["sequence", sequence], ["state", state], ["er", er]] as const)("%s: draws after every line, blocks still open", async (_, lines) => {
    for (let n = 1; n <= lines.length; n++) expect(await draw(lines.slice(0, n).join("\n") + "\n", "neutral"), `${n} lines`).toMatchObject({ svg: expect.stringMatching(/^<svg/) });
  });

  it("grows with the text and says when it cannot be read", async () => {
    expect((await draw("flowchart TD\n  A[Cart] --> B{Signed in?}\n", "neutral"))!.svg).toContain("Signed in?");
    expect(await draw("flowchart TD\n  A[Cart", "neutral")).toBeNull();
    expect(await draw("", "neutral")).toBeNull();
  });

  it("keeps scripts and other sites out of the drawing", async () => {
    const page = (await draw('%%{init: {"securityLevel": "loose", "themeCSS": "*{background:url(https://evil.test/x)}"}}%%\nflowchart TD\n  A["<img src=x onerror=alert(1)><script>alert(1)</script>"] --> B\n  click B "javascript:alert(1)"', "neutral"))!.svg;
    expect(page).toMatch(/^<svg/);
    expect(page).not.toMatch(/<img|<script|javascript:|url\(https?:/);
  });
});
