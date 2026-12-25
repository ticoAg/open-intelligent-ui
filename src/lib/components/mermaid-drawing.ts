import mermaid, { type MermaidConfig } from "mermaid";

mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true });

// What a diagram that is still being written may lack: the ends of its open blocks.
const ENDINGS = ["", "\nend", "\nend\nend", "\nend\nend\nend", "\n}", "\n}\n}", "\n}\n}\n}"];

/** The diagram as SVG, or null when Mermaid cannot read it. Open blocks, such as a subgraph without its end, are closed. */
export async function draw(source: string, theme: MermaidConfig["theme"]): Promise<string | null> {
  if (!source.trim()) return null;
  for (const ending of ENDINGS) {
    try {
      const options = { config: { theme } };
      await mermaid.prepare(source + ending, options);
      return mermaid.renderSync(source + ending, options).svg;
    } catch {
      // Not with this ending.
    }
  }
  return null;
}
