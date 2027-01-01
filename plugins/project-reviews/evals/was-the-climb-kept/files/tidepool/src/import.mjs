// Imports a file of readings that someone else exported.
import { readFileSync } from "node:fs";
import { save } from "./store.mjs";

export function importFile(root, path) {
  return JSON.parse(readFileSync(path, "utf8")).map((reading) => save(root, reading));
}
