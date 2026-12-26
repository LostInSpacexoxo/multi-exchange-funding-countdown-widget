import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "countdown-package-"));
const root = process.cwd();
const { name } = JSON.parse(readFileSync("package.json", "utf8"));
function run(cmd, args, cwd = dir) {
  return execFileSync(cmd, args, {
    cwd,
    env: { ...process.env, npm_config_cache: join(dir, "cache") },
    encoding: "utf8",
    maxBuffer: 10_000_000,
  });
}
try {
  const [pack] = JSON.parse(
    run("npm", ["pack", "--json", "--pack-destination", dir], root),
  );
  const archive = join(dir, pack.filename);
  const files = run("tar", ["-tzf", archive]).trim().split("\n");
  for (const required of [
    "package.json",
    "README.md",
    "LICENSE",
    "dist/index.js",
    "dist/index.d.ts",
    "dist/cli.js",
    "dist/widget/index.html",
    "dist/widget/widget.js",
    "dist/widget/widget.css",
  ]) {
    assert.ok(files.includes("package/" + required), "Missing " + required);
  }
  const forbidden =
    /\/workspace\b|\/home\/box\b|-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|npm_|sk-live-|AKIA)[a-zA-Z0-9_]{16,}|(?:api[_-]?(?:secret|key)|private[_-]?key|password|passphrase|access[_-]?token)\s*["']?\s*[:=]\s*["'][^"'\n]{8,}["']/i;
  for (const file of files) {
    assert.match(
      file,
      /^package\/(?:README\.md|LICENSE|package\.json|dist\/(?:[a-z]+(?:\.d\.ts|\.js)|widget\/(?:index\.html|widget\.css|widget\.js)))$/,
    );
    if (
      /\b(?:test|tests|spec|coverage|mock|__tests__|fixtures)\b/i.test(file) ||
      forbidden.test(run("tar", ["-xOzf", archive, file]))
    )
      throw new Error("Rejected packed file " + file);
  }
  console.log("Inspected", files.length, "files in", pack.filename);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    archive,
    "typescript@5",
    "@types/node@22",
  ]);
  const bin = join(dir, "node_modules", ".bin");
  assert.match(run(join(bin, name), ["--help"]), /snapshot/);
  assert.match(run(join(bin, name), ["snapshot", "--fixture"]), /FIXTURE/);
  run(process.execPath, [
    "--input-type=module",
    "-e",
    `import {snapshot,adapters,renderWidgetHtml} from '${name}'; if(Object.keys(adapters).length!==10 || (await snapshot({fixture:true})).rows.length!==10 || !renderWidgetHtml().includes('widget.js'))process.exit(1)`,
  ]);
  writeFileSync(
    join(dir, "check.mts"),
    `import {snapshot, type Snapshot, type FundingAdapter, binance, planOrder, mountFundingCountdownWidget, renderWidgetHtml} from '${name}';
 const value:Snapshot=await snapshot({fixture:true});
 const adapter:FundingAdapter=binance;
 const html:string=renderWidgetHtml();
 const plan=planOrder({exchange:'bybit',symbol:value.symbol,price:'1',quantity:'1',side:'buy'});
 mountFundingCountdownWidget(document.body,{fixture:true}).destroy();
 // @ts-expect-error reject an unsupported venue
 snapshot({exchanges:['unknown']});
 `,
  );
  run(join(bin, "tsc"), [
    "--strict",
    "--target",
    "ES2022",
    "--module",
    "NodeNext",
    "--noEmit",
    "check.mts",
  ]);
  console.log("Clean install, CLI, ESM and declaration checks passed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
