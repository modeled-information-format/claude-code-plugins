// Bundle src/main.ts into dist/. With `production`: minified, built once.
// Without it: source maps, and a rebuild on every change.

import { build, context } from "esbuild";

const production = process.argv[2] === "production";

const options = {
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  format: "esm",
  platform: "node", // "browser" for a web app
  target: "es2022",
  minify: production,
  sourcemap: !production,
  logLevel: "info",
};

if (production) await build(options);
else await (await context(options)).watch();
