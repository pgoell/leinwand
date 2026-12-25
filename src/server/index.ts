import { mkdir } from "node:fs/promises";
import { sampleDeck } from "../sample/index.ts";
import { answerAgent } from "./agents.ts";
import { bundler } from "./build.ts";
import { closeCamera } from "./camera.ts";
import { createDecks, type Seat } from "./decks.ts";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>leinwand</title>
<link rel="stylesheet" href="/app.css">
<body>
<script type="module" src="/app.js"></script>
`;

const RASTER: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};
/** Longer than an agent may wait for a note: Bun hangs up on a request that is silent for this long. */
const SILENT_S = 60;
const ASSET_NAME = /^[A-Za-z0-9_-]+\.(png|jpg|gif|webp|svg)$/;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*",
};

/** A request from this machine's own pages: a loopback host, and no other site behind it. */
function isOurs(request: Request) {
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  return LOOPBACK.test(host) && (origin === null || URL.parse(origin)?.host === host);
}

async function keepAsset(request: Request, folder: string) {
  const extension = RASTER[request.headers.get("content-type") ?? ""];
  if (!extension) return new Response("Only PNG, JPEG, GIF and WebP pictures", { status: 415 });
  const bytes = await request.arrayBuffer();
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 24);
  const asset = `${hash}.${extension}`;
  await mkdir(folder, { recursive: true });
  await Bun.write(`${folder}/${asset}`, bytes);
  return Response.json({ asset });
}

async function asset(name: string, folders: string[]) {
  if (!ASSET_NAME.test(name)) return undefined;
  for (const folder of folders) {
    const file = Bun.file(`${folder}/${name}`);
    if (await file.exists()) return new Response(file);
  }
  return undefined;
}

/**
 * Starts the app on this machine only.
 *
 * @param options `data` is the folder that keeps the decks and the uploaded pictures
 */
export function serve(options: { port: number; data: string }) {
  const bundle = bundler(ROOT);
  const uploads = `${options.data}/assets`;
  const assets = [uploads, `${ROOT}/src/sample/assets`];
  const decks = createDecks(`${options.data}/decks`);

  /** The deck of this id. A new one starts as the made-up deck. */
  function deckFor(url: URL) {
    const id = url.searchParams.get("deck") ?? "sample";
    const count = Number(url.searchParams.get("slides") ?? 3);
    const perSlide = Number(url.searchParams.get("blocks") ?? 0);
    return decks.get(id, () => ({
      ...sampleDeck(Math.min(Math.max(count, 1), 1000), Math.min(perSlide, 100)),
      id,
    }));
  }

  async function answer(request: Request) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/assets") return keepAsset(request, uploads);
    if (url.pathname.startsWith("/agent/")) return answerAgent(request, url, decks);
    if (request.method !== "GET") return undefined;
    if (url.pathname === "/")
      return new Response(PAGE, { headers: { "content-type": "text/html" } });
    if (url.pathname === "/deck") {
      const live = await deckFor(url);
      return live && Response.json(live.room.deck());
    }
    if (url.pathname.startsWith("/assets/")) return asset(url.pathname.slice(8), assets);
    const file = (await bundle()).get(url.pathname.slice(1));
    return file && new Response(file);
  }

  const server = Bun.serve<Seat>({
    hostname: "127.0.0.1",
    port: options.port,
    idleTimeout: SILENT_S,
    async fetch(request, bun) {
      if (!isOurs(request)) return new Response("Not from here", { status: 403 });
      const url = new URL(request.url);
      if (url.pathname === "/live") {
        const live = await deckFor(url);
        if (live && bun.upgrade(request, { data: { live } })) return undefined;
        return new Response("No such deck", { status: 404 });
      }
      const response = (await answer(request)) ?? new Response("Not found", { status: 404 });
      for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
      return response;
    },
    websocket: {
      open: (seat) => void seat.data.live.seats.add(seat),
      message: (seat, text) => decks.heard(seat, JSON.parse(String(text))),
      close: (seat) => decks.left(seat),
    },
  });

  return {
    port: Number(server.port),
    /** Done when the editor is built, so that the first page does not wait for it. */
    ready: bundle().then(() => {}),
    /** Writes what is not written yet and stops. */
    async stop() {
      await decks.flush();
      await closeCamera();
      await server.stop(true);
    },
  };
}

if (import.meta.main) {
  const server = serve({
    port: Number(process.env.LEINWAND_PORT ?? 4640),
    data: process.env.LEINWAND_DATA ?? `${ROOT}/.data`,
  });
  await server.ready;
  console.log(`leinwand is up at http://localhost:${server.port}/`);
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => server.stop().then(() => process.exit(0)));
}
