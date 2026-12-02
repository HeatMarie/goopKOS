import test from "node:test";
import assert from "node:assert/strict";
import { validateIncident, battleTag, webDataLua } from "../src/index.ts";

const base = { clientId: "c-1", name: "Aaa", kind: "killed_me", occurredAt: 1000, reportedBy: "Me" };

test("battleTag: accepts Name#1234, rejects junk", () => {
  assert.equal(battleTag("HeatMarie#1763"), "HeatMarie#1763");
  assert.equal(battleTag("  Ann#1111  "), "Ann#1111");
  assert.equal(battleTag("Unicode Name#12345"), "Unicode Name#12345");
  for (const bad of ["", "NoNumber", "#1234", "Name#", "Name#12", "Name#12ab", "a#b#1234", null, undefined, 5, {}, "x".repeat(60) + "#1234"]) {
    assert.equal(battleTag(bad), null, String(bad));
  }
});

test("validateIncident keeps a good account and drops a bad one without rejecting the incident", () => {
  assert.equal(validateIncident({ ...base, account: "Ann#1111" }).account, "Ann#1111");
  const v = validateIncident({ ...base, account: "not a tag" });
  assert.ok(!("error" in v));
  assert.equal(v.account, null);
  assert.equal(validateIncident(base).account, null);
});

test("WebData.lua carries the account, escaped, and omits it when there is none", () => {
  const { lua } = webDataLua([{ ...base, account: "Ann#1111" }, { ...base, clientId: "c-2" }], 1);
  assert.match(lua, /account = "Ann#1111"/);
  assert.equal((lua.match(/account =/g) ?? []).length, 1);
});
