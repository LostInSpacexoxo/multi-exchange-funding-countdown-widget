import { build } from "esbuild";
import { copyFile, writeFile, chmod } from "node:fs/promises";
import { renderWidgetHtml } from "../dist/render.js";
await build({
  entryPoints: ["src/browser.ts"],
  bundle: true,
  format: "iife",
  target: "es2022",
  minify: true,
  outfile: "dist/widget/widget.js",
});
await copyFile("widget/widget.css", "dist/widget/widget.css");
await writeFile("dist/widget/index.html", renderWidgetHtml());
await chmod("dist/cli.js", 0o755);
