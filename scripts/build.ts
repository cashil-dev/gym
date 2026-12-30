import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
cpSync("public", "dist", { recursive: true });
for (const weight of [500, 700]) cpSync(`node_modules/@fontsource/outfit/files/outfit-latin-${weight}-normal.woff2`, `dist/outfit-${weight}.woff2`);
await build({ entryPoints: { app: "src/main.ts" }, bundle: true, minify: true, format: "esm", target: "es2022", outdir: "dist", legalComments: "linked" });
