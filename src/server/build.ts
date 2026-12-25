import { transformAsync } from "@babel/core";
import type { BunPlugin } from "bun";

const solid: BunPlugin = {
  name: "solid",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async ({ path }) => {
      const result = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: ["babel-preset-solid", "@babel/preset-typescript"],
      });
      return { contents: result?.code ?? "", loader: "js" };
    });
  },
};

const SOURCES = new Bun.Glob("src/{deck,editor,session,sample}/**/*.{ts,tsx,js,css}");

async function newestSource(root: string) {
  let newest = 0;
  for await (const path of SOURCES.scan(root)) {
    newest = Math.max(newest, Bun.file(`${root}/${path}`).lastModified);
  }
  return newest;
}

/**
 * The editor as the files a browser loads, by name. Built again only after a
 * source file changed, so a reload shows the code as it is on disk.
 */
export function bundler(root: string) {
  let builtAt = -1;
  let files = new Map<string, Blob>();
  return async () => {
    const newest = await newestSource(root);
    if (newest === builtAt) return files;
    const result = await Bun.build({
      entrypoints: [`${root}/src/editor/index.tsx`],
      plugins: [solid],
      target: "browser",
      conditions: ["browser"],
      naming: "app.[ext]",
      minify: true,
    });
    files = new Map(result.outputs.map((output) => [output.path.replace(/^\.\//, ""), output]));
    builtAt = newest;
    return files;
  };
}
