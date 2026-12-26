import assert from "node:assert/strict";
import { test } from "node:test";
import { height } from "../src/format.mjs";

test("a height has its unit", () => assert.equal(height({ height: 2 }), "2 m"));
