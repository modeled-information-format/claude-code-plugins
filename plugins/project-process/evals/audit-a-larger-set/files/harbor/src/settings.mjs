import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { UsageError } from "./errors.mjs";

export const home = () => process.env.HARBOR_HOME ?? join(homedir(), ".local/share/harbor");

function settings() {
  const path = join(home(), "settings.json");
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
}

/** The option wins, then the environment, then the settings file. */
export function limitFrom(option) {
  const limit = Number(option ?? process.env.HARBOR_LIMIT ?? settings().limit ?? 20);
  if (!Number.isInteger(limit) || limit < 0) throw new UsageError("the limit must be a whole number, 0 or more");
  return limit;
}
