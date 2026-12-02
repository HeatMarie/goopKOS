// Static checks on the addon files. They need no Lua interpreter and no game,
// and they catch the mistakes the behavior tests cannot: a function that is
// called but never defined (it only fails when a login timer finally fires),
// a file missing from the TOC, or a download zip that is older than the source.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const addonDir = join(root, "addon", "GoopKOS");
const read = (path) => readFileSync(path, "utf8");

const luaFiles = readdirSync(addonDir).filter((f) => f.endsWith(".lua"));
/** Lua source with comments removed, so a name mentioned in a comment does not count. */
const code = Object.fromEntries(luaFiles.map((f) => [f, read(join(addonDir, f)).replace(/--[^\n]*/g, "")]));
const everything = Object.values(code).join("\n");

test("every Lua file is loaded by the TOC, and every TOC entry exists", () => {
  const listed = read(join(addonDir, "GoopKOS.toc"))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  assert.deepEqual([...listed].sort(), [...luaFiles].sort());
});

test("every KOS function that is called is defined somewhere", () => {
  const defined = new Set();
  for (const m of everything.matchAll(/function\s+KOS[:.](\w+)/g)) defined.add(m[1]);
  for (const m of everything.matchAll(/\bKOS\.(\w+)\s*=/g)) defined.add(m[1]);
  for (const m of everything.matchAll(/\bKOS\.(\w+)\s*,\s*KOS\.(\w+)\s*=/g)) defined.add(m[1]).add(m[2]);

  const missing = [];
  for (const [file, text] of Object.entries(code)) {
    for (const m of text.matchAll(/\bKOS[:.](\w+)\(/g)) {
      if (!defined.has(m[1])) missing.push(`${file}: KOS${text[m.index + 3]}${m[1]}()`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], "called but never defined");
});

test("functions called on a KOS module (KOS.Ledger.Post and so on) exist in some module", () => {
  const defined = new Set();
  for (const m of everything.matchAll(/function\s+\w+[.:](\w+)/g)) defined.add(m[1]);
  for (const m of everything.matchAll(/\b\w+\.(\w+)\s*=/g)) defined.add(m[1]);

  const missing = [];
  for (const [file, text] of Object.entries(code)) {
    for (const m of text.matchAll(/\bKOS\.(\w+)[.:](\w+)\(/g)) {
      if (!defined.has(m[2])) missing.push(`${file}: KOS.${m[1]}.${m[2]}()`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], "called but never defined");
});

test("the version in the TOC is the one the site advertises (run pnpm addon:zip)", () => {
  const toc = read(join(addonDir, "GoopKOS.toc")).match(/^## Version:\s*(\S+)/m)?.[1];
  const site = read(join(root, "apps", "web", "src", "lib", "addonVersion.ts")).match(/ADDON_VERSION = "([^"]+)"/)?.[1];
  assert.ok(toc, "no version in the TOC");
  assert.equal(site, toc);
});

test("the download zip holds the current addon (run pnpm addon:zip)", () => {
  const zip = unzipSync(new Uint8Array(readFileSync(join(root, "apps", "web", "public", "GoopKOS.zip"))));
  const text = (bytes) => Buffer.from(bytes).toString("utf8").replace(/\r\n/g, "\n");
  const stale = [];
  for (const name of readdirSync(addonDir)) {
    const inZip = zip[`GoopKOS/${name}`];
    if (!inZip) stale.push(`${name}: missing from the zip`);
    else if (text(inZip) !== read(join(addonDir, name)).replace(/\r\n/g, "\n")) stale.push(`${name}: differs from the zip`);
  }
  assert.deepEqual(stale, []);
});
