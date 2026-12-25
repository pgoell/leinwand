/** Where an agent works and who it is, as the environment says. */
export type Settings = { url: string; deck: string; name: string; actor: string };

export const settingsFrom = (env: Record<string, string | undefined>, actor: string): Settings => ({
  url: (env.LEINWAND_URL || "http://localhost:4640").replace(/\/+$/, ""),
  deck: env.LEINWAND_DECK || "sample",
  name: env.LEINWAND_AGENT || "Agent",
  actor,
});

/** Something went wrong in a way that the agent can read and act on. */
export class Trouble extends Error {}

/**
 * The way to the server's `/agent/` routes for one agent in one deck. Every
 * failure is a `Trouble` that says what to do.
 */
export function createServer({ url, deck, name, actor }: Settings) {
  async function ask(route: string, fields: object, signal?: AbortSignal) {
    const [method, path] = route.split(" ");
    const all = { ...fields, deck, name, actor };
    const query = method === "GET" ? `?${new URLSearchParams(all as Record<string, string>)}` : "";
    const response = await fetch(`${url}/agent/${path}${query}`, {
      method,
      signal,
      ...(method === "POST" && {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(all),
      }),
    }).catch((error: Error) => {
      throw new Trouble(
        `leinwand does not answer at ${url} (${error.message}). Ask the person to start it, or to set LEINWAND_URL.`,
      );
    });
    if (response.ok) return response;
    const said = await response.text();
    let reason = said.slice(0, 300);
    try {
      reason = JSON.parse(said).error;
    } catch {}
    const isMissing = reason.startsWith("There is no deck");
    const hint = isMissing ? ` A deck begins when a person opens ${url}/?deck=${deck}` : "";
    throw new Trouble(`${reason}.${hint}`);
  }
  return {
    // biome-ignore lint/suspicious/noExplicitAny: each tool knows the answer of its route
    json: async (route: string, fields: object, signal?: AbortSignal): Promise<any> =>
      (await ask(route, fields, signal)).json(),
    bytes: async (route: string, fields: object, signal?: AbortSignal) =>
      new Uint8Array(await (await ask(route, fields, signal)).arrayBuffer()),
  };
}

export type Server = ReturnType<typeof createServer>;
