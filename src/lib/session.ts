import { embedded, hostFetch } from "./host";
import { signedFetch } from "./signed-fetch";

/** The one-time code in the address, which is taken out of it: it must not be shared or stay in the history. */
function takeCode(state: unknown): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  if (code) {
    url.searchParams.delete("code");
    window.history.replaceState(state, "", url);
  }
  return code;
}

/**
 * fetch for a chat that an app opens in a WebView, or by a link, at an address
 * ending in ?code=. POST {url} { code } answers { token }, which every request
 * then carries. After a reload, or when the token has expired, the same POST
 * comes without a code: the server can go by a cookie it set the first time.
 * Embedded, the host page's token is used instead.
 */
export function sessionFetch(url: string): typeof fetch {
  if (typeof window === "undefined" || embedded) return hostFetch;
  let code = takeCode(window.history.state);
  return signedFetch(async () => {
    const response = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(code ? { code } : {}),
    });
    code = null; // it works once
    takeCode(null); // Next.js puts the address it started with back; a state without its own mark makes it follow
    const token: unknown = response.ok ? ((await response.json()) as { token?: unknown }).token : null;
    if (typeof token !== "string") throw new Error("Could not sign in.");
    return token;
  });
}
