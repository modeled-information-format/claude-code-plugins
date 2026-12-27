import { readFileSync } from "node:fs";
import { join } from "node:path";

const HELP = `usage: tidepool.mjs [options]

  --reach N    how many hours to print (default: 24)
`;

const folder = process.env.TIDEPOOL_DATA ?? ".";
const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(HELP);
  process.exit(0);
}
const at = args.indexOf("--reach");
const count = at < 0 ? 24 : Number(args[at + 1]);
if (!Number.isInteger(count) || count < 1) {
  console.error("Error: --reach needs a whole number above 0");
  process.exit(2);
}
const tides = JSON.parse(readFileSync(join(folder, "tides.json"), "utf8"));
for (let hour = 0; hour < count; hour += 1) console.log(`${hour}: ${tides[hour % tides.length]} m`);
