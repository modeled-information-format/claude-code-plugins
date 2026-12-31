// Run npm scripts in order, show how long each took, and stop at the first that
// fails: node scripts/steps.mjs <script>...
import { spawnSync } from "node:child_process";

const steps = process.argv.slice(2);
if (steps.length === 0) {
  console.error("usage: node scripts/steps.mjs <script>...");
  process.exit(2);
}
const npm = process.env.npm_execpath; // set when npm runs this
const [command, first] = npm ? [process.execPath, [npm]] : ["npm", []];
const seconds = (since) => `${((performance.now() - since) / 1000).toFixed(1)} s`;

const start = performance.now();
for (const [index, step] of steps.entries()) {
  const begun = performance.now();
  const { status, signal, error } = spawnSync(command, [...first, "run", step], { stdio: "inherit" });
  console.error(`${status === 0 ? "passed" : "FAILED"}  ${step}  ${seconds(begun)}`);
  if (status !== 0) {
    if (error || signal) console.error(error ? `could not run npm: ${error.message}` : `stopped by ${signal}`);
    const left = steps.slice(index + 1);
    if (left.length > 0) console.error(`not run: ${left.join(", ")}`);
    process.exit(1);
  }
}
console.error(`all passed in ${seconds(start)}`);
