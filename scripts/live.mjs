import { execFileSync } from "node:child_process";
if (process.env.RUN_LIVE_TESTS !== "1") {
  console.error("Public network tests require RUN_LIVE_TESTS=1");
  process.exit(1);
}
execFileSync("npm", ["run", "build"], { stdio: "inherit" });
const { snapshot, exchanges } = await import("../dist/index.js");
const { rows } = await snapshot();
for (const name of exchanges) {
  const row = rows.find((x) => x.exchange === name);
  console.log(
    name,
    row
      ? `PASS ${row.bps.toFixed(4)} bps every ${row.intervalHours}h, next ${new Date(row.nextFundingTime).toISOString()}`
      : "FAIL unavailable or invalid response",
  );
  if (!row) process.exitCode = 1;
}
