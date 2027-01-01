// Writes one file for each reading.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const STATIONS = ["north", "south"];

export function save(root, reading) {
  if (!STATIONS.includes(reading.station)) throw new Error(`Unknown station '${reading.station}'. Use one of: ${STATIONS.join(",")}`);
  if (!Number.isInteger(reading.id)) throw new Error("A reading needs a whole number as its id.");
  const path = join(root, reading.station, `${reading.id}.json`);
  mkdirSync(join(root, reading.station), { recursive: true });
  writeFileSync(path, JSON.stringify(reading));
  return path;
}
