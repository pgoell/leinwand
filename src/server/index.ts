import { mkdir } from "node:fs/promises";
import { sampleDeck } from "../sample/index.ts";
import { bundler } from "./build.ts";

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
const ASSET_NAME = /^[A-Za-z0-9_-]+\.(png|jpg|gif|webp|svg)$/;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'",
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
 * @param options `data` is the folder that keeps uploaded pictures
 */
export function serve(options: { port: number; data: string }) {
  const bundle = bundler(ROOT);
  const uploads = `${options.data}/assets`;
  const assets = [uploads, `${ROOT}/src/sample/assets`];

  async function answer(request: Request) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/assets") return keepAsset(request, uploads);
    if (request.method !== "GET") return undefined;
    if (url.pathname === "/")
      return new Response(PAGE, { headers: { "content-type": "text/html" } });
    if (url.pathname === "/deck") {
      const count = Number(url.searchParams.get("slides") ?? 3);
      const perSlide = Number(url.searchParams.get("blocks") ?? 0);
      return Response.json(sampleDeck(Math.min(Math.max(count, 1), 1000), Math.min(perSlide, 100)));
    }
    if (url.pathname.startsWith("/assets/")) return asset(url.pathname.slice(8), assets);
    const file = (await bundle()).get(url.pathname.slice(1));
    return file && new Response(file);
  }

  return Bun.serve({
    hostname: "127.0.0.1",
    port: options.port,
    async fetch(request) {
      if (!isOurs(request)) return new Response("Not from here", { status: 403 });
      const response = (await answer(request)) ?? new Response("Not found", { status: 404 });
      for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
      return response;
    },
  });
}

if (import.meta.main) {
  const server = serve({
    port: Number(process.env.LEINWAND_PORT ?? 4640),
    data: process.env.LEINWAND_DATA ?? `${ROOT}/.data`,
  });
  console.log(`leinwand is up at http://localhost:${server.port}/`);
}
