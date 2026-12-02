import test from "node:test";
import assert from "node:assert/strict";
import { validateIncident, webDataLua } from "../src/index.ts";

const base = { clientId: "Me-100-1", name: "Aaa", kind: "killed_me", occurredAt: 100, reportedBy: "Me" };

test("validateIncident keeps a death id and trims it", () => {
  const v = validateIncident({ ...base, deathId: "  Me-d100  " });
  assert.ok(!("error" in v));
  assert.equal(v.deathId, "Me-d100");
});

test("a missing, empty, or non-string death id is null, not an error", () => {
  for (const deathId of [undefined, null, "", "   ", 5, {}]) {
    const v = validateIncident({ ...base, deathId });
    assert.ok(!("error" in v), String(deathId));
    assert.equal(v.deathId, null);
  }
});

test("an oversized death id is cut to 128 characters", () => {
  const v = validateIncident({ ...base, deathId: "d".repeat(500) });
  assert.ok(!("error" in v));
  assert.equal(v.deathId.length, 128);
});

test("WebData.lua carries the death id and escapes it like every other string", () => {
  const { lua, count } = webDataLua(
    [
      { ...base, deathId: 'Me-d100' },
      { ...base, clientId: "Me-100-2", name: "Bbb", deathId: 'evil"]],})--' },
      { ...base, clientId: "Me-100-3", name: "Ccc" },
    ],
    1,
  );
  assert.equal(count, 3);
  assert.match(lua, /name = "Aaa".*deathId = "Me-d100"/);
  assert.doesNotMatch(lua, /evil"/, "a quote must never end the string early");
  assert.ok(lua.includes(`deathId = "evil${String.fromCharCode(92)}034`), "the quote is a decimal escape")
  assert.doesNotMatch(lua.split("\n").find((l) => l.includes('"Ccc"')), /deathId/);
});

test("offense fields: whole numbers in range are kept, anything else is dropped", () => {
  const ok = validateIncident({ ...base, flags: 3, hp: 18, dead: 1800 });
  assert.ok(!("error" in ok));
  assert.deepEqual([ok.flags, ok.hp, ok.dead], [3, 18, 1800]);
  const none = validateIncident({ ...base });
  assert.deepEqual([none.flags, none.hp, none.dead], [0, null, null]);
  for (const bad of [-1, 101, 1.5, "20", NaN, Infinity, null, {}]) {
    const v = validateIncident({ ...base, hp: bad });
    assert.ok(!("error" in v));
    assert.ok(v.hp === null || (v.hp >= 0 && v.hp <= 100 && Number.isInteger(v.hp)), String(bad));
  }
  assert.equal(validateIncident({ ...base, flags: 999 }).flags, 0);
  assert.equal(validateIncident({ ...base, dead: 999999 }).dead, null);
  assert.equal(validateIncident({ ...base, hp: 0 }).hp, 0, "0% health is a real value, not missing");
});

test("WebData.lua carries flags, hp and dead as plain integers", () => {
  const { lua } = webDataLua([{ ...base, flags: 3, hp: 17, dead: 600 }, { ...base, clientId: "Me-100-9", name: "Plain" }], 1);
  assert.match(lua, /flags = 3, hp = 17, dead = 600/);
  assert.doesNotMatch(lua.split("\n").find((l) => l.includes('"Plain"')), /flags|hp|dead/);
});
