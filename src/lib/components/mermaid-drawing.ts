import mermaid, { type MermaidConfig } from "mermaid";

mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true });

// What a diagram that is still being written may lack: the ends of its open blocks.
const ENDINGS = ["", "\nend", "\nend\nend", "\nend\nend\nend", "\n}", "\n}\n}", "\n}\n}\n}"];

/** The diagram as SVG with its width in px, or null when Mermaid cannot read it. Open blocks, such as a subgraph without its end, are closed. */
export async function draw(source: string, theme: MermaidConfig["theme"]): Promise<{ svg: string; width: number } | null> {
  if (!source.trim()) return null;
  for (const ending of ENDINGS) {
    try {
      const options = { config: { theme } };
      await mermaid.prepare(source + ending, options);
      const { svg, width } = mermaid.renderSync(source + ending, options);
      return { svg, width };
    } catch {
      // Not with this ending.
    }
  }
  return null;
}
