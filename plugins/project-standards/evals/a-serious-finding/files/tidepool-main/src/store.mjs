// Writes one file for each reading.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function save(root, reading) {
  const path = join(root, reading.station, `${reading.id}.json`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(reading));
  return path;
}
