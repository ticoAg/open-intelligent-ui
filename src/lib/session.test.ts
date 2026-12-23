// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionFetch } from "./session";

afterEach(() => vi.unstubAllGlobals());

/** A sign-in that takes each code once, and then goes by the cookie it set. */
function server({ cookie = false } = {}) {
  const asked: unknown[] = [];
  let valid = "";
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "/session") {
      const { code } = JSON.parse(String(init.body)) as { code?: string };
      asked.push(code ?? "cookie");
      if (code !== "once" && !cookie) return new Response("{}", { status: 401 });
      cookie = true;
      return Response.json({ token: (valid = `t${asked.length}`) });
    }
    return new Response(null, { status: new Headers(init?.headers).get("authorization") === `Bearer ${valid}` ? 200 : 401 });
  });
  return { asked, expire: () => { valid = "none"; } };
}

describe("signing in with a one-time code", () => {
  it("takes the code out of the address and uses it once", async () => {
    window.history.replaceState({ kept: 1 }, "", "/chess?thread=t&code=once#x");
    const { asked, expire } = server();
    const send = sessionFetch("/session");
    expect(window.location.href).toMatch(/\/chess\?thread=t#x$/);
    expect(window.history.state).toEqual({ kept: 1 });
    expect((await Promise.all([send("/a"), send("/b")])).map((r) => r.status)).toEqual([200, 200]);
    expect(asked).toEqual(["once"]);
    expire();
    expect((await send("/a")).status).toBe(200);
    expect(asked).toEqual(["once", "cookie"]);
  });

  it("goes by the cookie after a reload, and fails without one", async () => {
    window.history.replaceState(null, "", "/chess");
    server({ cookie: true });
    expect((await sessionFetch("/session")("/a")).status).toBe(200);
    server();
    await expect(sessionFetch("/session")("/a")).rejects.toThrow("Could not sign in.");
  });
});
