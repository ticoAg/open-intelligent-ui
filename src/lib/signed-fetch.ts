/**
 * fetch with a bearer token from ask(), which is called once and again when the
 * server answers 401: the request is then sent a second time. No token, no header.
 */
export function signedFetch(ask: () => Promise<string | null>): typeof fetch {
  let token: Promise<string | null> | undefined;
  function current() {
    if (token) return token;
    const asked = ask();
    token = asked;
    asked.catch(() => { if (token === asked) token = undefined; }); // ask again next time
    return asked;
  }
  return async (input, init) => {
    async function send(value: string | null) {
      const headers = new Headers(init?.headers);
      if (value) headers.set("Authorization", `Bearer ${value}`);
      return fetch(input, { ...init, headers });
    }
    const used = current();
    const value = await used;
    const response = await send(value);
    if (response.status !== 401 || !value) return response;
    if (token === used) token = undefined; // unless another request has renewed it already
    return send(await current());
  };
}
