// @Max and @Min take one list. Models also write @Max($n, 1), as in most
// languages; OpenUI then drops all but the first argument and returns 0
// without an error, so a page shows $0.00. Pass all the arguments as one list.
// @Flatten keeps @Max(list, 1) right too: a list next to a number would
// otherwise count as 0. @Sum and @Avg are left alone: in @Avg(list, 1) the
// second argument may be meant as decimals, and OpenUI already ignores it.
const LIST_CALL = /@(?:Max|Min)\s*$/;
const LONGEST_NAME = 16;

type Bracket = { list: boolean; at: number; fixed: boolean };

/**
 * Corrects @Max and @Min calls in an answer as it streams. Text is held back only while
 * the first argument of such a call is open; everything else passes unchanged.
 */
export function createMinMaxFixer() {
  const open: Bracket[] = [];
  let recent = ""; // the last few characters of code, to recognise a call's name
  let quote = "";
  let escaped = false;
  let comment = false;
  let held = "";

  return {
    push(delta: string): string {
      for (const char of delta) {
        let text = char;
        if (comment) {
          comment = char !== "\n";
        } else if (quote) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === quote) quote = "";
        } else if (char === '"' || char === "'") {
          quote = char;
        } else if (char === "#" || (char === "/" && recent.endsWith("/"))) {
          comment = true;
        } else if (char === "(" || char === "[" || char === "{") {
          open.push({ list: char === "(" && LIST_CALL.test(recent), at: held.length + 1, fixed: false });
        } else if (char === ")" || char === "]" || char === "}") {
          if (open.pop()?.fixed) text = "])" + char;
        } else if (char === ",") {
          const call = open.at(-1);
          if (call?.list && !call.fixed) {
            held = `${held.slice(0, call.at)}@Flatten([${held.slice(call.at)}`;
            call.fixed = true;
          }
        }
        if (!quote) recent = (recent + char).slice(-LONGEST_NAME);
        held += text;
      }
      return open.some((bracket) => bracket.list && !bracket.fixed) ? "" : this.end();
    },
    /** The text still held back. */
    end(): string {
      const text = held;
      held = "";
      return text;
    },
  };
}
