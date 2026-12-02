// The TypeScript engine against the golden vectors. The Lua engine is held to
// the same file in addon/test/addon.test.mjs. If you change a rule, run
// `node --experimental-strip-types scripts/golden-update.mjs`, READ the diff,
// and commit it with the change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyze } from "../src/index.ts";
import { summarize } from "../../../scripts/golden-update.mjs";
import { render } from "../../../scripts/gen-rules.mjs";

const vectors = JSON.parse(readFileSync(new URL("./golden/engine-v1.json", import.meta.url), "utf8"));

function close(actual, expected, path) {
  if (typeof expected === "number") {
    assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${path}: ${actual} vs ${expected}`);
  } else if (Array.isArray(expected)) {
    assert.equal(actual.length, expected.length, `${path} length`);
    expected.forEach((x, i) => close(actual[i], x, `${path}[${i}]`));
  } else if (expected && typeof expected === "object") {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${path} keys`);
    for (const k of Object.keys(expected)) close(actual[k], expected[k], `${path}.${k}`);
  } else {
    assert.equal(actual, expected, path);
  }
}

for (const v of vectors) {
  test(`golden: ${v.name}`, () => {
    close(summarize(analyze(v.events, v.asOf)), v.expect, v.name);
  });
}

test("the generated rules files match rules-v1.json (run pnpm rules:gen)", () => {
  for (const [file, text] of Object.entries(render())) {
    const have = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    assert.equal(have, text, `${file} is out of date`);
  }
});
