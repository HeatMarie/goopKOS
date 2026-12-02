import test from "node:test";
import assert from "node:assert/strict";
import { parseSavedVariables, readIncidents, LuaParseError } from "../src/index.ts";

test("reads the shape WoW writes: nested tables, strings, numbers, booleans, nil", () => {
  const g = parseSavedVariables(`
    GoopKOSDB = {
      ["counter"] = 3,
      incidents = {
        { clientId = "a-1", name = "Aaa", occurredAt = 1700000000, flags = 2 },
        { ["clientId"] = "a-2", name = "Bbb", note = nil, hp = -1.5e1 },
      },
      muted = true, loud = false,
    }
  `);
  const db = g.GoopKOSDB;
  assert.equal(db.counter, 3);
  assert.equal(db.muted, true);
  assert.equal(db.loud, false);
  assert.equal(db.incidents.length, 2);
  assert.equal(db.incidents[0].flags, 2);
  assert.equal(db.incidents[1].hp, -15);
  assert.equal(db.incidents[1].note, null);
});

test("string escapes: decimal bytes, quotes, newlines and backslashes", () => {
  const g = parseSavedVariables(String.raw`X = { a = "say \"hi\"\n", b = 'it\'s', c = "\65\066", d = "back\\slash" }`);
  assert.deepEqual(g.X, { a: 'say "hi"\n', b: "it's", c: "AB", d: "back\\slash" });
});

test("comments are skipped", () => {
  const g = parseSavedVariables(`-- a note\nX = 1 -- trailing\n--[[ block\ncomment ]] Y = 2`);
  assert.deepEqual(g, { X: 1, Y: 2 });
});

test("a key called __proto__ cannot replace the prototype of what is parsed", () => {
  const g = parseSavedVariables(`X = { ["__proto__"] = { polluted = true }, name = "ok" }
    __proto__ = { polluted = true }`);
  assert.equal(Object.getPrototypeOf(g.X), Object.prototype);
  assert.equal(g.X.polluted, undefined);
  assert.equal(g.X.name, "ok");
  assert.equal(Object.getPrototypeOf(g), Object.prototype);
  assert.equal(g.polluted, undefined);
});

test("hostile or broken files raise LuaParseError instead of running or hanging", () => {
  const deep = "X = " + "{".repeat(100) + "}".repeat(100);
  for (const bad of [deep, "X = {", 'X = "unterminated', "X = os.execute('rm')", "X = 1 + 2", "= 5"]) {
    assert.throws(() => parseSavedVariables(bad), LuaParseError, bad.slice(0, 30));
  }
});

test("readIncidents returns only table entries, and nothing for an unexpected shape", () => {
  const g = parseSavedVariables(`GoopKOSDB = { incidents = { { name = "A" }, "junk", 5, { name = "B" } } }`);
  assert.deepEqual(readIncidents(g).map((e) => e.name), ["A", "B"]);
  assert.deepEqual(readIncidents({}), []);
  assert.deepEqual(readIncidents(parseSavedVariables(`GoopKOSDB = { incidents = 5 }`)), []);
  assert.deepEqual(readIncidents(parseSavedVariables(`GoopKOSDB = { 1, 2 }`)), []);
});
