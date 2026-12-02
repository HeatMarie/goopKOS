// Runs the real addon Lua (Capture.lua, Tooltip.lua) in a Lua interpreter with
// a tiny fake WoW API, so "is this player on the list?" is tested for real.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import fengari from "fengari";

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "GoopKOS");
const src = (f) => readFileSync(join(dir, f), "utf8");

const PRELUDE = `
  printed = {}
  function print(...)
    local t = {}
    for i = 1, select("#", ...) do t[#t + 1] = tostring((select(i, ...))) end
    printed[#printed + 1] = (table.concat(t, " "):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""))
  end

  now = 1000000
  function time() return now end

  -- units[token] = { name=, faction=, player= }
  units = { player = { name = "Me Myself", faction = "Alliance" } }
  function UnitExists(u) return units[u] ~= nil end
  function UnitIsPlayer(u) return units[u] and units[u].player ~= false end
  function GetUnitName(u) return units[u] and units[u].name end
  function UnitName(u) return units[u] and units[u].name end
  function UnitFactionGroup(u) return u == "player" and "Alliance" or (units[u] and units[u].faction) end
  function UnitClass() return "Rogue", "ROGUE" end
  function UnitLevel() return 60 end
  function GetZoneText() return "Barrens" end
  function GetChannelName() return 0 end   -- not in the sync channel: sends just queue
  C_Timer = { After = function() end }

  handlers = {}
  function CreateFrame()
    local f = {}
    function f:RegisterEvent() end
    function f:SetScript(kind, fn) handlers[#handlers + 1] = { kind = kind, fn = fn } end
    function f:HookScript() end
    return f
  end
  SlashCmdList = {}

  tooltipLines = {}
  GameTooltip = {
    tooltipUnit = nil,
    GetUnit = function(self) return "x", self.tooltipUnit end,
    AddLine = function(self, text, r, g, b, wrap) tooltipLines[#tooltipLines + 1] = text; tooltipWrap = wrap end,
    Show = function() end,
  }
  local hooks = {}
  function GameTooltip:HookScript(kind, fn) hooks[kind] = fn end
  function runTooltip() hooks.OnTooltipSetUnit(GameTooltip) end

  -- Fake Menu.ModifyMenu: remember the callbacks, let tests right-click.
  menuHooks = {}
  Menu = { ModifyMenu = function(tag, fn) menuHooks[tag] = fn end }
  function UnitIsUnit(a, b) return units[a] ~= nil and units[a] == units[b] end
  function rightClick(tag, unit)
    menuItems = {}
    local root = {
      CreateDivider = function() end,
      CreateTitle = function() end,
      CreateButton = function(_, label, fn) menuItems[#menuItems + 1] = { label = label, fn = fn } end,
    }
    menuHooks[tag](nil, root, { unit = unit })
  end

  function loadAddonFile(code, name)
    local fn = assert(load(code, name))
    fn("GoopKOS", KOS)
  end
`;

// A stand-in for WoW's frames: every method exists and chains, the few that
// carry state (shown, text, scripts) really work, and every frame, text and
// texture is recorded so a test can look at what the window drew.
const UI_STUBS = `
  allFrames, allText = {}, {}
  local function stub(kind)
    local o = { kind = kind, shown = true, text = "", scripts = {}, hooks = {} }
    setmetatable(o, { __index = function(t, k)
      if type(k) ~= "string" or not k:match("^%u") then return nil end   -- fields are plain, methods are Capitalised
      if k == "SetScript" then return function(self, n, fn) self.scripts[n] = fn end end
      if k == "GetScript" then return function(self, n) return self.scripts[n] end end
      if k == "HookScript" then return function(self, n, fn) self.hooks[n] = fn end end
      if k == "Show" then return function(self) self.shown = true; if self.scripts.OnShow then self.scripts.OnShow(self) end end end
      if k == "Hide" then return function(self) self.shown = false end end
      if k == "IsShown" then return function(self) return self.shown end end
      if k == "SetShown" then return function(self, v) if v then self:Show() else self:Hide() end end end
      if k == "SetText" then return function(self, v) self.text = v or "" end end
      if k == "GetText" then return function(self) return self.text end end
      if k == "GetWidth" or k == "GetHeight" then return function() return 100 end end
      if k == "GetPoint" then return function() return "CENTER", nil, "CENTER", 0, 0 end end
      if k == "GetCenter" then return function() return 0, 0 end end
      if k == "GetEffectiveScale" then return function() return 1 end end
      if k == "HasFocus" then return function() return false end end
      if k == "CreateFontString" then return function() local f = stub("text"); allText[#allText + 1] = f; return f end end
      if k == "CreateTexture" then return function() return stub("texture") end end
      return function(self) return self end
    end })
    return o
  end
  function CreateFrame(kind, name)
    local f = stub(kind)
    if name then _G[name] = f end
    allFrames[#allFrames + 1] = f
    return f
  end
  C_NamePlate = { GetNamePlateForUnit = function() return nil end, GetNamePlates = function() return {} end }
  UIParent = stub("frame")
  Minimap = stub("frame")
  UISpecialFrames = {}
  tinsert = table.insert
  RAID_CLASS_COLORS = { ROGUE = { r = 1, g = 0.96, b = 0.41, colorStr = "fffff569" } }
  STANDARD_TEXT_FONT = "x"
  function GetCursorPosition() return 100, 100 end
  function Ambiguate(n) return n end
  function IsInInstance() return false, "none" end   -- the open world, unless a test says otherwise
  hpPct = 100
  function UnitHealth() return hpPct * 10 end
  function UnitHealthMax() return 1000 end
  function UnitIsDeadOrGhost(u) return units[u] ~= nil and units[u].dead == true end
  function UnitAffectingCombat() return true end
  -- Send a game event to every frame that listens (a frame that doesn't care just ignores it).
  function fire(event, ...)
    for _, f in ipairs(allFrames) do
      if f.scripts.OnEvent then pcall(f.scripts.OnEvent, f, event, ...) end
    end
  end
  function ReloadUI() reloaded = true end
  function textOnScreen(needle)
    for _, t in ipairs(allText) do
      if t.shown then
        if t.text:find(needle, 1, true) then return t.text end
        local plain = t.text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
        if plain:find(needle, 1, true) then return plain end
      end
    end
    return nil
  end
`;

function boot(opts = {}) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const run = (code, name = "chunk") => {
    const status = lauxlib.luaL_loadbuffer(L, to_luastring(code), code.length, to_luastring(name));
    if (status !== lua.LUA_OK || lua.lua_pcall(L, 0, lua.LUA_MULTRET, 0) !== lua.LUA_OK) {
      throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
    }
  };
  const getGlobalJson = (expr) => {
    run(`__out = (function() local t = ${expr}; return type(t) == "table" and #t or tostring(t) end)()`);
    lua.lua_getglobal(L, to_luastring("__out"));
    const v = lua.lua_isnumber(L, -1) ? lua.lua_tonumber(L, -1) : to_jsstring(lua.lua_tostring(L, -1));
    lua.lua_pop(L, 1);
    return v;
  };
  const printed = () => {
    const out = [];
    const n = getGlobalJson("printed");
    for (let i = 1; i <= n; i++) {
      run(`__s = printed[${i}]`);
      lua.lua_getglobal(L, to_luastring("__s"));
      out.push(to_jsstring(lua.lua_tostring(L, -1)));
      lua.lua_pop(L, 1);
    }
    return out;
  };

  run(PRELUDE, "prelude");
  if (opts.ui) run(UI_STUBS, "ui stubs");
  run(`GoopKOSDB = { incidents = {}, counter = 0 }; KOS = {}`);
  // Files get their own chunk each; they take (ADDON_NAME, KOS) as varargs.
  const files = opts.ui
    ? ["Capture.lua", "RulesData.lua", "Engine.lua", "Rivalry.lua", "Season.lua", "Ledger.lua", "UI.lua", "Alerts.lua", "Hunt.lua", "Profile.lua", "Nameplates.lua", "Tooltip.lua", "Sync.lua", "Recent.lua", "Window.lua"]
    : ["Capture.lua", "RulesData.lua", "Engine.lua", "Rivalry.lua", "Season.lua", "Ledger.lua", "Tooltip.lua", "Sync.lua"];
  for (const f of files) {
    lua.lua_pushstring(L, to_luastring(src(f)));
    lua.lua_setglobal(L, to_luastring("__src"));
    run(`loadAddonFile(__src, "${f}")`, f);
  }
  // Capture.lua only builds its index when the addon loads.
  run(`KOS:ReindexIncidents()`);

  return {
    run,
    printed,
    clearPrinted: () => run(`printed = {}; tooltipLines = {}`),
    count: () => getGlobalJson("GoopKOSDB.incidents"),
    slash: (msg) => run(`SlashCmdList.GOOPKOS(${JSON.stringify(msg)})`),
    tooltip: () => {
      run(`tooltipLines = {}; runTooltip()`);
      const n = getGlobalJson("tooltipLines");
      const lines = [];
      for (let i = 1; i <= n; i++) {
        run(`__s = tooltipLines[${i}]`);
        lua.lua_getglobal(L, to_luastring("__s"));
        lines.push(to_jsstring(lua.lua_tostring(L, -1)));
        lua.lua_pop(L, 1);
      }
      return lines;
    },
    addIncident: (name, kind = "ganked") =>
      run(`table.insert(GoopKOSDB.incidents, { clientId = "${name}-${kind}-" .. #GoopKOSDB.incidents,
        name = "${name}", kind = "${kind}", zone = "Barrens", occurredAt = now - 120, reportedBy = "Friend" .. #GoopKOSDB.incidents })`),
    setUnit: (token, name, faction = "Horde") =>
      run(`units["${token}"] = { name = "${name}", faction = "${faction}" }`),
    clearUnit: (token) => run(`units["${token}"] = nil`),
    targetChanged: () => run(`for _, h in ipairs(handlers) do if h.kind == "OnEvent" then h.fn(nil, "PLAYER_TARGET_CHANGED") end end`),
    rightClick: (tag, unit) => run(`rightClick("${tag}", "${unit}")`),
    menuLabels: () => {
      run(`__s = table.concat((function() local l = {} for _, i in ipairs(menuItems) do l[#l+1] = i.label end return l end)(), "|")`);
      lua.lua_getglobal(L, to_luastring("__s"));
      const v = to_jsstring(lua.lua_tostring(L, -1));
      lua.lua_pop(L, 1);
      return v ? v.split("|") : [];
    },
    clickMenuItem: (i = 1) => run(`menuItems[${i}].fn()`),
    advance: (s) => run(`now = now + ${s}`),
  };
}

test("Lookup: listed names are found, case-insensitively, with a report count", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.addIncident("Rezzer Rrectem");
  t.run(`r = KOS:Lookup("rezzer RRECTEM")`);
  assert.equal(t.run(`assert(r and r.count == 2, "expected 2 reports")`), undefined);
});

test("Lookup: unknown names and revenge-only names are not on the list", () => {
  const t = boot();
  t.addIncident("Gooped Back", "revenge");
  t.run(`assert(KOS:Lookup("Nobody Atall") == nil)`);
  t.run(`assert(KOS:Lookup("Gooped Back") == nil, "revenge-only must not count")`);
  t.run(`assert(KOS:Lookup("") == nil and KOS:Lookup(nil) == nil)`);
});

test("/kos check Name: says on-list / not-on-list", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.slash("check Rezzer Rrectem");
  t.slash("check Somebody Else");
  const out = t.printed();
  assert.match(out[0], /Rezzer Rrectem is on the KOS list: 1 report/);
  assert.match(out[1], /Somebody Else is not on the KOS list/);
});

test("/kos check never adds anyone (the bug where it gooped the target)", () => {
  const t = boot();
  t.setUnit("target", "Rezzer Rrectem");
  t.slash("check");
  t.slash("check Rezzer Rrectem");
  t.slash("check Nobody");
  assert.equal(t.count(), 0, "check must not record incidents");
});

test("/kos check with no name uses your target", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.setUnit("target", "Rezzer Rrectem");
  t.slash("check");
  assert.match(t.printed()[0], /Rezzer Rrectem is on the KOS list/);
});

test("tooltip: listed enemy gets a KOS line, unlisted enemy says so, friendlies get nothing", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.setUnit("mouseover", "Rezzer Rrectem");
  t.run(`GameTooltip.tooltipUnit = "mouseover"`);
  const lines = t.tooltip();
  assert.equal(lines.length, 2, "short lines, not one long one");
  assert.match(lines[0], /KOS list: score 0\/1, Pest, Most Wanted #1/);
  assert.match(lines[1], /worth \+5 \(1 report\)/);
  for (const l of lines) assert.ok(l.length < 70, "each line is short: " + l);

  t.setUnit("mouseover", "Innocent Bystander", "Horde");
  assert.deepEqual(t.tooltip(), ["|cff9d9d9dNot on KOS list|r"]);

  t.setUnit("mouseover", "Friendly Person", "Alliance");
  assert.deepEqual(t.tooltip(), [], "no line for your own faction");
});

test("targeting a listed player warns once, not on every re-target", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.setUnit("target", "Rezzer Rrectem");
  t.targetChanged();
  t.targetChanged();
  assert.equal(t.printed().length, 1);
  assert.match(t.printed()[0], /Rezzer Rrectem is on the KOS list/);

  t.advance(120);
  t.targetChanged();
  assert.equal(t.printed().length, 2, "warns again after the cooldown");
});

test("targeting someone not on the list stays quiet", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.setUnit("target", "Innocent Bystander");
  t.targetChanged();
  assert.deepEqual(t.printed(), []);
});

test("right-click an enemy player: menu offers Add, clicking it adds them", () => {
  const t = boot();
  t.setUnit("target", "Rezzer Rrectem", "Horde");
  t.rightClick("MENU_UNIT_ENEMY_PLAYER", "target");
  assert.deepEqual(t.menuLabels(), ["Add to KOS list"]);
  assert.equal(t.count(), 0, "just opening the menu adds nothing");

  t.clickMenuItem();
  assert.equal(t.count(), 1);
  t.run(`assert(KOS:Lookup("Rezzer Rrectem") ~= nil)`);
});

test("right-click someone already listed: offers another report", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.setUnit("target", "Rezzer Rrectem", "Horde");
  t.rightClick("MENU_UNIT_ENEMY_PLAYER", "target");
  assert.deepEqual(t.menuLabels(), ["Add another KOS report"]);
});

test("right-click a friendly player: no menu entry", () => {
  const t = boot();
  t.setUnit("target", "Friendly Person", "Alliance");
  t.rightClick("MENU_UNIT_PLAYER", "target");
  assert.deepEqual(t.menuLabels(), []);
});

test("tooltip falls back to the mouseover unit when GetUnit gives none", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.setUnit("mouseover", "Rezzer Rrectem");
  t.run(`GameTooltip.tooltipUnit = nil`);
  const lines = t.tooltip();
  assert.equal(lines.length, 2);
});

test("/kos debug reports and never adds anyone", () => {
  const t = boot();
  t.setUnit("target", "Rezzer Rrectem");
  t.slash("debug");
  assert.equal(t.count(), 0);
  assert.match(t.printed().join("\n"), /tooltip hook/);
});

test("rules: the numbers come from the generated rules table", () => {
  const t = boot();
  t.run(`local r = KOS.RULES
    assert(r.board.size == 5 and r.claim.flatPoints == 5 and r.claim.threatFactor == 0.5)
    assert(r.threat.halfLifeDays == 14 and r.threat.campHalfLifeDays == 30 and r.camp.maxDoublings == 5)
    local o, th, pay = KOS:Standing("Nobody Known")
    assert(o == 0 and th == 0 and pay == 5, "someone we know nothing about pays the flat amount")`);
});

test("a new killer is 0/1, getting them back makes it 1/1", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem", "killed_me");
  t.run(`local o, th, b = KOS:Standing("rezzer rrectem"); assert(o == 0 and th == 1 and b == 5)
    local e = KOS:EnemyInfo("Rezzer Rrectem"); assert(e.onBoard and e.boardRank == 1 and e.threatTier == "Pest")`);
  t.addIncident("Rezzer Rrectem", "revenge");
  t.run(`local o, th, b = KOS:Standing("Rezzer Rrectem"); assert(o == 1 and th == 1 and b == 5)
    local e = KOS:EnemyInfo("Rezzer Rrectem"); assert(e.threat < 0.5, "collected: their threat was halved")`);
});

test("recording says what it did: threat and board on a kill, the bounty on a revenge", () => {
  const t = boot();
  t.run(`KOS:Record("Newguy", "killed_me")`);
  assert.match(t.printed()[0], /Newguy killed you and was added to the KOS list\. 0\/1\. Threat 1 \(Pest\)\. Most Wanted #1, worth \+5/);
  t.advance(10);
  t.run(`KOS:Record("Newguy", "revenge")`);
  assert.match(t.printed()[1], /you got Newguy back\. \+5 points \(Most Wanted bounty collected, their threat is halved\), now 1\/1/);
  t.advance(10);
  t.run(`KOS:Record("Newguy", "revenge")`);
  assert.match(t.printed()[2], /\+5 points, now 2\/1/, "no bounty left, still pays the flat amount");
  assert.doesNotMatch(t.printed()[2], /collected/);
});

test("/kos list: Most Wanted first, then threat; only the board shows a bounty", () => {
  const t = boot();
  for (let i = 0; i < 5; i++) t.addIncident("Bigdebt Guy");
  t.addIncident("Bigdebt Guy", "revenge");
  for (let i = 0; i < 3; i++) t.addIncident("Ahead Guy");
  for (let i = 0; i < 8; i++) t.addIncident("Ahead Guy", "revenge");
  t.slash("list");
  const out = t.printed().join("\n");
  assert.ok(out.indexOf("Bigdebt Guy") < out.indexOf("Ahead Guy"));
  assert.match(out, /Bigdebt Guy.*1\/5.*Pest.*\+5/);
  assert.match(out, /Ahead Guy.*8\/3/);
  assert.doesNotMatch(out.split("\n").find((l) => l.includes("Ahead Guy")), /\+\d/, "Ahead Guy has no bounty any more");
});

test("/kos score: leaderboard from the engine, and the Most Wanted board", () => {
  const t = boot();
  for (let i = 0; i < 3; i++) t.addIncident("Gankface Guy");
  for (let i = 0; i < 2; i++) t.addIncident("Other Guy");
  t.run(`table.insert(GoopKOSDB.incidents, { clientId = "r1", name = "Gankface Guy", kind = "revenge", occurredAt = now - 50, reportedBy = "Heat" })`);
  t.run(`table.insert(GoopKOSDB.incidents, { clientId = "r2", name = "Gankface Guy", kind = "revenge", occurredAt = now - 40, reportedBy = "Alt" })`);
  t.run(`KOS:BumpData()
    local lb = KOS:Leaderboard()
    -- both collected a bounty or the flat amount: 5 points each; the later one ranks first on a tie
    assert(lb.rows[1].name == "Alt" and lb.rows[1].points == 5, lb.rows[1].name)
    assert(lb.rows[2].name == "Heat" and lb.rows[2].points == 5)`);
  t.slash("score");
  const out = t.printed().join("\n");
  assert.match(out, /payback board/);
  assert.match(out, /1\. Alt\s+5 pts/);
  assert.match(out, /Most Wanted:/);
  assert.match(out, /#1 Other Guy/);
});

test("/kos help prints the commands and the rules, and records nothing", () => {
  const t = boot();
  t.slash("help");
  t.slash("?");
  const out = t.printed().join("\n");
  assert.match(out, /\/kos score/);
  assert.match(out, /\/kos revenge/);
  assert.match(out, /The top 5 by Threat carry a bounty/);
  assert.match(out, /Anyone else pays 5 points/);
  assert.equal(t.count(), 0);
});

test("/kos check shows score, threat tier, board place and what a kill pays", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.addIncident("Rezzer Rrectem");
  t.slash("check Rezzer Rrectem");
  assert.match(t.printed()[0], /score 0\/2, Pest \(threat 2\), Most Wanted #1, worth \+5/);
});

test("RecordMany logs each killer once, so a gank by three counts all three", () => {
  const t = boot();
  t.run(`local n = KOS:RecordMany({ { name = "Aaa" }, { name = "Bbb" }, { name = "aaa" }, { name = "Ccc" } }, "killed_me")
    assert(n == 3)
    for _, who in ipairs({ "Aaa", "Bbb", "Ccc" }) do
      local o, th = KOS:Standing(who); assert(o == 0 and th == 1, who)
    end`);
});

test("a gank logs every killer under one death id, and scoring still counts each", () => {
  const t = boot();
  t.run(`KOS:RecordMany({ { name = "Aaa" }, { name = "Bbb" }, { name = "Ccc" } }, "killed_me")
    local id = GoopKOSDB.incidents[1].deathId
    assert(id and id:match("^Me Myself%-d%d+$"), tostring(id))
    for _, e in ipairs(GoopKOSDB.incidents) do assert(e.deathId == id) end
    for _, who in ipairs({ "Aaa", "Bbb", "Ccc" }) do
      local o, th = KOS:Standing(who); assert(o == 0 and th == 1, who)
    end`);
});

test("one killer on their own gets no death id unless the window supplies one", () => {
  const t = boot();
  t.run(`KOS:RecordMany({ { name = "Solo" } }, "killed_me")
    assert(GoopKOSDB.incidents[1].deathId == nil)
    KOS:Record("Manual", "ganked")
    assert(GoopKOSDB.incidents[2].deathId == nil)
    KOS:RecordMany({ { name = "Window" } }, "killed_me", KOS:DeathId())
    assert(GoopKOSDB.incidents[3].deathId ~= nil)`);
});

test("a death id lasts while you are dead and ten minutes after, then a new death starts a new one", () => {
  const t = boot();
  t.run(`local a = KOS:NewDeath(); assert(KOS:DeathId() == a)`);
  t.advance(300);
  t.run(`assert(KOS:DeathId() == KOS:DeathId())`);
  t.advance(3000);
  t.run(`local a = KOS.death.id; assert(KOS:DeathId() == a, "still dead 55 minutes later: the same death")`);
  t.run(`KOS:Resurrected()   -- alive again
    local a = KOS.death.id
    now = now + 599; assert(KOS:DeathId() == a, "within ten minutes of resurrecting")
    now = now + 2; assert(KOS:DeathId() ~= a, "after that, a new death")`);
  t.run(`local a = KOS:DeathId(); now = now + 1; local b = KOS:NewDeath(); assert(a ~= b)`);
});

test("logging a forgotten killer a minute later joins the same death", () => {
  const t = boot();
  t.run(`KOS:NewDeath()
    KOS:RecordMany({ { name = "Aaa" } }, "killed_me", KOS:DeathId())
    now = now + 60
    KOS:RecordMany({ { name = "Bbb" } }, "killed_me", KOS:DeathId())
    assert(GoopKOSDB.incidents[1].deathId == GoopKOSDB.incidents[2].deathId)
    local crew = KOS:Crew("Aaa"); assert(#crew == 1 and crew[1] == "Bbb")`);
});

test("Crew: most shared deaths first, revenge never counts, strangers are alone", () => {
  const t = boot();
  t.run(`
    local function add(n, k, d) table.insert(GoopKOSDB.incidents, { clientId = n .. #GoopKOSDB.incidents, name = n, kind = k, deathId = d, occurredAt = now, reportedBy = "F" }) end
    add("Aaa", "killed_me", "d1"); add("Bbb", "killed_me", "d1"); add("Ccc", "killed_me", "d1")
    add("Aaa", "killed_me", "d2"); add("Ccc", "killed_me", "d2")
    add("Aaa", "revenge", "d3"); add("Zzz", "killed_me", "d3")
    add("Loner", "killed_me", nil)
    local crew = KOS:Crew("aaa")
    assert(#crew == 2 and crew[1] == "Ccc" and crew[2] == "Bbb", table.concat(crew, ","))
    assert(#KOS:Crew("Loner") == 0 and #KOS:Crew("Nobody") == 0 and #KOS:Crew(nil) == 0)
    local o, th = KOS:Standing("Aaa"); assert(o == 1 and th == 2)`);
});

test("/kos list and /kos check show who runs together", () => {
  const t = boot();
  t.run(`KOS:RecordMany({ { name = "Aaa" }, { name = "Bbb" } }, "killed_me")`);
  t.clearPrinted();
  t.slash("list");
  assert.ok(t.printed().some((l) => /Aaa.*with Bbb/.test(l)), t.printed().join(" // "));
  t.clearPrinted();
  t.slash("check Aaa");
  assert.ok(t.printed().some((l) => /ganks with Bbb/.test(l)), t.printed().join(" // "));
});

test("a copy relayed without a death id picks it up when one arrives", () => {
  const t = boot();
  t.run(`KOS:Merge({ clientId = "x-1", name = "Aaa", kind = "killed_me", occurredAt = now })
    assert(KOS.byClientId["x-1"].deathId == nil)
    local fresh = KOS:Merge({ clientId = "x-1", name = "Aaa", kind = "killed_me", occurredAt = now, deathId = "Me-d5" })
    assert(fresh == false and KOS.byClientId["x-1"].deathId == "Me-d5")
    KOS:Merge({ clientId = "x-1", name = "Aaa", kind = "killed_me", occurredAt = now, deathId = "Other-d9" })
    assert(KOS.byClientId["x-1"].deathId == "Me-d5", "first death id wins")`);
});

test("peer sync carries the death id, and still reads messages from older addons", () => {
  const t = boot();
  t.run(`local e = { clientId = "c-1", name = "Aaa", kind = "killed_me", occurredAt = 123, reportedBy = "Me", zone = "Barrens", deathId = "Me-d9" }
    local msg = KOS.WireMessage("NEW", e)
    local back = KOS.Deserialize(msg:match("^v1\t%u+\t(.*)$"))
    assert(back.deathId == "Me-d9" and back.name == "Aaa" and back.occurredAt == 123)
    -- an older addon sends nine fields and never a death id
    local old = KOS.Deserialize("c-2\tBbb\t\t\tkilled_me\t\tBarrens\t456\tFriend")
    assert(old.name == "Bbb" and old.deathId == nil and old.reportedBy == "Friend")
    -- an older addon reading ours stops at nine fields: the rest are ignored
    assert(select(2, msg:gsub("\t", "")) >= 11, "death id is the tenth field")
    assert(not msg:find("\t$"), "empty fields at the end are not sent")`);
});

test("a long note drops the death id before the whole entry is dropped", () => {
  const t = boot();
  t.run(`local note = string.rep("x", 80)
    local e = { clientId = "Some Longer Reporter Name-1000000-12", name = "Averyveryverylongname Thatgoeson", class = "ROGUE", level = 60, kind = "killed_me", note = note, zone = "The Barrens", occurredAt = 1000000, reportedBy = "Some Longer Reporter Name", deathId = "Some Longer Reporter Name-d1000000" }
    local msg = KOS.WireMessage("FULL", e)
    assert(#msg <= 240, #msg)
    assert(#msg + #e.deathId > 240, "the death id is what pushed it over")
    assert(KOS.Deserialize(msg:match("^v1\t%u+\t(.*)$")).deathId == nil)
    e.note = "short"
    assert(KOS.Deserialize(KOS.WireMessage("FULL", e):match("^v1\t%u+\t(.*)$")).deathId == e.deathId)`);
});

// ---------------------------------------------------------------------------
// The window. These run Window.lua / UI.lua / Recent.lua against stub frames:
// they prove it builds, draws the right text, and that clicking does the right
// thing to the data. They cannot prove how it looks in the game.
// ---------------------------------------------------------------------------

const SEED = `
  local function add(n, k, d, by, at) table.insert(GoopKOSDB.incidents, { clientId = n .. k .. #GoopKOSDB.incidents, name = n, kind = k, deathId = d, class = "ROGUE", level = 60, zone = "Barrens", occurredAt = at or now - 100, reportedBy = by or ("Victim" .. #GoopKOSDB.incidents) }) end
  add("Aaa", "killed_me", "d1"); add("Bbb", "killed_me", "d1"); add("Ccc", "killed_me", "d1")
  add("Aaa", "killed_me", "d2"); add("Ccc", "killed_me", "d2")
  add("Ccc", "killed_me", nil)
  add("Aaa", "revenge", nil, "Me Myself", now - 50)
  add("Zzz", "revenge", nil, "Friend", now - 40)   -- revenge only: never on the list
  KOS:ReindexIncidents()
`;

test("Roster: Most Wanted first, revenge-only people left out, threat, hated and crew attached", () => {
  const t = boot();
  t.run(SEED);
  t.run(`local r = KOS:Roster()
    assert(#r == 3, #r)
    assert(r[1].name == "Ccc" and r[1].theirs == 3 and r[1].ours == 0 and r[1].onBoard and r[1].boardRank == 1)
    assert(r[1].bounty == 5 and r[1].threatTier == "Pest" and math.abs(r[1].threat - 3) < 0.01, r[1].threat)
    assert(r[1].hated > 5.9 and r[1].hatedTier == "Despised", r[1].hated)   -- three victims, 2 each
    assert(r[1].with[1] == "Aaa" and #r[1].with == 2, table.concat(r[1].with, ","))
    local names = { [r[2].name] = true, [r[3].name] = true }
    assert(names.Aaa and names.Bbb)
    local aaa = r[2].name == "Aaa" and r[2] or r[3]
    assert(aaa.ours == 1 and aaa.theirs == 2 and aaa.threat < 1.01, "Aaa was collected once: threat halved")
    assert(aaa.zone == "Barrens" and aaa.class == "ROGUE" and aaa.level == 60)
    for _, p in ipairs(r) do assert(p.name ~= "Zzz") end`);
});

test("Leaderboard: points per avenger, your row flagged, crew totals, newest payback first", () => {
  const t = boot();
  t.run(SEED);
  t.run(`local lb = KOS:Leaderboard()
    assert(lb.ours == 2 and lb.theirs == 6, lb.ours .. "/" .. lb.theirs)
    assert(#lb.rows == 2)
    -- Aaa was on the board when Me Myself got them (5); Zzz was nobody, so Friend got the flat 5
    assert(lb.rows[1].name == "Friend" and lb.rows[1].points == 5 and lb.rows[1].rank == 1)   -- later, so first on a tie
    assert(lb.rows[2].name == "Me Myself" and lb.rows[2].points == 5 and lb.rows[2].kills == 1 and lb.rows[2].rank == 2)
    assert(lb.me == lb.rows[2] and lb.me.me == true and lb.myRank == 2)
    assert(lb.rows[1].me == false)
    assert(#lb.feed == 2 and lb.feed[1].target == "Zzz" and lb.feed[1].bountied == false)
    assert(lb.feed[2].target == "Aaa" and lb.feed[2].points == 5 and lb.feed[2].bountied == true)`);
});

test("window: every tab builds, draws, and the key opens and closes it", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`KOS:ToggleWindow()
    assert(GoopKOSMainWindow.shown and KOS.WindowTabs.list.frame.shown)
    assert(textOnScreen("Ccc"), "hit list shows Ccc")
    assert(textOnScreen("3 enemies"), "summary")

    KOS:ToggleWindow("bounties")
    assert(GoopKOSMainWindow.shown and KOS.WindowTabs.bounties.frame.shown and not KOS.WindowTabs.list.frame.shown)
    assert(textOnScreen("+5"), "the bounty")
    assert(textOnScreen(KOS.RulesShort():sub(1, 20)), "the rules")

    KOS:ToggleWindow("board")
    assert(KOS.WindowTabs.board.frame.shown)
    assert(textOnScreen("Me Myself"), "leaderboard row")
    assert(textOnScreen("(you)"), "your row is marked")

    KOS:ToggleWindow("settings")
    assert(KOS.WindowTabs.settings.frame.shown)
    assert(textOnScreen("GoopKOS "), "status block")

    KOS:ToggleWindow("settings")   -- same tab again closes
    assert(not GoopKOSMainWindow.shown)
    KOS:ToggleWindow()             -- reopens where it was
    assert(GoopKOSMainWindow.shown and KOS.WindowTabs.settings.frame.shown)
    KOS:ToggleWindow()
    assert(not GoopKOSMainWindow.shown)`);
});

test("window: the money stands out: header strip, tab count, banner, payout label", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`KOS:ToggleWindow("list")
    local n = 0
    for _, p in ipairs(KOS:Roster()) do if p.onBoard then n = n + 1 end end
    assert(n > 0, "seed has someone on the board")
    -- visible on every tab, not only Bounties
    assert(textOnScreen("Most Wanted " .. n), "header strip shows the board count")
    assert(textOnScreen("pts"), "header strip shows points")
    assert(textOnScreen("Bounties (" .. n .. ")"), "tab carries the live count")

    KOS:ToggleWindow("bounties")
    assert(textOnScreen("MOST WANTED"), "banner")
    assert(textOnScreen("up for grabs"), "pool total")
    assert(textOnScreen("BOUNTY"), "payout label on each row")

    KOS:ToggleWindow("board")
    assert(textOnScreen("Me Myself"), "leaderboard still draws")`);
});

test("window: slash commands and the empty list", () => {
  const t = boot({ ui: true });
  t.slash("open");
  t.run(`assert(GoopKOSMainWindow.shown and KOS.WindowTabs.list.frame.shown)
    assert(textOnScreen("Click someone"), "empty detail help")
    assert(textOnScreen("0 enemies"))`);
  t.slash("leaderboard");
  t.run(`assert(KOS.WindowTabs.board.frame.shown)
    assert(textOnScreen("Nobody has scored this month yet"), "the season view is the default")
    assert(textOnScreen("nothing this month yet"))
    KOS.WindowTabs.board.scopes.all.scripts.OnClick(KOS.WindowTabs.board.scopes.all)
    assert(textOnScreen("Nobody has gotten anyone back yet"), "all time wording")
    assert(textOnScreen("no revenge logged yet"))`);
  t.slash("settings");
  t.run(`assert(KOS.WindowTabs.settings.frame.shown)`);
  t.slash("bounties");
  t.run(`assert(KOS.WindowTabs.bounties.frame.shown)`);
  t.slash("help");
  assert.ok(t.printed().some((l) => /\/kos open/.test(l)));
});

test("window: data changes redraw an open window", () => {
  const t = boot({ ui: true });
  t.slash("open");
  t.run(`KOS:Record("Freshly Added", "ganked", "from a test")
    assert(textOnScreen("Freshly Added"), "list updated after Record")`);
});

test("hit list: find box filters, selecting shows the detail, Got revenge logs it", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`KOS:ToggleWindow("list")
    local tab = KOS.WindowTabs.list
    assert(#tab.list.items == 3)
    tab.filter.text = "bb"; tab.filter.hooks.OnTextChanged(tab.filter)
    assert(#tab.list.items == 1 and tab.list.items[1].name == "Bbb")
    tab.filter.text = ""; tab.filter.hooks.OnTextChanged(tab.filter)
    assert(#tab.list.items == 3)

    assert(tab.revenge.off == true, "no selection, no revenge button")
    tab.list:Select(tab.list.items[1])
    assert(tab.revenge.off == false)
    assert(textOnScreen("last in Barrens"), "detail")
    assert(textOnScreen("runs with"), "detail crew")

    local before = KOS:Standing("Ccc")
    tab.revenge.scripts.OnClick(tab.revenge)
    local o, th = KOS:Standing("Ccc")
    assert(o == before + 1 and th == 3, "revenge landed on Ccc")`);
});

test("hit list: the Add form logs someone with a note, and refuses an empty name", () => {
  const t = boot({ ui: true });
  t.run(`KOS:ToggleWindow("list")
    local tab = KOS.WindowTabs.list
    tab.addBtn.scripts.OnClick(tab.addBtn)
    assert(#GoopKOSDB.incidents == 0, "empty name adds nothing")
    tab.addName.text = "  Newguy Name  "; tab.addNote.text = "camped me"
    tab.addBtn.scripts.OnClick(tab.addBtn)
    local e = GoopKOSDB.incidents[1]
    assert(e and e.name == "Newguy Name" and e.kind == "ganked" and e.note == "camped me", e and e.name)
    assert(tab.addName.text == "" and tab.addNote.text == "", "form cleared")
    assert(textOnScreen("Newguy Name"), "shows in the list straight away")`);
});

test("list scrolls with the mouse wheel and stays inside its bounds", () => {
  const t = boot({ ui: true });
  t.run(`for i = 1, 30 do KOS:Record("Enemy" .. string.format("%02d", i), "ganked") ; now = now + 10 end
    KOS:ToggleWindow("list")
    local list = KOS.WindowTabs.list.list
    assert(#list.items == 30 and list.offset == 0)
    local firstBefore = list.rows[1].item.name
    list.frame.scripts.OnMouseWheel(list.frame, -1)
    assert(list.offset == 2 and list.rows[1].item.name ~= firstBefore)
    for _ = 1, 100 do list.frame.scripts.OnMouseWheel(list.frame, -1) end
    assert(list.offset == 30 - 9, list.offset)
    for _ = 1, 100 do list.frame.scripts.OnMouseWheel(list.frame, 1) end
    assert(list.offset == 0)`);
});

test("settings: checkboxes flip the saved flags, and the effect is applied", () => {
  const t = boot({ ui: true });
  t.run(`KOS:ToggleWindow("settings")
    local checks = KOS.WindowTabs.settings.checks
    local function find(text) for _, c in ipairs(checks) do if c.label.text:find(text, 1, true) then return c end end error("no checkbox: " .. text) end

    assert(GoopKOSDB.platesOff == nil and KOS.Option("platesOff"))
    local plates = find("tag on the nameplates")
    refreshed = 0
    function KOS:RefreshNameplates() refreshed = refreshed + 1 end
    plates.scripts.OnClick(plates)
    assert(GoopKOSDB.platesOff == true and not KOS.Option("platesOff") and refreshed == 1)
    plates.scripts.OnClick(plates)
    assert(GoopKOSDB.platesOff == nil and KOS.Option("platesOff"))

    for _, text in ipairs({ "Who killed you", "Revenge?", "Chat lines", "Share my list" }) do
      local c = find(text)
      c.scripts.OnClick(c)
    end
    assert(GoopKOSDB.deathWindowOff and GoopKOSDB.revengeOff and GoopKOSDB.friendChatOff and GoopKOSDB.syncOff)`);
});

test("settings: the automatic death window follows its checkbox", () => {
  const t = boot({ ui: true });
  t.run(`C_Timer.After = function(_, fn) fn() end
    function IsInInstance() return false, "none" end
    units.target = { name = "Horde Guy", faction = "Horde" }
    fire("PLAYER_TARGET_CHANGED")

    GoopKOSDB.deathWindowOff = true
    fire("PLAYER_DEAD")
    assert(GoopKOSRecentWindow == nil or not GoopKOSRecentWindow.shown, "off: no window")

    GoopKOSDB.deathWindowOff = nil
    fire("PLAYER_DEAD")
    assert(GoopKOSRecentWindow.shown and GoopKOSRecentWindow.multi, "on: window opens")
    assert(GoopKOSRecentWindow.buttons[1].entry.name == "Horde Guy")`);
});

test("settings: the Revenge? prompt follows its checkbox", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`function IsInInstance() return false, "none" end
    units.target = { name = "Ccc", faction = "Horde", dead = true }

    GoopKOSDB.revengeOff = true
    fire("PLAYER_TARGET_CHANGED")
    assert(GoopKOSRevengePrompt == nil or not GoopKOSRevengePrompt.shown, "off: no prompt")

    GoopKOSDB.revengeOff = nil
    fire("PLAYER_TARGET_CHANGED")
    assert(GoopKOSRevengePrompt.shown, "on: prompt shows")
    assert(GoopKOSRevengePrompt.text.text:find("Ccc", 1, true) and GoopKOSRevengePrompt.text.text:find("+5", 1, true), GoopKOSRevengePrompt.text.text)`);
});

test("settings: chat lines for a friend's report follow their checkbox, the list updates either way", () => {
  const t = boot({ ui: true });
  const send = `local e = { clientId = "peer-1", name = "Peerlogged", kind = "killed_me", occurredAt = now, reportedBy = "Pal" }
    fire("CHAT_MSG_ADDON", "GOOPKOS", KOS.WireMessage("NEW", e), "CHANNEL", "Pal-Realm")`;
  t.run(send);
  assert.ok(t.printed().some((l) => /Peerlogged was added to the KOS list by Pal/.test(l)), "chatty by default");
  t.clearPrinted();
  t.run(`GoopKOSDB.friendChatOff = true
    local e = { clientId = "peer-2", name = "Quietlogged", kind = "killed_me", occurredAt = now, reportedBy = "Pal" }
    fire("CHAT_MSG_ADDON", "GOOPKOS", KOS.WireMessage("NEW", e), "CHANNEL", "Pal-Realm")
    assert(KOS.byClientId["peer-2"], "still merged")`);
  assert.ok(!t.printed().some((l) => /Quietlogged/.test(l)), "quiet when switched off");
});

test("minimap button: placed, dragged round the rim, hidden by the setting", () => {
  const t = boot({ ui: true });
  t.run(`KOS.InitMinimap()
    local b = GoopKOSMinimapButton
    assert(b and b.shown)
    b.scripts.OnDragStart(b)
    b.scripts.OnUpdate()
    assert(math.floor(GoopKOSDB.minimapAngle + 0.5) == 45, GoopKOSDB.minimapAngle)   -- cursor at (100,100) from centre (0,0)
    b.scripts.OnDragStop(b)
    assert(b.scripts.OnUpdate == nil)
    b.scripts.OnClick(b, "LeftButton")
    assert(GoopKOSMainWindow.shown)
    b.scripts.OnClick(b, "RightButton")
    assert(KOS.WindowTabs.settings.frame.shown)
    KOS:ToggleWindow("settings")   -- closes
    GoopKOSDB.minimapHidden = true
    KOS:UpdateMinimapButton()
    assert(not b.shown)`);
});

test("death window: tick several killers, log them together as one death", () => {
  const t = boot({ ui: true });
  t.run(`KOS:NewDeath()
    local n = KOS:ShowRecent("killed_me", nil, {
      { name = "Aaa", hitYou = true, at = now }, { name = "Bbb", hitYou = true, at = now }, { name = "Ccc", at = now } })
    assert(n == 3)
    local win = GoopKOSRecentWindow
    assert(win.multi and win.log.shown)
    assert(win.picked["aaa"] and win.picked["bbb"] and not win.picked["ccc"], "recap hitters start ticked")
    assert(win.log.label.text == "Log 2 killers", win.log.label.text)

    win.buttons[3].scripts.OnClick(win.buttons[3])        -- tick Ccc
    assert(win.log.label.text == "Log 3 killers")
    win.buttons[1].scripts.OnClick(win.buttons[1])        -- untick Aaa
    assert(win.log.label.text == "Log 2 killers")

    win.log.scripts.OnClick(win.log)
    assert(not win.shown)
    assert(#GoopKOSDB.incidents == 2)
    local a, b = GoopKOSDB.incidents[1], GoopKOSDB.incidents[2]
    assert(a.kind == "killed_me" and a.deathId and a.deathId == b.deathId)
    local names = { [a.name] = true, [b.name] = true }
    assert(names.Bbb and names.Ccc and not names.Aaa)`);
});

test("death window: nobody ticked logs nothing; /kos death with nobody seen says so", () => {
  const t = boot({ ui: true });
  t.run(`KOS:ShowRecent("killed_me", nil, { { name = "Aaa", at = now }, { name = "Bbb", at = now } })
    local win = GoopKOSRecentWindow
    assert(win.log.label.text == "Pick everyone who got you")
    win.log.scripts.OnClick(win.log)
    assert(#GoopKOSDB.incidents == 0 and win.shown, "still open, nothing logged")`);
  t.clearPrinted();
  t.slash("death");
  assert.ok(t.printed().some((l) => /no enemies seen yet/.test(l)), t.printed().join(" // "));
});

test("/kos recent still logs a single click, no tick boxes", () => {
  const t = boot({ ui: true });
  t.run(`KOS:ShowRecent("ganked", nil, { { name = "Aaa", at = now }, { name = "Bbb", at = now } })
    local win = GoopKOSRecentWindow
    assert(not win.multi and not win.log.shown)
    win.buttons[2].scripts.OnClick(win.buttons[2])
    assert(#GoopKOSDB.incidents == 1 and GoopKOSDB.incidents[1].name == "Bbb" and GoopKOSDB.incidents[1].deathId == nil)
    assert(not win.shown)`);
});

// ---------------------------------------------------------------------------
// The Lua scoring engine against the golden vectors the TypeScript engine
// also has to reproduce (packages/core/test/golden/engine-v1.json). If these
// fail, the addon and the website would disagree about the score.
// ---------------------------------------------------------------------------

function lit(v) {
  if (v === null || v === undefined) return "nil";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toPrecision(17);
  if (typeof v === "boolean") return String(v);
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return "{" + v.map(lit).join(",") + "}";
  return "{" + Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => `[${JSON.stringify(k)}]=${lit(x)}`).join(",") + "}";
}

const GOLDEN_LUA = `
  function summarize(a)
    local enemies = {}
    for _, e in ipairs(a.enemies) do
      enemies[e.key] = { ours = e.ours, theirs = e.theirs, threat = e.threat, hated = e.hated,
        threatTier = e.threatTier, hatedTier = e.hatedTier, onBoard = e.onBoard, boardRank = e.boardRank,
        bounty = e.bounty, lastKillAt = e.lastKillAt,
        camps = { count = e.camps.count, longestSeconds = e.camps.longestSeconds, lastAt = e.camps.lastAt } }
    end
    local board, avengers, feed = {}, {}, {}
    for i, e in ipairs(a.board) do board[i] = e.key end
    for i, x in ipairs(a.avengers) do avengers[i] = { name = x.name, kills = x.kills, points = x.points, lastAt = x.lastAt } end
    for i, f in ipairs(a.feed) do feed[i] = { target = f.target, by = f.by, at = f.at, points = f.points, bountied = f.bountied } end
    return { ours = a.ours, theirs = a.theirs, enemies = enemies, board = board, avengers = avengers, feed = feed }
  end
  -- nil if the same (numbers within 1e-9), otherwise where they differ
  function differ(actual, expected, path)
    if type(expected) == "number" then
      if type(actual) ~= "number" then return path .. ": " .. tostring(actual) .. " is not a number" end
      if math.abs(actual - expected) > 1e-9 * math.max(1, math.abs(expected)) then
        return path .. ": " .. actual .. " vs " .. expected
      end
      return nil
    end
    if type(expected) == "table" then
      if type(actual) ~= "table" then return path .. ": " .. tostring(actual) .. " is not a table" end
      for k, v in pairs(expected) do
        local d = differ(actual[k], v, path .. "." .. tostring(k))
        if d then return d end
      end
      for k in pairs(actual) do
        if expected[k] == nil then return path .. "." .. tostring(k) .. " should not exist" end
      end
      return nil
    end
    if actual ~= expected then return path .. ": " .. tostring(actual) .. " vs " .. tostring(expected) end
    return nil
  end
`;

test("Lua engine reproduces every golden vector (the addon and the site agree)", () => {
  const vectors = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "packages", "core", "test", "golden", "engine-v1.json"), "utf8"));
  const t = boot();
  t.run(GOLDEN_LUA);
  for (const v of vectors) {
    t.run(`local events = ${lit(v.events)}
      local d = differ(summarize(KOS.Engine.analyze(events, ${v.asOf})), ${lit(v.expect)}, ${JSON.stringify(v.name)})
      assert(d == nil, d)`);
  }
});

test("Lua rules are the generated copy of rules-v1.json", () => {
  const t = boot();
  const rules = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "packages", "core", "rules", "rules-v1.json"), "utf8"));
  t.run(GOLDEN_LUA);
  t.run(`local d = differ(KOS.RULES, ${lit(rules)}, "RULES"); assert(d == nil, d)`);
});

// ---------------------------------------------------------------------------
// Offense tags, hp, time dead: recording, syncing, upgrading.
// ---------------------------------------------------------------------------

test("Record keeps the offense tags, hp at first hit and time dead on the incident", () => {
  const t = boot();
  t.run(`KOS:Record("Aaa", "killed_me", nil, nil, nil, { hp = 18 }, { deathId = "Me-d1", flags = 3, dead = 1800 })
    local e = GoopKOSDB.incidents[1]
    assert(e.flags == 3 and e.hp == 18 and e.dead == 1800 and e.deathId == "Me-d1")
    KOS:Record("Bbb", "killed_me")
    local plain = GoopKOSDB.incidents[2]
    assert(plain.flags == nil and plain.hp == nil and plain.dead == nil, "nothing extra when there is nothing to say")
    KOS:Record("Ccc", "killed_me", nil, nil, nil, nil, "Me-d2")   -- the old call shape still works
    assert(GoopKOSDB.incidents[3].deathId == "Me-d2")`);
});

test("pounced and sabotage show up in the threat the addon reports", () => {
  const t = boot();
  t.run(`KOS:Record("Weakling Hunter", "killed_me", nil, nil, nil, { hp = 15 })   -- we were at 15%: +3
    now = now + 400
    KOS:Record("Quest Ruiner", "killed_me", nil, nil, nil, nil, { flags = KOS.RULES.flags.sabotage })   -- +6
    local a = KOS:EnemyInfo("Weakling Hunter"); assert(a.threat > 3.99 and a.threat < 4.01, a.threat)
    local b = KOS:EnemyInfo("Quest Ruiner"); assert(b.threat > 6.99 and b.threat < 7.01, b.threat)
    assert(b.threatTier == "Menace" and b.boardRank == 1, "7 outranks 4")`);
});

test("RecordMany gives every killer the same offense tags", () => {
  const t = boot();
  t.run(`KOS:RecordMany({ { name = "Aaa", hp = 12 }, { name = "Bbb" } }, "killed_me", nil, { flags = 1, dead = 900 })
    local a, b = GoopKOSDB.incidents[1], GoopKOSDB.incidents[2]
    assert(a.flags == 1 and b.flags == 1 and a.dead == 900 and b.dead == 900)
    assert(a.hp == 12 and b.hp == nil, "hp is per killer")
    assert(a.deathId == b.deathId)`);
});

test("camp tag amended after resurrecting: more bits and a longer time dead, never less", () => {
  const t = boot();
  t.run(`KOS:NewDeath()
    KOS:RecordMany({ { name = "Aaa" }, { name = "Bbb" } }, "killed_me", KOS:DeathId())
    local id = GoopKOSDB.incidents[1].deathId
    assert(KOS:EnemyInfo("Aaa").camps.count == 0)
    assert(KOS:AmendDeath(id, { flags = KOS.RULES.flags.camp, dead = 1500 }) == 2)
    assert(GoopKOSDB.incidents[1].flags == 1 and GoopKOSDB.incidents[1].dead == 1500)
    assert(KOS:EnemyInfo("Aaa").camps.count == 1, "the engine sees the camp straight away")
    assert(KOS:AmendDeath(id, { flags = 0, dead = 600 }) == 0, "shorter time and no new bits change nothing")
    assert(GoopKOSDB.incidents[1].dead == 1500)
    assert(KOS:AmendDeath(id, { flags = KOS.RULES.flags.sabotage }) == 2)
    assert(GoopKOSDB.incidents[1].flags == 3, "bits are only ever added")
    assert(KOS:AmendDeath("someone else's death", { flags = 1 }) == 0)`);
});

test("an amended incident is sent again so peers upgrade the copy they hold", () => {
  const t = boot();
  t.run(`sent = 0
    local real = KOS.Broadcast
    function KOS:Broadcast(e) sent = sent + 1; return real(self, e) end
    KOS:RecordMany({ { name = "Aaa" } }, "killed_me", KOS:DeathId())
    assert(sent == 1)
    KOS:AmendDeath(GoopKOSDB.incidents[1].deathId, { flags = 1, dead = 600 })
    assert(sent == 2)`);
});

test("Merge upgrades a held copy: first hp and death id win, flags gain bits, dead only grows", () => {
  const t = boot();
  t.run(`local isNew = KOS:Merge({ clientId = "m1", name = "Aaa", kind = "killed_me", occurredAt = now, reportedBy = "Pal" })
    assert(isNew == true)
    local fresh, upgraded = KOS:Merge({ clientId = "m1", name = "Aaa", kind = "killed_me", occurredAt = now, reportedBy = "Pal", flags = 1, hp = 22, dead = 900, deathId = "Pal-d1" })
    assert(fresh == false and upgraded == true)
    local held = KOS.byClientId["m1"]
    assert(held.flags == 1 and held.hp == 22 and held.dead == 900 and held.deathId == "Pal-d1")
    local _, again = KOS:Merge({ clientId = "m1", name = "Aaa", kind = "killed_me", occurredAt = now, reportedBy = "Pal", flags = 2, hp = 5, dead = 300, deathId = "Other" })
    assert(again == true and held.flags == 3, "a new bit is added")
    assert(held.hp == 22 and held.dead == 900 and held.deathId == "Pal-d1", "nothing already known is overwritten")
    local _, nothing = KOS:Merge({ clientId = "m1", name = "Aaa", kind = "killed_me", occurredAt = now, reportedBy = "Pal", flags = 1 })
    assert(nothing == false)`);
});

test("peer sync carries flags, hp and dead, and drops the extras before the entry when too long", () => {
  const t = boot();
  const sep = String.fromCharCode(9);
  t.run(`local e = { clientId = "c-1", name = "Aaa", kind = "killed_me", occurredAt = 123, reportedBy = "Me", deathId = "Me-d9", flags = 3, hp = 17, dead = 1800 }
    local back = KOS.Deserialize(KOS.WireMessage("NEW", e):match("^v1${sep}%u+${sep}(.*)$"))
    assert(back.flags == 3 and back.hp == 17 and back.dead == 1800 and back.deathId == "Me-d9")
    -- long note: the death id goes first, then hp and dead, the tags last of all
    local long = { clientId = "Some Longer Reporter Name-1000000-12", name = "Averyveryverylongname Thatgoeson", class = "ROGUE", level = 60,
      kind = "killed_me", zone = "The Barrens", occurredAt = 1000000, reportedBy = "Some Longer Reporter Name",
      deathId = "Some Longer Reporter Name-d1000000", flags = 3, hp = 17, dead = 1800 }
    long.note = string.rep("x", 60)
    local m1 = KOS.WireMessage("FULL", long)
    assert(#m1 <= 240, #m1)
    local b1 = KOS.Deserialize(m1:match("^v1${sep}%u+${sep}(.*)$"))
    assert(b1.deathId == nil and b1.flags == 3 and b1.hp == 17 and b1.dead == 1800, "only the death id was dropped")
    long.note = string.rep("x", 88)   -- 242 without the death id: hp and dead must go too (236)
    local b2 = KOS.Deserialize(KOS.WireMessage("FULL", long):match("^v1${sep}%u+${sep}(.*)$"))
    assert(b2.deathId == nil and b2.hp == nil and b2.dead == nil and b2.flags == 3, "then hp and dead, tags kept")
    long.note = string.rep("x", 95)   -- 241 even without hp and dead: only now do the tags go
    local m3 = KOS.WireMessage("FULL", long)
    local b3 = KOS.Deserialize(m3:match("^v1${sep}%u+${sep}(.*)$"))
    assert(#m3 <= 240 and b3.flags == nil, "tags only go last")`);
});

test("an older addon's nine-field message still reads, with no tags", () => {
  const t = boot();
  const sep = String.fromCharCode(9);
  t.run(`local old = KOS.Deserialize("c-2${sep}Bbb${sep}${sep}${sep}killed_me${sep}${sep}Barrens${sep}456${sep}Friend")
    assert(old.name == "Bbb" and old.flags == nil and old.hp == nil and old.dead == nil)`);
});

test("login announce sends only the last 30 days, but the scoring keeps 90", () => {
  const t = boot();
  t.run(`sentCount = 0
    GoopKOSDB.incidents = {
      { clientId = "old", name = "Old Guy", kind = "killed_me", occurredAt = now - 60 * 86400, reportedBy = "Me" },
      { clientId = "new", name = "New Guy", kind = "killed_me", occurredAt = now - 5 * 86400, reportedBy = "Me" } }
    KOS:ReindexIncidents()
    KOS:AnnounceFull()
    assert(KOS:EnemyInfo("Old Guy") ~= nil, "a 60 day old kill still counts toward their threat and score")
    assert(KOS.RetentionDays() == 90)`);
  assert.ok(t.printed().some((l) => /sharing 1 KOS entry/.test(l)), t.printed().join(" // "));
});

test("the Hit List shows threat and hated tiers, the board shows the bounty, the camp shows in the detail", () => {
  const t = boot({ ui: true });
  t.run(`KOS:Record("Camper Guy", "killed_me")
    now = now + 600
    KOS:Record("Camper Guy", "killed_me")   -- a second kill on the same person 10 minutes later: a camp
    KOS:ToggleWindow("list")
    local tab = KOS.WindowTabs.list
    assert(textOnScreen("Terror") or textOnScreen("Menace"), "threat tier shown")
    assert(textOnScreen("Disliked") or textOnScreen("Despised"), "hated tier shown")
    tab.list:Select(tab.list.items[1])
    assert(textOnScreen("camped us 1 time, longest 10m"), "camp line in the detail")
    assert(textOnScreen("Most Wanted #1"), "board place in the detail")
    KOS:ToggleWindow("bounties")
    assert(textOnScreen("#1"), "board list")`);
});

// ---------------------------------------------------------------------------
// Capture: how weak were we, the tag buttons, time dead after resurrecting.
// ---------------------------------------------------------------------------

const ENEMY_TARGETS_US = `
  function IsInInstance() return false, "none" end
  units.nameplate1 = { name = "Horde Guy", faction = "Horde" }
  units.nameplate1target = units.player      -- they are targeting us
`;

test("pounced: our health when an enemy first targets us is kept, and the first engagement wins", () => {
  const t = boot({ ui: true });
  t.run(ENEMY_TARGETS_US + `
    hpPct = 18; fire("UNIT_TARGET", "nameplate1")
    assert(KOS.EngagedHp("Horde Guy") == 18)
    hpPct = 90; now = now + 100; fire("UNIT_TARGET", "nameplate1")
    assert(KOS.EngagedHp("Horde Guy") == 18, "the first engagement stands for the whole fight")
    now = now + 600; hpPct = 55; fire("UNIT_TARGET", "nameplate1")
    assert(KOS.EngagedHp("Horde Guy") == 55, "ten quiet minutes later it is a new engagement")
    assert(KOS.EngagedHp("Nobody") == nil)`);
});

test("pounced: someone targeting someone else, or a friendly, is not an engagement", () => {
  const t = boot({ ui: true });
  t.run(`function IsInInstance() return false, "none" end
    units.nameplate1 = { name = "Horde Guy", faction = "Horde" }
    units.nameplate1target = { name = "Somebody Else", faction = "Alliance" }
    units.nameplate2 = { name = "Our Friend", faction = "Alliance" }
    units.nameplate2target = units.player
    hpPct = 10
    fire("UNIT_TARGET", "nameplate1"); fire("UNIT_TARGET", "nameplate2")
    assert(KOS.EngagedHp("Horde Guy") == nil and KOS.EngagedHp("Our Friend") == nil)`);
});

test("pounced: the killer in the death window carries our health and it lands on the incident", () => {
  const t = boot({ ui: true });
  t.run(ENEMY_TARGETS_US + `
    hpPct = 15; fire("UNIT_TARGET", "nameplate1")
    hpPct = 100
    KOS:NewDeath()
    KOS:ShowRecent("killed_me", nil, { { name = "Horde Guy", hitYou = true, at = now } })
    local win = GoopKOSRecentWindow
    assert(win.buttons[1].entry.hp == 15)
    win.log.scripts.OnClick(win.log)
    local e = GoopKOSDB.incidents[1]
    assert(e.hp == 15 and e.flags == nil)
    local info = KOS:EnemyInfo("Horde Guy")
    assert(info.threat > 3.99 and info.threat < 4.01, "1 + 3 for being at 15%: " .. info.threat)`);
});

test("death window: the two tag buttons toggle, reset for the next death, and set the flags", () => {
  const t = boot({ ui: true });
  t.run(`KOS:NewDeath()
    KOS:ShowRecent("killed_me", nil, { { name = "Aaa", hitYou = true, at = now } })
    local win = GoopKOSRecentWindow
    assert(win.tag_camp.shown and win.tag_sabotage.shown)
    win.tag_camp.scripts.OnClick(win.tag_camp)
    win.tag_sabotage.scripts.OnClick(win.tag_sabotage)
    win.tag_sabotage.scripts.OnClick(win.tag_sabotage)   -- off again
    assert(win.tags.camp == true and win.tags.sabotage == nil)
    win.log.scripts.OnClick(win.log)
    assert(GoopKOSDB.incidents[1].flags == KOS.RULES.flags.camp)
    -- the next time the window opens the tags start clear
    KOS:ShowRecent("killed_me", nil, { { name = "Bbb", hitYou = true, at = now } })
    assert(next(win.tags) == nil)
    win.tag_sabotage.scripts.OnClick(win.tag_sabotage)
    win.log.scripts.OnClick(win.log)
    assert(GoopKOSDB.incidents[2].flags == KOS.RULES.flags.sabotage)
    -- /kos recent (single click) has no tag row
    KOS:ShowRecent("ganked", nil, { { name = "Ccc", at = now } })
    assert(not win.tag_camp.shown and not win.tag_sabotage.shown)`);
});

test("camped me: the time dead is added once we are really alive, and released-as-a-ghost does not count", () => {
  const t = boot({ ui: true });
  t.run(`units.player.dead = false
    local real = KOS.Broadcast
    sent = 0
    function KOS:Broadcast(e) sent = sent + 1; return real(self, e) end
    KOS:NewDeath()
    KOS:ShowRecent("killed_me", nil, { { name = "Aaa", hitYou = true, at = now } })
    local win = GoopKOSRecentWindow
    win.tag_camp.scripts.OnClick(win.tag_camp)
    win.log.scripts.OnClick(win.log)
    local e = GoopKOSDB.incidents[1]
    assert(e.flags == 1 and e.dead == nil and sent == 1, "logged while still dead: no time yet")

    -- released as a ghost: PLAYER_ALIVE fires but we are still dead or a ghost
    now = now + 120
    units.player.dead = true
    fire("PLAYER_ALIVE")
    assert(e.dead == nil and KOS:DeadFor() == nil)

    -- truly alive 25 minutes after dying
    now = now + 1380
    units.player.dead = false
    fire("PLAYER_UNGHOST")
    assert(e.dead == 1500, e.dead)
    assert(KOS:DeadFor() == 1500)
    assert(sent == 2, "the upgraded incident is sent again")
    assert(KOS:EnemyInfo("Aaa").camps.longestSeconds == 1500, "a 25 minute camp: " .. KOS:EnemyInfo("Aaa").camps.longestSeconds)

    -- more PLAYER_ALIVE events later change nothing
    now = now + 3000
    fire("PLAYER_ALIVE")
    assert(e.dead == 1500 and sent == 2)`);
});

test("camped me: already alive when you tap the log button, so the time dead goes in straight away", () => {
  const t = boot({ ui: true });
  t.run(`units.player.dead = false
    KOS:NewDeath()
    now = now + 900
    fire("PLAYER_UNGHOST")
    assert(KOS:DeadFor() == 900)
    KOS:ShowRecent("killed_me", nil, { { name = "Aaa", hitYou = true, at = now } })
    local win = GoopKOSRecentWindow
    win.tag_camp.scripts.OnClick(win.tag_camp)
    win.log.scripts.OnClick(win.log)
    local e = GoopKOSDB.incidents[1]
    assert(e.flags == 1 and e.dead == 900, tostring(e.dead))`);
});

test("no camp tag: resurrecting records the time dead but changes no incident", () => {
  const t = boot({ ui: true });
  t.run(`units.player.dead = false
    KOS:NewDeath()
    KOS:RecordMany({ { name = "Aaa" } }, "killed_me", KOS:DeathId())
    now = now + 400
    fire("PLAYER_UNGHOST")
    assert(KOS:DeadFor() == 400 and GoopKOSDB.incidents[1].dead == nil and GoopKOSDB.incidents[1].flags == nil)`);
});

test("resurrecting forgets the engagements, so the next fight starts fresh", () => {
  const t = boot({ ui: true });
  t.run(ENEMY_TARGETS_US + `
    units.player.dead = false
    hpPct = 12; fire("UNIT_TARGET", "nameplate1")
    assert(KOS.EngagedHp("Horde Guy") == 12)
    KOS:NewDeath(); now = now + 60
    fire("PLAYER_UNGHOST")
    assert(KOS.EngagedHp("Horde Guy") == nil)`);
});

// ===================================================================
// Gold pledges (Ledger.lua)
// ===================================================================

// Helpers every ledger test uses. "sent" collects what would go on the wire.
const LEDGER_HELPERS = `
  L = KOS.Ledger
  sent = {}
  KOS.SendRaw = function(_, m) sent[#sent + 1] = m end
  -- a pledge from another player, delivered the way sync delivers it
  function peerPledge(by, n, target, amount, createdAt, expiresAt)
    local id = by .. "-p-" .. createdAt .. "-" .. n
    local m = L.Wire("PLEDGE", id, target, amount, by, createdAt, expiresAt)
    L.Receive("PLEDGE", m:match("^v1.PLEDGE.(.*)$"))
    return id
  end
  -- a revenge somebody else logged
  function theirRevenge(by, target, at)
    local e = { clientId = by .. "-r-" .. at, name = target, kind = "revenge", occurredAt = at, reportedBy = by }
    KOS:Merge(e)
    return e
  end
`;

test("ledger: amounts parse and print; junk and silly sizes are refused", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    assert(L.ParseAmount("10g") == 100000)
    assert(L.ParseAmount("5s") == 500)
    assert(L.ParseAmount("1g50s") == 15000)
    assert(L.ParseAmount("2g 5s 3c") == 20503)
    assert(L.ParseAmount("25") == 250000, "bare number is gold")
    assert(L.ParseAmount("10G") == 100000, "case does not matter")
    assert(L.ParseAmount("") == nil and L.ParseAmount("g") == nil and L.ParseAmount("10x") == nil)
    assert(L.ParseAmount("0g") == nil and L.ParseAmount("-5g") == nil)
    assert(L.ParseAmount("5g5g") == nil, "a unit twice is a typo")
    assert(L.ParseAmount("99999999g") == nil, "too many digits")
    assert(L.ParseAmount("10001g") == nil, "over the cap")
    assert(L.ParseAmount("10000g") == 100000000, "the cap itself is allowed")
    assert(L.ParseAmount(nil) == nil and L.ParseAmount(5) == nil)
    assert(L.ParseAmount("20 silver") == 2000 and L.ParseAmount("1 gold") == 10000, "words work")
    assert(L.ParseAmount("3 gold 50 silver") == 35000 and L.ParseAmount("2 Gold") == 20000)
    assert(L.ParseAmount("20s") == 2000 and L.ParseAmount("1g") == 10000)

    assert(L.Money(100000) == "10g" and L.Money(15000) == "1g 50s" and L.Money(20503) == "2g 5s 3c")
    assert(L.Money(0) == "0c" and L.Money(7) == "7c")
    assert(L.Left(30) == "<1m" and L.Left(2280) == "38m" and L.Left(7500) == "2h 5m")
    assert(L.Left(90000) == "1d 1h")`);
});

test("ledger: settlement. In-time kills settle, your own kill voids, the first kill spends it", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    local T = 5000
    local function pl(id, by, target, createdAt, expiresAt) return { id = id, by = by, target = target, amount = 100, createdAt = createdAt, expiresAt = expiresAt } end
    local function rv(id, by, target, at) return { clientId = id, kind = "revenge", name = target, occurredAt = at, reportedBy = by } end

    -- no kill: active, then expired once the time is up; standing never expires by itself
    local p1, p2 = pl("a", "Ann", "Vic", T, T + 3600), pl("b", "Ann", "Vic", T)
    local s = L.Settle({ p1, p2 }, {}, {}, T + 10)
    assert(s.a.state == "active" and s.b.state == "active")
    s = L.Settle({ p1, p2 }, {}, {}, T + 3601)
    assert(s.a.state == "expired" and s.b.state == "active", "timed expires, standing stays")

    -- somebody else gets them in time: settled, owed to the killer
    s = L.Settle({ p1 }, {}, { rv("k1", "Dre", "Vic", T + 100) }, T + 200)
    assert(s.a.state == "settled" and s.a.killer == "Dre" and s.a.killId == "k1" and s.a.at == T + 100)

    -- the pledger's own kill voids it; name case does not matter
    s = L.Settle({ p1 }, {}, { rv("k1", "ann", "vic", T + 100) }, T + 200)
    assert(s.a.state == "void")

    -- a kill before the pledge does not count; one just inside the grace does
    s = L.Settle({ p1 }, {}, { rv("k0", "Dre", "Vic", T - 500) }, T + 200)
    assert(s.a.state == "active", "older kill ignored")
    s = L.Settle({ p1 }, {}, { rv("k0", "Dre", "Vic", T - 100) }, T + 200)
    assert(s.a.state == "active", "a kill a minute and a half earlier is not ours")
    s = L.Settle({ p1 }, {}, { rv("k0", "Dre", "Vic", T - 20) }, T + 200)
    assert(s.a.state == "settled", "within the 30 second clock grace")

    -- a kill after the expiry does not count, unless inside the 2 minute grace; logged late still counts if it HAPPENED in time
    s = L.Settle({ p1 }, {}, { rv("k2", "Dre", "Vic", T + 3600 + 600) }, T + 9000)
    assert(s.a.state == "expired", "after expiry")
    s = L.Settle({ p1 }, {}, { rv("k2", "Dre", "Vic", T + 3500) }, T + 9000)
    assert(s.a.state == "settled", "happened inside the window, arrived after it ended")

    -- two revenges: the first spends the pledge, the second finds nothing
    s = L.Settle({ p1 }, {}, { rv("k9", "Eve", "Vic", T + 400), rv("k3", "Dre", "Vic", T + 100) }, T + 500)
    assert(s.a.killer == "Dre" and s.a.killId == "k3", "earliest by time wins, whatever the order")
    s = L.Settle({ p1 }, {}, { rv("kb", "Eve", "Vic", T + 100), rv("ka", "Dre", "Vic", T + 100) }, T + 500)
    assert(s.a.killId == "ka", "same second: by id, so every client agrees")

    -- withdrawn before the kill: stays withdrawn; withdrawn after the kill: the kill already settled it
    s = L.Settle({ p1 }, { a = T + 50 }, { rv("k1", "Dre", "Vic", T + 100) }, T + 200)
    assert(s.a.state == "withdrawn", "cancelled first")
    s = L.Settle({ p1 }, { a = T + 150 }, { rv("k1", "Dre", "Vic", T + 100) }, T + 200)
    assert(s.a.state == "settled", "the kill came first")
    s = L.Settle({ p1 }, { a = T + 50 }, {}, T + 60)
    assert(s.a.state == "withdrawn")

    -- other targets and non-revenge incidents do nothing
    s = L.Settle({ p1 }, {}, { rv("k1", "Dre", "Somebody Else", T + 100), { clientId = "g", kind = "ganked", name = "Vic", occurredAt = T + 100, reportedBy = "Dre" } }, T + 200)
    assert(s.a.state == "active")

    -- the same inputs in a different order give the same answer
    local inc = { rv("k1", "Dre", "Vic", T + 100), rv("k2", "Eve", "Vic", T + 90) }
    local x = L.Settle({ p1 }, {}, inc, T + 200)
    local y = L.Settle({ p1 }, {}, { inc[2], inc[1] }, T + 200)
    assert(x.a.killId == y.a.killId)`);
});

test("ledger: posting gold, replacing, withdrawing, and the checks on amounts and times", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    local p = assert(L.Post("Villain Name", 100000, 3600))
    assert(p.by == "Me Myself" and p.amount == 100000 and p.expiresAt == now + 3600)
    assert(#sent == 1 and sent[1]:find("PLEDGE", 1, true) and sent[1]:find("Villain Name", 1, true), "broadcast")
    local pool = L.PoolFor("villain name")
    assert(pool.total == 100000 and pool.count == 1 and pool.mine == 100000 and not pool.standing and pool.left == 3600)

    -- one active pledge per person per enemy: pledging again ADDS to it
    local q, before = L.Post("Villain Name", 250000, nil)
    assert(q and before == 100000, "the second value says what was already there")
    pool = L.PoolFor("Villain Name")
    assert(pool.total == 350000 and pool.count == 1 and pool.standing, "added, and until-killed beats the timer")
    assert(q.amount == 350000)
    assert(#GoopKOSDB.ledger.pledges == 2 and GoopKOSDB.ledger.cancels[p.id], "the old one is folded into the new")
    assert(sent[2]:find("PLEDGE_X", 1, true) and sent[3]:find("PLEDGE", 1, true), "cancel then pledge go out")

    -- withdraw
    assert(L.Cancel(q.id))
    assert(L.PoolFor("Villain Name") == nil)
    local ok, why = L.Cancel(q.id)
    assert(not ok and why:find("withdrawn"), "cannot withdraw twice: " .. tostring(why))
    ok, why = L.Cancel("nope")
    assert(not ok and why:find("no such"))

    -- not mine
    local id = peerPledge("Dre", 1, "Villain Name", 500, now, nil)
    ok, why = L.Cancel(id)
    assert(not ok and why:find("not your"))

    -- refused
    assert(not L.Post("", 100))
    assert(not L.Post("   ", 100))
    assert(not L.Post("X", 0) and not L.Post("X", -5) and not L.Post("X", 1.5) and not L.Post("X", 100000001))
    assert(not L.Post("X", 100, 30), "under ten minutes")
    assert(not L.Post("X", 100, 31 * 86400), "over thirty days")
    assert(L.Post("X", 100, 600), "exactly ten minutes is fine")`);
});

test("ledger: you get revenge, the others' pledges are yours; your own is void", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    peerPledge("Dre", 1, "Villain Name", 50000, now, nil)      -- 5g from Dre
    peerPledge("Eve", 1, "Villain Name", 5000, now, now + 7200) -- 50s from Eve, 2h
    L.Post("Villain Name", 100000, nil)                         -- my own 10g
    assert(L.PoolFor("Villain Name").total == 155000 and L.PoolFor("Villain Name").count == 3)
    assert(#L.Owed("me") == 0)
    now = now + 600
    KOS:Record("Villain Name", "revenge")
    local owed = L.Owed("me")
    assert(#owed == 2, "Dre and Eve owe me; my own is void, got " .. #owed)
    local total = 0
    for _, o in ipairs(owed) do total = total + o.amount; assert(o.to == "Me Myself" and not o.paid and not o.sent) end
    assert(total == 55000)
    assert(L.PoolFor("Villain Name") == nil, "the pool is spent")
    local toMe, iOwe = L.Totals()
    assert(toMe == 55000 and iOwe == 0)
    assert(L.Todo() == 2)`);
  const said = t.printed().join("\n");
  assert.match(said, /5g 50s in gold pledges on Villain Name is yours: 2 people owe you/);
  assert.match(said, /your 10g pledge on them is void/);
});

test("ledger: someone else gets them, so I owe; sent, then the killer marks paid", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    local mine = L.Post("Villain Name", 30000, nil)
    now = now + 60
    local e = theirRevenge("Dre", "Villain Name", now - 5)
    L.AfterRevenge(e)
    local owe = L.Owed("owe")
    assert(#owe == 1 and owe[1].to == "Dre" and owe[1].amount == 30000 and not owe[1].sent)
    assert(L.Totals() == 0 and select(2, L.Totals()) == 30000)

    -- the killer, not the pledger, decides it is paid
    local ok, why = L.MarkPaid(mine.id)
    assert(not ok and why:find("only the one who got the kill"), tostring(why))
    sent = {}
    assert(L.MarkSent(mine.id))
    assert(#sent == 1 and sent[1]:find("PAY", 1, true) and sent[1]:find("sent", 1, true))
    assert(L.Owed("owe")[1].sent, "now shows as sent")
    assert(L.MarkSent(mine.id) and #sent == 1, "a second tap sends nothing more")
    assert(L.Todo() == 0, "nothing left for me to do")

    -- Dre says it arrived (this is the message that counts)
    L.Receive("PAY", L.Wire("PAY", mine.id, "paid", "Dre", now + 10):match("^v1.PAY.(.*)$"))
    assert(L.Owed("owe")[1].paid, "paid")
    local _, iOwe = L.Totals()
    assert(iOwe == 0, "no longer owed")`);
  assert.match(t.printed().join("\n"), /you owe Friend|you owe the killer|you owe Dre/);
});

test("ledger: only the right person's claims count", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    local mine = L.Post("Villain Name", 30000, nil)
    now = now + 60
    theirRevenge("Dre", "Villain Name", now - 5)

    -- Mallory says Dre was paid: ignored when reading, because only Dre can say so
    L.Receive("PAY", L.Wire("PAY", mine.id, "paid", "Mallory", now):match("^v1.PAY.(.*)$"))
    assert(not L.Owed("owe")[1].paid, "a stranger's 'paid' means nothing")
    -- Mallory says I sent it: also ignored
    L.Receive("PAY", L.Wire("PAY", mine.id, "sent", "Mallory", now):match("^v1.PAY.(.*)$"))
    assert(not L.Owed("owe")[1].sent, "a stranger's 'sent' means nothing")

    -- Mallory tries to withdraw somebody else's pledge
    local id = peerPledge("Dre", 2, "Other Target", 500, now, nil)
    assert(not L.Receive("PLEDGE_X", L.Wire("PLEDGE_X", id, "Mallory", now):match("^v1.PLEDGE_X.(.*)$")))
    assert(L.PoolFor("Other Target"), "still there")
    -- the owner can
    assert(L.Receive("PLEDGE_X", L.Wire("PLEDGE_X", id, "Dre", now):match("^v1.PLEDGE_X.(.*)$")))
    assert(L.PoolFor("Other Target") == nil)`);
});

test("ledger: receiving is idempotent, validated, and old addons are not broken", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    local id = peerPledge("Dre", 1, "Villain Name", 500, now, nil)
    local body = L.Wire("PLEDGE", id, "Villain Name", 500, "Dre", now, nil):match("^v1.PLEDGE.(.*)$")
    assert(not L.Receive("PLEDGE", body), "the same pledge twice changes nothing")
    assert(#GoopKOSDB.ledger.pledges == 1)

    local function bad(...) return L.Receive("PLEDGE", L.Wire("PLEDGE", ...):match("^v1.PLEDGE.(.*)$")) end
    assert(not bad("Dre-p-1-9", "Vic", 0, "Dre", now, nil), "zero")
    assert(not bad("Dre-p-1-9", "Vic", -5, "Dre", now, nil), "negative")
    assert(not bad("Dre-p-1-9", "Vic", 1e12, "Dre", now, nil), "huge")
    assert(not bad("Dre-p-1-9", "Vic", 500, "Eve", now, nil), "the id must belong to the sender named")
    assert(not bad("Dre-p-1-9", "", 500, "Dre", now, nil), "no target")
    assert(not bad("Dre-p-1-9", "Vic", 500, "Dre", "soon", nil), "bad time")
    assert(not bad("Dre-p-1-9", "Vic", 500, "Dre", now, now - 5), "expires before it began")
    assert(not L.Receive("PLEDGE", ""), "empty")
    assert(not L.Receive("PLEDGE", nil), "nil")
    assert(not L.Receive("SOMETHING", "x"))
    assert(#GoopKOSDB.ledger.pledges == 1, "nothing junk got in")

    -- an old addon's other messages are unaffected, and ours do not reach the incident list
    assert(#GoopKOSDB.incidents == 0)`);
});

test("ledger: peers on the channel get pledges, cancels and payments; a late joiner catches up", () => {
  const t = boot({ ui: true });
  t.run(LEDGER_HELPERS);
  t.run(`
    -- Player one pledges, withdraws one, and later the whole lot is announced.
    local p = L.Post("Villain Name", 100000, 3600)
    local p2 = L.Post("Other Target", 500, nil)
    L.Cancel(p2.id)
    sent = {}
    L.AnnounceAll()
    announce = sent

    -- Now we are a different player who just logged in with nothing.
    units.player.name = "Late Joiner"
    GoopKOSDB = { incidents = {}, counter = 0 }
    KOS:ReindexIncidents()
    L.cache = nil; L.version = L.version + 1
    assert(L.PoolFor("Villain Name") == nil)

    for _, m in ipairs(announce) do fire("CHAT_MSG_ADDON", "GOOPKOS", m, "CHANNEL", "Pal-Realm") end
    local pool = L.PoolFor("Villain Name")
    assert(pool and pool.total == 100000 and pool.count == 1 and pool.people[1] == "Me Myself", "pledge arrived")
    assert(L.PoolFor("Other Target") == nil, "the withdrawn one arrived withdrawn")
    assert(#GoopKOSDB.ledger.pledges == 2)
    assert(#GoopKOSDB.incidents == 0, "pledges never become incidents")

    -- hearing it twice changes nothing
    for _, m in ipairs(announce) do fire("CHAT_MSG_ADDON", "GOOPKOS", m, "CHANNEL", "Pal-Realm") end
    assert(#GoopKOSDB.ledger.pledges == 2)

    -- a live pledge from a friend says so in chat
    printed = {}
    local m = L.Wire("PLEDGE", "Pal-p-" .. now .. "-1", "Villain Name", 50000, "Pal", now, now + 1800)
    fire("CHAT_MSG_ADDON", "GOOPKOS", m, "CHANNEL", "Pal-Realm")
    local said = table.concat(printed, "|")
    assert(said:find("Pal pledged 5g on Villain Name for 30m", 1, true), said)
    assert(L.PoolFor("Villain Name").total == 150000)

    -- our own echo is ignored by the channel handler
    units.player.name = "Pal"
    printed = {}
    fire("CHAT_MSG_ADDON", "GOOPKOS", L.Wire("PLEDGE", "Pal-p-" .. now .. "-2", "Third Target", 1, "Pal", now, nil), "CHANNEL", "Pal")
    assert(L.PoolFor("Third Target") == nil, "own messages are not re-merged")`);
});

test("ledger: a revenge heard from a friend tells the pledger they owe", () => {
  const t = boot({ ui: true });
  t.run(LEDGER_HELPERS);
  t.run(`
    L.Post("Villain Name", 30000, nil)
    now = now + 120
    printed = {}
    local e = { clientId = "Pal-r-1", name = "Villain Name", kind = "revenge", occurredAt = now, reportedBy = "Pal" }
    fire("CHAT_MSG_ADDON", "GOOPKOS", KOS.WireMessage("NEW", e), "CHANNEL", "Pal-Realm")
    local said = table.concat(printed, "|")
    assert(said:find("you owe Pal 3g for getting Villain Name", 1, true), said)
    assert(L.Owed("owe")[1].to == "Pal")`);
});

test("ledger: /kos pledge parses names, amounts and durations; /kos pledges and ledger open the window", () => {
  const t = boot({ ui: true });
  t.run(LEDGER_HELPERS);
  t.slash("pledge Villain Name 10g 1h");
  t.run(`local pool = L.PoolFor("Villain Name")
    assert(pool and pool.total == 100000 and pool.left == 3600, "one hour")`);
  t.slash("pledge Other Person 5s");
  t.run(`local pool = L.PoolFor("Other Person")
    assert(pool and pool.total == 500 and pool.standing, "no duration means until killed")`);
  t.slash("pledge Third 1g50s standing");
  t.run(`assert(L.PoolFor("Third").total == 15000 and L.PoolFor("Third").standing)`);
  t.clearPrinted();
  t.slash("pledge Nobody");
  t.slash("pledge");
  t.slash("pledge Somebody lots");
  assert.equal(t.printed().filter((l) => /usage/.test(l)).length, 3, "bad input prints how to do it");
  t.run(`assert(L.PoolFor("Somebody") == nil and L.PoolFor("Nobody") == nil)`);
  t.slash("ledger");
  t.run(`assert(GoopKOSMainWindow.shown and KOS.WindowTabs.ledger.frame.shown)`);
});

test("ledger: old pledges are tidied at load, and the help lists the new commands", () => {
  const t = boot({ ui: true });
  t.run(LEDGER_HELPERS);
  t.run(`
    local fresh = L.Post("Fresh Target", 100, nil)
    GoopKOSDB.ledger.pledges[#GoopKOSDB.ledger.pledges + 1] = { id = "Old-p-1-1", by = "Old", target = "Ancient", amount = 5, createdAt = now - 100 * 86400 }
    GoopKOSDB.ledger.cancels["Old-p-1-1"] = now - 99 * 86400
    GoopKOSDB.ledger.pays["Old-p-1-1"] = { sentAt = 1 }
    fire("ADDON_LOADED", "GoopKOS")
    assert(#GoopKOSDB.ledger.pledges == 1 and GoopKOSDB.ledger.pledges[1].id == fresh.id, "the 100 day old one is gone")
    assert(next(GoopKOSDB.ledger.cancels) == nil and next(GoopKOSDB.ledger.pays) == nil, "and so are its leftovers")`);
  t.slash("help");
  const out = t.printed().join(" | ");
  assert.match(out, /\/kos pledge Name 10g/);
  assert.match(out, /\/kos ledger/);
});

test("bounties tab: pick someone, choose gold and a time, press Pledge; it shows on the row and can be withdrawn", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`KOS:ToggleWindow("bounties")
    local tab = KOS.WindowTabs.bounties
    local L = KOS.Ledger
    assert(tab.post.off == true, "nobody picked: Pledge is greyed out")
    assert(textOnScreen("Pick someone above"), "tells you what to do")

    local aaa
    for _, p in ipairs(tab.list.items) do if p.name == "Aaa" then aaa = p end end
    tab.list:Select(aaa)
    assert(tab.post.off == false and textOnScreen("Put gold on Aaa"))
    assert(tab.withdraw.off == true, "nothing of mine to withdraw yet")

    -- 25g preset, 6 hours
    tab.presets[3].button.scripts.OnClick(tab.presets[3].button)
    tab.durations[2].button.scripts.OnClick(tab.durations[2].button)
    tab.post.scripts.OnClick(tab.post)
    local pool = L.PoolFor("Aaa")
    assert(pool and pool.total == 250000 and pool.mine == 250000 and pool.left == 6 * 3600, "pledged")
    assert(GoopKOSDB.pledgePick.amount == 250000 and GoopKOSDB.pledgePick.duration == 6 * 3600, "remembers your last choice")
    assert(textOnScreen("25g"), "the gold shows")
    assert(textOnScreen("from 1"), "on the row: how many pledged")
    assert(textOnScreen("6h 0m left"), "and how long is left")
    assert(textOnScreen("You already have 25g"), "the bar says it is yours")
    assert(textOnScreen("ADDED"), "and that more is added")
    assert(tab.withdraw.off == false)
    assert(textOnScreen("in gold"), "banner totals the gold")

    tab.withdraw.scripts.OnClick(tab.withdraw)
    assert(L.PoolFor("Aaa") == nil, "withdrawn")
    assert(tab.withdraw.off == true)`);
});

test("bounties tab: a typed amount beats the preset, a typo greys out the button, until killed means no end", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`KOS:ToggleWindow("bounties")
    local tab, L = KOS.WindowTabs.bounties, KOS.Ledger
    tab.list:Select(tab.list.items[1])
    local name = tab.list.items[1].name

    tab.custom.text = "1g50s"; tab.custom.hooks.OnTextChanged(tab.custom)
    assert(textOnScreen("= 1g 50s"), "shows what it understood")
    tab.durations[4].button.scripts.OnClick(tab.durations[4].button)
    tab.post.scripts.OnClick(tab.post)
    local pool = L.PoolFor(name)
    assert(pool and pool.total == 15000 and pool.standing, "typed amount, until killed")
    assert(textOnScreen("until killed"))
    assert(tab.custom.text == "", "the box clears after posting")

    tab.custom.text = "lots"; tab.custom.hooks.OnTextChanged(tab.custom)
    assert(tab.post.off == true, "a typo cannot be posted")
    assert(textOnScreen("NOT AN AMOUNT") and textOnScreen("try 10g, 5s or 1g 50s"))
    local before = L.PoolFor(name).total
    printed = {}
    tab.post.scripts.OnClick(tab.post)
    assert(L.PoolFor(name).total == before, "pressing it anyway changes nothing")`);
});

test("bounties tab: gold on someone nobody has scored yet still shows, and sorts by the gold", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    L = KOS.Ledger
    L.Post("Stranger Danger", 500000, nil)
    L.Post("Smaller Fish", 10000, nil)
    KOS:ToggleWindow("bounties")
    local tab = KOS.WindowTabs.bounties
    assert(#tab.list.items == 5, "three on the board plus two pledged, got " .. #tab.list.items)
    assert(tab.list.items[4].name == "Stranger Danger" and tab.list.items[5].name == "Smaller Fish", "biggest gold first after the board")
    assert(textOnScreen("PLEDGED"))
    assert(textOnScreen("50g"))`);
});

test("hit list: Pledge gold jumps to the Bounties tab with that enemy chosen", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`KOS:ToggleWindow("list")
    local list = KOS.WindowTabs.list
    assert(list.pledge.off == true, "nobody selected")
    list.list:Select(list.list.items[1])
    assert(list.pledge.off == false)
    local who = list.list.items[1].name
    list.pledge.scripts.OnClick(list.pledge)
    local tab = KOS.WindowTabs.bounties
    assert(tab.frame.shown and not list.frame.shown, "switched tabs")
    assert(tab.list:Selected() and tab.list:Selected().name == who, "and picked them")
    assert(tab.post.off == false)`);
});

test("hit list: someone not on the board can be pledged on from here", () => {
  const t = boot({ ui: true });
  t.run(`
    for i = 1, 6 do KOS:Record("Enemy" .. i, "ganked"); now = now + 700 end
    local board = {}
    for _, p in ipairs(KOS:Roster()) do if not p.onBoard then board[#board + 1] = p end end
    assert(#board >= 1, "one is off the board")
    KOS:ToggleWindow("list")
    local list = KOS.WindowTabs.list
    list.list:Select(board[1])
    list.pledge.scripts.OnClick(list.pledge)
    local tab = KOS.WindowTabs.bounties
    assert(tab.list:Selected() and tab.list:Selected().name == board[1].name, "an off-board enemy is listed on the Bounties tab")
    tab.post.scripts.OnClick(tab.post)
    assert(KOS.Ledger.PoolFor(board[1].name), "and can be pledged on")`);
});

test("ledger tab: collect and pay, with the buttons, the totals and the tab count", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    L = KOS.Ledger
    -- Dre and Eve pledged on Aaa; I get Aaa; a separate pledge of mine on Bbb gets taken by Dre
    local function peer(by, n, target, amount)
      local id = by .. "-p-" .. now .. "-" .. n
      L.Receive("PLEDGE", L.Wire("PLEDGE", id, target, amount, by, now, nil):match("^v1.PLEDGE.(.*)$"))
      return id
    end
    peer("Dre", 1, "Aaa", 50000); peer("Eve", 1, "Aaa", 5000)
    local mine = L.Post("Bbb", 30000, nil)
    now = now + 60
    KOS:Record("Aaa", "revenge")
    local d = { clientId = "Dre-r-1", name = "Bbb", kind = "revenge", occurredAt = now - 5, reportedBy = "Dre" }
    KOS:Merge(d)

    KOS:ToggleWindow("ledger")
    local tab = KOS.WindowTabs.ledger
    assert(tab.frame.shown)
    assert(#tab.owedList.items == 2 and #tab.oweList.items == 1)
    assert(textOnScreen("5g 50s"), "owed to you total")
    assert(textOnScreen("owed to you"))
    assert(textOnScreen("3g"), "you owe total")
    assert(textOnScreen("Ledger (3)"), "tab says three things need you: two to collect, one to send")

    assert(tab.paid.off == true and tab.sent.off == true, "nothing selected")
    tab.owedList:Select(tab.owedList.items[1])
    assert(tab.paid.off == false)
    local id = tab.owedList.items[1].id
    tab.paid.scripts.OnClick(tab.paid)
    assert(L.Owed("me")[#L.Owed("me")].paid, "marked paid, and paid ones sort last")
    assert(textOnScreen("paid"))
    assert(textOnScreen("Ledger (2)"), "one fewer to do")

    tab.oweList:Select(tab.oweList.items[1])
    assert(tab.sent.off == false)
    tab.sent.scripts.OnClick(tab.sent)
    assert(tab.oweList.items[1].sent and tab.sent.off == true, "sent, and cannot be sent twice")
    assert(textOnScreen("Ledger (1)"))`);
});

test("ledger tab: empty, and the explanation is there", () => {
  const t = boot({ ui: true });
  t.run(`KOS:ToggleWindow("ledger")
    assert(textOnScreen("Nothing here yet"))
    assert(textOnScreen("nobody owes you gold") and textOnScreen("you owe nobody"))
    assert(textOnScreen("mail"), "says how the gold moves")
    local tab = KOS.WindowTabs.ledger
    assert(tab.paid.off == true and tab.sent.off == true)`);
});

test("bounties tab: type any amount, press Enter, and it is pledged (20 silver, 1 gold)", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`KOS:ToggleWindow("bounties")
    local tab, L = KOS.WindowTabs.bounties, KOS.Ledger
    tab.list:Select(tab.list.items[1])
    local name = tab.list.items[1].name
    tab.custom.text = "20 silver"; tab.custom.hooks.OnTextChanged(tab.custom)
    assert(textOnScreen("= 20s"), "reads it back")
    tab.custom.scripts.OnEnterPressed(tab.custom)
    assert(L.PoolFor(name).total == 2000, "20 silver, from Enter")

    tab.custom.text = "1 gold"; tab.custom.hooks.OnTextChanged(tab.custom)
    tab.post.scripts.OnClick(tab.post)
    assert(L.PoolFor(name).total == 12000, "1 gold was ADDED to the 20 silver")`);
});

test("alerts: a Most Wanted enemy near you drops a banner once, not for others, not in instances, not when off", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local A = KOS.Alerts
    units.target = { name = "Aaa", faction = "Horde" }
    assert(A.Spotted("target") == true, "on the board")
    assert(GoopKOSToast.shown, "banner is up")
    assert(textOnScreen("MOST WANTED"), "says so")
    assert(textOnScreen("Aaa"), "and who")
    assert(textOnScreen("pts"), "and what they are worth")

    assert(A.Spotted("target") == false, "no repeat inside two minutes")
    now = now + 121
    assert(A.Spotted("target") == true, "again later")

    units.target = { name = "Nobody Known", faction = "Horde" }
    assert(A.Spotted("target") == false, "not on the list")
    units.target = { name = "Aaa", faction = "Alliance" }
    assert(A.Spotted("target") == false, "friendly players never alert")
    units.target = { name = "Aaa", faction = "Horde" }

    now = now + 500
    IsInInstance = function() return true, "pvp" end
    assert(A.Spotted("target") == false, "quiet in battlegrounds and dungeons")
    IsInInstance = function() return false, "none" end

    GoopKOSDB.alertsOff = true
    assert(A.Spotted("target") == false and KOS.Toast("x", "y") == false, "off means off")`);
});

test("alerts: banners queue and play out one after another, and the queue is capped", () => {
  const t = boot({ ui: true });
  t.run(`
    KOS.Toast("ONE", "first", "win")
    KOS.Toast("TWO", "second", "alert")
    assert(textOnScreen("ONE") and not textOnScreen("TWO"), "second waits")
    GoopKOSToast.scripts.OnUpdate(GoopKOSToast, 5)
    assert(textOnScreen("TWO"), "second shows after the first is done")
    GoopKOSToast.scripts.OnUpdate(GoopKOSToast, 5)
    assert(not GoopKOSToast.shown, "and then it goes away")

    -- ten at once: one on screen and four waiting, the rest dropped
    for i = 1, 10 do KOS.Toast("T" .. i, "x") end
    local shown = 0
    for n = 1, 12 do
      if GoopKOSToast.shown then shown = shown + 1 end
      GoopKOSToast.scripts.OnUpdate(GoopKOSToast, 5)
    end
    assert(shown == 5, "5 played, got " .. shown)`);
});

test("alerts: claiming a bounty and collecting gold raise banners, and the settings are there", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local function drain()
      local seen = {}
      for n = 1, 8 do
        if GoopKOSToast and GoopKOSToast.shown then seen[#seen + 1] = GoopKOSToast.title.text end
        if GoopKOSToast then GoopKOSToast.scripts.OnUpdate(GoopKOSToast, 5) end
      end
      return table.concat(seen, " | ")
    end
    KOS.Ledger.Receive("PLEDGE", KOS.Ledger.Wire("PLEDGE", "Dre-p-" .. now .. "-1", "Bbb", 50000, "Dre", now, nil):match("^v1.PLEDGE.(.*)$"))
    now = now + 30
    KOS:Record("Bbb", "revenge")
    local all = drain()
    assert(all:find("GOLD ON BBB", 1, true), "friend's pledge: " .. all)
    assert(all:find("BOUNTY CLAIMED", 1, true) or all:find("REVENGE", 1, true), "claim: " .. all)
    assert(all:find("GOLD PLEDGED TO YOU", 1, true), "gold: " .. all)

    KOS:ToggleWindow("settings")
    assert(textOnScreen("Pop-up banners") and textOnScreen("Sound with the banners"))`);
});

// ===================================================================
// Players by BattleTag
// ===================================================================

test("account: new entries carry my BattleTag; a client without BNGetInfo leaves it empty", () => {
  const t = boot();
  t.run(`BNGetInfo = function() return 1, "HeatMarie#1763" end
    KOS:Record("Aaa", "ganked")
    assert(GoopKOSDB.incidents[1].account == "HeatMarie#1763")
    assert(KOS.MyAccount() == "HeatMarie#1763")

    BNGetInfo = function() return 1, "no tag here" end
    assert(KOS.MyAccount() == nil, "not a BattleTag")
    BNGetInfo = function() error("boom") end
    assert(KOS.MyAccount() == nil, "a failing call is swallowed")
    BNGetInfo = nil
    now = now + 20
    KOS:Record("Bbb", "ganked")
    assert(GoopKOSDB.incidents[2].account == nil, "no BNGetInfo: no account, no crash")`);
});

test("account: travels with sync, and a copy without it is upgraded by one with it", () => {
  const t = boot();
  t.run(`local e = { clientId = "c-1", name = "Aaa", kind = "revenge", occurredAt = 123, reportedBy = "Ann", account = "Ann#1111" }
    local msg = KOS.WireMessage("NEW", e)
    local back = KOS.Deserialize(msg:match("^v1.%u+.(.*)$"))
    assert(back.account == "Ann#1111", tostring(back.account))
    -- an older addon's message has none
    assert(KOS.Deserialize("c-2\tBbb\t\t\tkilled_me\t\tBarrens\t456\tFriend").account == nil)

    -- we hold it without; a later copy brings the tag
    KOS:Merge({ clientId = "c-9", name = "Zzz", kind = "revenge", occurredAt = 5, reportedBy = "Ann" })
    local isNew, upgraded = KOS:Merge({ clientId = "c-9", name = "Zzz", kind = "revenge", occurredAt = 5, reportedBy = "Ann", account = "Ann#1111" })
    assert(isNew == false and upgraded == true and KOS.byClientId["c-9"].account == "Ann#1111")
    isNew, upgraded = KOS:Merge({ clientId = "c-9", name = "Zzz", kind = "revenge", occurredAt = 5, reportedBy = "Ann", account = "Other#2222" })
    assert(upgraded == false and KOS.byClientId["c-9"].account == "Ann#1111", "the first tag stays")`);
});

test("leaderboard by player: characters of one BattleTag add up, unknowns stay on their own", () => {
  const t = boot();
  t.run(`
    BNGetInfo = function() return 1, "Me#1000" end
    local n = 0
    local function rev(target, by, acct, at)
      n = n + 1
      table.insert(GoopKOSDB.incidents, { clientId = "r" .. n, name = target, kind = "revenge", occurredAt = at, reportedBy = by, account = acct })
    end
    local function hit(target) n = n + 1; table.insert(GoopKOSDB.incidents, { clientId = "h" .. n, name = target, kind = "killed_me", occurredAt = now - 3000, reportedBy = "X" }) end
    hit("V1"); hit("V2"); hit("V3"); hit("V4")
    rev("V1", "Ann", "Ann#1111", now - 500)       -- Ann's main
    rev("V2", "Annie", "Ann#1111", now - 400)     -- Ann's alt
    rev("V3", "Bob", "Bob#2222", now - 300)
    rev("V4", "Loner", nil, now - 200)            -- never reported with a tag
    KOS:ReindexIncidents(); KOS:BumpData()

    local chars = KOS:Leaderboard("characters")
    assert(chars.view == "characters" and #chars.rows == 4, #chars.rows)
    assert(chars.rows[1].account == "Ann#1111" or chars.rows[1].account == "Bob#2222" or chars.rows[1].account == nil)

    local lb = KOS:Leaderboard("players")
    assert(lb.view == "players")
    assert(#lb.rows == 3, "Ann and Annie are one player: " .. #lb.rows)
    local ann
    for _, r in ipairs(lb.rows) do if r.name == "Ann#1111" then ann = r end end
    assert(ann and ann.kills == 2 and ann.points == 10 and #ann.chars == 2 and ann.account == "Ann#1111")
    assert(lb.rows[1] == ann and ann.rank == 1, "two kills beat one")
    local loner
    for _, r in ipairs(lb.rows) do if r.name == "Loner" then loner = r end end
    assert(loner and loner.account == nil and loner.kills == 1, "no tag: stays a character row")
    assert(lb.me == nil, "I have logged nothing")

    -- my own characters join mine even without tags on the old entries
    KOS:Record("V5", "killed_me"); now = now + 20
    KOS:Record("V5", "revenge")
    local mine = KOS:Leaderboard("players")
    assert(mine.me and mine.me.name == "Me#1000" and mine.me.me == true and mine.myRank == mine.me.rank)

    assert(KOS:Leaderboard().view == "characters" and KOS:Leaderboard("nonsense").view == "characters", "default view")`);
});

test("leaderboard tab: Characters / Players switch, remembered, with the BattleTag shown", () => {
  const t = boot({ ui: true });
  t.run(`
    BNGetInfo = function() return 1, "Me#1000" end
    table.insert(GoopKOSDB.incidents, { clientId = "h1", name = "V1", kind = "killed_me", occurredAt = now - 900, reportedBy = "X" })
    table.insert(GoopKOSDB.incidents, { clientId = "h2", name = "V2", kind = "killed_me", occurredAt = now - 900, reportedBy = "X" })
    table.insert(GoopKOSDB.incidents, { clientId = "r1", name = "V1", kind = "revenge", occurredAt = now - 100, reportedBy = "Ann", account = "Ann#1111" })
    table.insert(GoopKOSDB.incidents, { clientId = "r2", name = "V2", kind = "revenge", occurredAt = now - 90, reportedBy = "Annie", account = "Ann#1111" })
    KOS:ReindexIncidents(); KOS:BumpData()

    KOS:ToggleWindow("board")
    local tab = KOS.WindowTabs.board
    assert(#tab.list.items == 2 and textOnScreen("AVENGER"), "characters by default")
    assert(not textOnScreen("Ann#1111"))

    tab.views.players.scripts.OnClick(tab.views.players)
    assert(GoopKOSDB.boardView == "players", "remembered")
    assert(#tab.list.items == 1 and tab.list.items[1].name == "Ann#1111")
    assert(textOnScreen("Ann#1111") and textOnScreen("PLAYER (BATTLETAG)"))
    assert(textOnScreen("Ann, Annie") or textOnScreen("Annie, Ann"), "characters listed behind the tag")
    assert(textOnScreen("10") and textOnScreen("pts"), "points added up")
    assert(textOnScreen("20 kills") == nil)

    tab.views.characters.scripts.OnClick(tab.views.characters)
    assert(#tab.list.items == 2 and GoopKOSDB.boardView == "characters")
    assert(textOnScreen("AVENGER"))`);
});

test("leaderboard tab: untagged players show by character with a hint", () => {
  const t = boot({ ui: true });
  t.run(`
    table.insert(GoopKOSDB.incidents, { clientId = "h1", name = "V1", kind = "killed_me", occurredAt = now - 900, reportedBy = "X" })
    table.insert(GoopKOSDB.incidents, { clientId = "r1", name = "V1", kind = "revenge", occurredAt = now - 100, reportedBy = "Oldtimer" })
    KOS:ReindexIncidents(); KOS:BumpData()
    GoopKOSDB.boardView = "players"
    KOS:ToggleWindow("board")
    assert(KOS.WindowTabs.board.list.items[1].name == "Oldtimer")
    assert(textOnScreen("no BattleTag on record"), "explains why")`);
});

// ===================================================================
// Seasons, ranks, and who-is-who announcements
// ===================================================================

const utc = (y, mo, d, h = 0, mi = 0) => Math.floor(Date.UTC(y, mo - 1, d, h, mi) / 1000);

test("season: calendar months in UTC, Season 1 is December 2026, year and leap boundaries are right", () => {
  const t = boot();
  const cases = [
    [utc(2026, 12, 1), "2026-12", 1, utc(2026, 12, 1), utc(2027, 1, 1)],
    [utc(2026, 12, 31, 23, 59), "2026-12", 1, utc(2026, 12, 1), utc(2027, 1, 1)],
    [utc(2027, 1, 1), "2027-01", 2, utc(2027, 1, 1), utc(2027, 2, 1)],
    [utc(2028, 2, 29, 12), "2028-02", 15, utc(2028, 2, 1), utc(2028, 3, 1)],   // a leap year
    [utc(2027, 2, 28, 23), "2027-02", 3, utc(2027, 2, 1), utc(2027, 3, 1)],
    [utc(2027, 12, 15), "2027-12", 13, utc(2027, 12, 1), utc(2028, 1, 1)],
    [utc(2026, 6, 10), "2026-06", 1, utc(2026, 6, 1), utc(2026, 7, 1)],         // before Season 1: clamped, never zero or negative
    [0, "1970-01", 1, 0, utc(1970, 2, 1)],
  ];
  for (const [now, id, number, start, end] of cases) {
    t.run(`local s = KOS.Season.Current(${now})
      assert(s.id == "${id}" and s.number == ${number} and s.startsAt == ${start} and s.endsAt == ${end},
        "${id}: " .. s.id .. " " .. s.number .. " " .. s.startsAt .. " " .. s.endsAt)
      assert(s.label == s.month .. " " .. string.sub(s.id, 1, 4), s.label)`);
  }
  t.run(`local s = KOS.Season.Current(${utc(2026, 12, 1)})
    assert(s.month == "December" and s.label == "December 2026")
    assert(KOS.Season.TimeLeft(s, ${utc(2026, 12, 22, 20)}) == "9d 4h left", KOS.Season.TimeLeft(s, ${utc(2026, 12, 22, 20)}))
    assert(KOS.Season.TimeLeft(s, ${utc(2026, 12, 31, 19, 20)}) == "4h 40m left")
    assert(KOS.Season.TimeLeft(s, ${utc(2026, 12, 31, 23, 50)}) == "10m left")
    assert(KOS.Season.TimeLeft(s, ${utc(2027, 2, 1)}) == "0m left", "never negative")`);
});

test("rank ladder: thresholds, progress to the next, and the top", () => {
  const t = boot();
  t.run(`
    local R = KOS.Season.Rank
    local function at(p) local tier, idx, nxt, prog, need = R(p); return tier.name, idx, nxt and nxt.name, prog, need end
    local n, i, nx, pr, need = at(0)
    assert(n == "Recruit" and i == 1 and nx == "Scrapper" and pr == 0 and need == 10)
    n, i, nx, pr, need = at(9.5); assert(n == "Recruit" and need == 0.5)
    n, i, nx, pr, need = at(10); assert(n == "Scrapper" and i == 2 and pr == 0 and need == 20)
    n, i, nx, pr, need = at(20); assert(n == "Scrapper" and pr == 0.5 and need == 10)
    assert((at(30)) == "Hunter" and (at(75)) == "Bounty Hunter" and (at(150)) == "Nemesis")
    n, i, nx, pr, need = at(300); assert(n == "Legend" and nx == nil and pr == 1 and need == 0)
    assert((at(99999)) == "Legend")
    assert((at(-5)) == "Recruit" and (at(nil)) == "Recruit" and (at("x")) == "Recruit", "junk is zero")
    for k, r in ipairs(KOS.Season.RANKS) do
      assert(r.hex and r.rgb and (k == 1 or r.min > KOS.Season.RANKS[k - 1].min), "ladder ascends")
    end`);
});

test("leaderboard scope: this season only counts kills since the month began; all time counts everything held", () => {
  const t = boot();
  const startOfSeason = utc(2026, 12, 1);
  t.run(`
    now = ${utc(2026, 12, 10)}
    local n = 0
    local function hit(v, at) n = n + 1; table.insert(GoopKOSDB.incidents, { clientId = "h" .. n, name = v, kind = "killed_me", occurredAt = at, reportedBy = "X" }) end
    local function rev(v, by, at) n = n + 1; table.insert(GoopKOSDB.incidents, { clientId = "r" .. n, name = v, kind = "revenge", occurredAt = at, reportedBy = by }) end
    hit("V1", ${startOfSeason} - 5 * 86400); hit("V2", ${startOfSeason} - 5 * 86400); hit("V3", ${startOfSeason} + 86400)
    rev("V1", "Ann", ${startOfSeason} - 3 * 86400)      -- November: not this season
    rev("V2", "Ann", ${startOfSeason} - 3 * 86400 + 60) -- November
    rev("V3", "Bob", ${startOfSeason} + 2 * 86400)      -- December
    KOS:ReindexIncidents(); KOS:BumpData()

    local all = KOS:Leaderboard("characters", "all")
    assert(all.scope == "all" and #all.rows == 2 and all.rows[1].name == "Ann" and all.rows[1].kills == 2, "Ann leads all time")
    local season = KOS:Leaderboard("characters", "season")
    assert(season.scope == "season" and season.season.id == "2026-12")
    assert(#season.rows == 1 and season.rows[1].name == "Bob" and season.rows[1].kills == 1, "only Bob scored this month")
    assert(season.rows[1].tier.name == "Recruit", "5 points is still a Recruit")
    assert(KOS:Leaderboard().scope == "all" and KOS:Leaderboard("players", "nonsense").scope == "all", "default is all time")

    -- the season ticks over: December's points are gone, November's are even further
    now = ${utc(2027, 1, 2)}
    assert(#KOS:Leaderboard("characters", "season").rows == 0, "a new month starts at zero")`);
});

test("rank up: the first look only records where you stand; climbing fires one banner, not repeats", () => {
  const t = boot({ ui: true });
  t.run(`
    now = ${utc(2026, 12, 10)}
    local n = 0
    for i = 1, 8 do n = n + 1; table.insert(GoopKOSDB.incidents, { clientId = "h" .. n, name = "V" .. i, kind = "killed_me", occurredAt = now - 86400, reportedBy = "X" }) end
    KOS:ReindexIncidents(); KOS:BumpData()
    local S = KOS.Season

    assert(S.CheckRankUp() == false, "first look: baseline only")
    assert(GoopKOSDB.rankSeen.season == "2026-12" and GoopKOSDB.rankSeen.rank == 1)

    local function banners()
      local seen = {}
      for k = 1, 10 do
        if GoopKOSToast and GoopKOSToast.shown then seen[#seen + 1] = GoopKOSToast.title.text end
        if GoopKOSToast then GoopKOSToast.scripts.OnUpdate(GoopKOSToast, 5) end
      end
      return table.concat(seen, " | ")
    end
    banners()

    KOS:Record("V1", "revenge"); now = now + 20      -- +5: still a Recruit
    assert(not banners():find("RANK UP", 1, true), "no rank yet")
    KOS:Record("V2", "revenge"); now = now + 20      -- +5 more: 10 points, a Scrapper
    local b = banners()
    assert(b:find("RANK UP: SCRAPPER", 1, true), b)
    assert(GoopKOSDB.rankSeen.rank == 2)
    assert(S.CheckRankUp() == false, "asking again says nothing more")
    assert(table.concat(printed, "|"):find("rank up! You are now a Scrapper", 1, true), "and a chat line")

    -- a new season starts over, silently
    now = ${utc(2027, 1, 3)}
    assert(S.CheckRankUp() == false and GoopKOSDB.rankSeen.season == "2027-01" and GoopKOSDB.rankSeen.rank == 1)`);
});

test("leaderboard tab: season banner, countdown, your rank and progress; scope switch is remembered", () => {
  const t = boot({ ui: true });
  t.run(`
    now = ${utc(2026, 12, 10)}
    table.insert(GoopKOSDB.incidents, { clientId = "h1", name = "V1", kind = "killed_me", occurredAt = now - 5 * 86400, reportedBy = "X" })
    table.insert(GoopKOSDB.incidents, { clientId = "h2", name = "V2", kind = "killed_me", occurredAt = now - 40 * 86400, reportedBy = "X" })
    table.insert(GoopKOSDB.incidents, { clientId = "r1", name = "V1", kind = "revenge", occurredAt = now - 86400, reportedBy = "Me Myself" })
    table.insert(GoopKOSDB.incidents, { clientId = "r2", name = "V2", kind = "revenge", occurredAt = now - 35 * 86400, reportedBy = "Me Myself" })
    KOS:ReindexIncidents(); KOS:BumpData()

    KOS:ToggleWindow("board")
    local tab = KOS.WindowTabs.board
    assert(textOnScreen("DECEMBER 2026"), "banner")
    assert(textOnScreen("left"), "countdown")
    assert(textOnScreen("Recruit"), "your rank")
    assert(textOnScreen("5 to ") and textOnScreen("Scrapper"), "and the road to the next")
    assert(textOnScreen("5 pts / 10"), "the bar says where you are and where the next rank starts")
    assert(tab.list.items[1].kills == 1 and tab.list.items[1].me, "season view: only this month's kill")

    tab.scopes.all.scripts.OnClick(tab.scopes.all)
    assert(GoopKOSDB.boardScope == "all" and tab.list.items[1].kills == 2, "all time counts both")
    assert(textOnScreen("all kills held, 90 days"))
    tab.scopes.season.scripts.OnClick(tab.scopes.season)
    assert(GoopKOSDB.boardScope == "season" and tab.list.items[1].kills == 1)

    assert(textOnScreen("RANK") and textOnScreen("Recruit"), "rank column")
    -- the header strip shows the rank too, on every tab
    KOS:ToggleWindow("list")
    assert(textOnScreen("Recruit"), "header strip: rank")`);
});

test("leaderboard tab: nothing scored this season says so, and the Players hint stays", () => {
  const t = boot({ ui: true });
  t.run(`KOS:ToggleWindow("board")
    assert(textOnScreen("Nobody has scored this month yet"))
    assert(textOnScreen("nothing this month yet"))
    assert(textOnScreen(string.upper(KOS.Season.Current(now).label)), "the month is named")`);
});

test("who is who: a player's login announcement groups their OLDER kills too, first claim stands", () => {
  const t = boot({ ui: true });
  t.run(`
    local n = 0
    for i = 1, 2 do n = n + 1; table.insert(GoopKOSDB.incidents, { clientId = "h" .. n, name = "V" .. i, kind = "killed_me", occurredAt = now - 900, reportedBy = "X" }) end
    -- two characters of one player, from before anyone stamped tags
    table.insert(GoopKOSDB.incidents, { clientId = "r1", name = "V1", kind = "revenge", occurredAt = now - 100, reportedBy = "Ann" })
    table.insert(GoopKOSDB.incidents, { clientId = "r2", name = "V2", kind = "revenge", occurredAt = now - 90, reportedBy = "Annie" })
    KOS:ReindexIncidents(); KOS:BumpData()
    assert(#KOS:Leaderboard("players", "all").rows == 2, "no tags known: two rows")

    -- Ann's addon announces herself; her alt does too
    fire("CHAT_MSG_ADDON", "GOOPKOS", "v1" .. string.char(9) .. "ID" .. string.char(9) .. "Ann" .. string.char(9) .. "Ann#1111", "CHANNEL", "Ann-Realm")
    fire("CHAT_MSG_ADDON", "GOOPKOS", "v1" .. string.char(9) .. "ID" .. string.char(9) .. "Annie" .. string.char(9) .. "Ann#1111", "CHANNEL", "Annie-Realm")
    local lb = KOS:Leaderboard("players", "all")
    assert(#lb.rows == 1 and lb.rows[1].name == "Ann#1111" and lb.rows[1].kills == 2 and #lb.rows[1].chars == 2, "one player now, older kills included")
    assert(GoopKOSDB.accounts["ann"].account == "Ann#1111", "remembered")

    -- a second, different claim for the same character does not take over
    assert(KOS:LearnAccount("Ann", "Mallory#9999") == false)
    assert(KOS:AccountMap()["ann"] == "Ann#1111")

    -- junk is refused
    assert(KOS:LearnAccount("Zed", "not a tag") == false and KOS:LearnAccount("", "Z#1234") == false and KOS:LearnAccount(nil, "Z#1234") == false)
    assert(KOS:LearnAccount(string.rep("x", 61), "Z#1234") == false)
    assert(GoopKOSDB.accounts["zed"] == nil)`);
});

test("who is who: we announce ourselves at login, and tell late joiners everyone we know", () => {
  const t = boot({ ui: true });
  t.run(`
    BNGetInfo = function() return 1, "Me#1000" end
    sent = {}
    C_ChatInfo = { SendAddonMessage = function(_, msg) sent[#sent + 1] = msg end, RegisterAddonMessagePrefix = function() end }
    function GetChannelName() return 7 end
    C_Timer = { After = function(_, fn) fn() end }   -- no waiting: send at once

    KOS:LearnAccount("Ann", "Ann#1111")
    KOS:AnnounceIdentity()
    local tab = string.char(9)
    assert(sent[1] == "v1" .. tab .. "ID" .. tab .. "Me Myself" .. tab .. "Me#1000", tostring(sent[1]))
    assert(GoopKOSDB.accounts["me myself"].account == "Me#1000", "we know ourselves")

    sent = {}
    KOS:AnnounceFull()
    local ids = {}
    for _, m in ipairs(sent) do
      local name, acct = m:match("^v1" .. tab .. "ID" .. tab .. "(.-)" .. tab .. "(.*)$")
      if name then ids[name] = acct end
    end
    assert(ids["Ann"] == "Ann#1111" and ids["Me Myself"] == "Me#1000", "a late joiner hears everyone we know")

    -- no BattleTag, no announcement
    sent = {}
    BNGetInfo = nil
    KOS:AnnounceIdentity()
    assert(#sent == 0)

    -- sync off: nothing goes out either way
    BNGetInfo = function() return 1, "Me#1000" end
    GoopKOSDB.accounts = {}
    KOS:AnnounceIdentity()
    assert(GoopKOSDB.accounts["me myself"], "still learned locally")`);
});

test("login: the identity is announced once the BattleTag is ready, and retried a few times until then", () => {
  const t = boot({ ui: true });
  t.run(`
    sent = {}
    C_ChatInfo = { SendAddonMessage = function(_, msg) sent[#sent + 1] = msg end }
    function GetChannelName() return 7 end

    -- No tag yet: nothing is sent and one retry is waiting.
    local retries = {}
    C_Timer = { After = function(secs, fn) if secs == 5 then retries[#retries + 1] = fn end end }
    BNGetInfo = nil
    KOS:AnnounceIdentityRetry()
    assert(#sent == 0 and #retries == 1, "waits for the tag")

    -- The tag arrives: the retry announces it and does not schedule another.
    BNGetInfo = function() return 1, "Me#1000" end
    table.remove(retries, 1)()
    assert(#retries == 0, "done once announced")
    assert(sent[1] and sent[1]:find("Me#1000", 1, true), tostring(sent[1]))

    -- A client that never has a tag gives up after a handful of tries.
    sent, BNGetInfo = {}, nil
    local asked = 0
    C_Timer = { After = function(secs, fn) if secs == 5 then asked = asked + 1; fn() end end }
    KOS:AnnounceIdentityRetry()
    assert(asked == 6, "tried " .. asked .. " times")
    assert(#sent == 0)`);
});

test("sync: entries from friends that are not real are dropped; impossible numbers are cleared, the rest kept", () => {
  const t = boot({ ui: true });
  t.run(`
    local function peer(e)
      fire("CHAT_MSG_ADDON", "GOOPKOS", KOS.WireMessage("NEW", e), "CHANNEL", "Pal-Realm")
    end
    local base = { name = "Zzz", kind = "killed_me", occurredAt = now, reportedBy = "Pal" }
    local function with(id, extra)
      local e = { clientId = id }
      for k, v in pairs(base) do e[k] = v end
      for k, v in pairs(extra) do e[k] = v end
      return e
    end

    -- Not a real kind, or a time a day or more in the future: dropped.
    peer(with("bad-kind", { kind = "bogus" }))
    peer(with("bad-future", { occurredAt = now + 90000 }))
    assert(not KOS.byClientId["bad-kind"], "unknown kind dropped")
    assert(not KOS.byClientId["bad-future"], "future time dropped")

    -- Numbers outside their range are cleared, like the website does; the kill stays.
    peer(with("odd-numbers", { flags = 999, hp = 500, dead = 999999, level = 500 }))
    local e = KOS.byClientId["odd-numbers"]
    assert(e, "the kill itself is kept")
    assert(e.flags == nil and e.hp == nil and e.dead == nil and e.level == nil, "impossible numbers cleared")

    -- Sane numbers pass through untouched.
    peer(with("good", { flags = 1, hp = 20, dead = 600, level = 60 }))
    local g = KOS.byClientId["good"]
    assert(g and g.flags == 1 and g.hp == 20 and g.dead == 600 and g.level == 60, "sane entry unchanged")`);
});

// ---------------------------------------------------------------------------
// The hunt: a commitment
// ---------------------------------------------------------------------------

test("hunt: compass points the right way", () => {
  const t = boot({ ui: true });
  t.run(`
    local H = KOS.Hunt
    assert(H.Compass(0.5, 0.5, 0.5, 0.2) == "N", "up the map is north")
    assert(H.Compass(0.5, 0.5, 0.8, 0.5) == "E")
    assert(H.Compass(0.5, 0.5, 0.5, 0.8) == "S")
    assert(H.Compass(0.5, 0.5, 0.2, 0.5) == "W")
    assert(H.Compass(0.5, 0.5, 0.7, 0.3) == "NE")
    local _, far = H.Compass(0.1, 0.1, 0.9, 0.9)
    local _, close = H.Compass(0.5, 0.5, 0.55, 0.5)
    assert(far == "far" and close == "close")
    assert(H.Compass(0.5, 0.5, 0.505, 0.5) == "HERE")`);
});

test("hunt: commit, tell the crew, one at a time, only people on the list, give up, expire", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local H = KOS.Hunt
    sent = {}
    function KOS:SendRaw(msg) sent[#sent + 1] = msg end
    assert(H.Mine() == nil)
    local ok, why = H.Commit("Nobody Known")
    assert(ok == false and why:find("not on"))
    ok = H.Commit("Zzz")
    assert(ok == false, "revenge-only names are not on the list")

    assert(H.Commit("Aaa") == true)
    assert(H.Mine().target == "Aaa")
    assert(#sent == 1 and sent[1]:find("^v1\tHUNT\tMe Myself\tAaa\t"), sent[1])
    assert(textOnScreen("HUNT STARTED"))
    ok, why = H.Commit("Aaa")
    assert(ok == false and why:find("already"))

    assert(H.Commit("Bbb") == true and H.Mine().target == "Bbb", "a new hunt replaces the old one")
    assert(H.HuntedBy("Aaa") == nil and H.HuntedBy("Bbb"))

    assert(H.Stop() == true and H.Mine() == nil)
    assert(sent[#sent]:find("^v1\tHUNT\tMe Myself\t\t"), "give-up is announced")
    assert(H.Stop() == false)

    H.Commit("Ccc")
    now = now + 2 * 3600 + 5
    assert(H.Mine() == nil, "a hunt runs out after two hours")`);
});

test("hunt: a friend's hunt shows up, is validated, and ends when they stop", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local H = KOS.Hunt
    local exp = now + 7000
    assert(H.ReceiveHunt("Ann\tCcc\t" .. now .. "\t" .. exp, "Ann") == true)
    assert(H.HuntedBy("Ccc").hunter == "Ann" and not H.HuntedBy("Ccc").mine)
    assert(textOnScreen("Ann is hunting Ccc"))
    assert(H.ReceiveHunt("Ann\tCcc\t" .. now .. "\t" .. exp, "Ann") == false, "the same hunt again changes nothing")

    assert(H.ReceiveHunt("Bob\tNobody Known\t" .. now .. "\t" .. exp, "Bob") == false, "not on our list")
    assert(H.ReceiveHunt("Bob\tAaa\t" .. now .. "\t" .. (now + 99999), "Bob") == false, "absurd length")
    assert(H.ReceiveHunt("Bob\tAaa\t" .. now .. "\t" .. (now - 5), "Bob") == false, "already over")
    assert(H.ReceiveHunt("Bob\tAaa\tx\ty", "Bob") == false and H.ReceiveHunt("", "Bob") == false)
    assert(H.ReceiveHunt("Me Myself\tAaa\t" .. now .. "\t" .. exp, "x") == false, "nobody hunts for me")

    assert(H.ReceiveHunt("Ann\t\t\t", "Ann") == true and H.HuntedBy("Ccc") == nil, "empty target = stopped")`);
});

test("hunt: sightings only count for hunted people, only while fresh, and ping the hunter", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local H = KOS.Hunt
    sent = {}
    function KOS:SendRaw(msg) sent[#sent + 1] = msg end
    units.target = { name = "Aaa", faction = "Horde" }
    assert(H.Seen("target") == false, "nobody hunts Aaa: nothing is recorded")
    assert(H.Fresh("Aaa") == nil)

    H.Commit("Aaa"); sent = {}
    KOS.Alerts.Next()   -- let the "HUNT STARTED" banner go
    assert(H.Seen("target") == true)
    assert(H.Fresh("Aaa").zone == "Barrens")
    assert(#sent == 1 and sent[1]:find("^v1\tSEEN\tAaa\tBarrens\t"), "the crew is told")
    assert(textOnScreen("YOUR TARGET"))

    units.target = { name = "Aaa", faction = "Alliance" }
    assert(H.Seen("target") == false, "friendly player")
    units.target = { name = "Aaa", faction = "Horde" }
    IsInInstance = function() return true, "pvp" end
    assert(H.Seen("target") == false, "quiet in battlegrounds")
    IsInInstance = function() return false, "none" end

    now = now + 121
    assert(H.Fresh("Aaa") == nil, "a trail goes cold: it is just gone")

    -- a friend sees my target
    KOS.Alerts.Next()
    assert(H.Receive("Aaa\tDurotar\t" .. now .. "\t\t\t", "Ann") == true)
    assert(H.Fresh("Aaa").zone == "Durotar" and textOnScreen("seen by Ann"))
    assert(H.Receive("Aaa\tX\t" .. (now - 500) .. "\t\t\t", "Ann") == false, "stale")
    assert(H.Receive("Bbb\tX\t" .. now .. "\t\t\t", "Ann") == false, "nobody hunts Bbb")
    assert(H.Receive("Aaa\tX\tjunk\t\t\t", "Ann") == false)`);
});

test("hunt: the tracker exists only while somebody hunts, shows live status and direction", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local H = KOS.Hunt
    C_Map = {
      GetBestMapForUnit = function() return 12 end,
      GetPlayerMapPosition = function() return { GetXY = function() return 0.5, 0.5 end } end,
    }
    H.Refresh()
    assert(GoopKOSHunt == nil or GoopKOSHunt.shown == false, "no hunt, no tracker")

    H.Commit("Ccc")
    assert(GoopKOSHunt.shown and textOnScreen("THE HUNT") and textOnScreen("no sign of them"))
    now = now + 300
    H.Refresh()
    assert(textOnScreen("hunting 5m"))

    H.Receive("Ccc\tDurotar\t" .. now .. "\t12\t500\t400", "Ann")
    local row = H.Rows()[1]
    assert(row.mine and row.live and row.where == "N, near", tostring(row.where))
    H.Refresh()
    assert(textOnScreen("SPOTTED") and textOnScreen("Durotar") and textOnScreen("N, near"))

    H.ReceiveHunt("Ann\tBbb\t" .. now .. "\t" .. (now + 3000), "Ann")
    local rows = H.Rows()
    assert(#rows == 2 and rows[1].mine and rows[2].hunter == "Ann", "mine first, then friends")

    IsInInstance = function() return true, "pvp" end
    H.Refresh()
    assert(GoopKOSHunt.shown == false, "hidden in battlegrounds")
    IsInInstance = function() return false, "none" end
    H.Refresh()
    assert(GoopKOSHunt.shown == true)
    assert(H.ToggleTracker() == false and GoopKOSHunt.shown == false, "tracker off, hunt still on")
    assert(H.Mine() ~= nil)
    assert(H.ToggleTracker() == true and GoopKOSHunt.shown == true)
    H.Stop()
    assert(GoopKOSHunt.shown == true, "a friend is still hunting")`);
});

test("hunt: a kill on the target ends the hunt, with the right banner", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local H = KOS.Hunt
    H.Commit("Ccc")
    H.ReceiveHunt("Ann\tCcc\t" .. now .. "\t" .. (now + 3000), "Ann")
    now = now + 600
    KOS:Record("Ccc", "revenge")
    assert(H.Mine() == nil and H.HuntedBy("Ccc") == nil, "both hunts on them are over")

    H.Commit("Bbb")
    KOS.Alerts.Next(); KOS.Alerts.Next(); KOS.Alerts.Next(); KOS.Alerts.Next(); KOS.Alerts.Next()
    H.AfterRevenge({ name = "Bbb", reportedBy = "Friend" })
    assert(H.Mine() == nil, "a friend's kill ends my hunt too")
    assert(textOnScreen("Friend got Bbb"), "and says who")`);
});

test("hunt: /kos hunt commits to your target or a name, stops, and hides the tracker; the Hit List button follows", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`units.target = { name = "Aaa", faction = "Horde" }`);
  t.slash("hunt");
  t.run(`assert(KOS.Hunt.Mine().target == "Aaa")`);
  t.slash("hunt Bbb");
  t.run(`assert(KOS.Hunt.Mine().target == "Bbb")`);
  t.clearPrinted();
  t.slash("hunt Nobody Known");
  assert(t.printed().some((l) => /not on the KOS list/.test(l)), t.printed().join("|"));
  t.run(`units.target = nil`);
  t.clearPrinted();
  t.slash("hunt");
  assert(t.printed().some((l) => /hunting Bbb/.test(l)), t.printed().join("|"));
  t.slash("hunt hide");
  t.run(`assert(GoopKOSDB.huntOff == true and KOS.Hunt.Mine() ~= nil)`);
  t.slash("hunt show");
  t.slash("hunt stop");
  t.run(`assert(KOS.Hunt.Mine() == nil)`);
  t.clearPrinted();
  t.slash("help");
  assert(t.printed().some((l) => l.includes("/kos hunt")));

  t.run(`
    KOS:ToggleWindow("list")
    local tab = KOS.WindowTabs.list
    tab.list:Select(tab.list.items[1])
    local name = tab.list.items[1].name
    assert(tab.hunt.label.text == "Hunt")
    tab.hunt.scripts.OnClick(tab.hunt)
    assert(KOS.Hunt.Mine().target == name, "the button commits")
    tab:RefreshDetail()
    assert(tab.hunt.label.text == "Give up")
    tab.hunt.scripts.OnClick(tab.hunt)
    assert(KOS.Hunt.Mine() == nil, "and gives up")`);
});

test("hunt tab: pick a target from the list, see the card, crew hunts, give up; the tab shows (on)", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    KOS:ToggleWindow("hunt")
    local tab = KOS.WindowTabs.hunt
    assert(tab.frame.shown, "the Hunt tab opens")
    assert(textOnScreen("You are not hunting anyone"))
    assert(#tab.list.items == 3 and tab.list.items[1].onBoard, "the roster, Most Wanted first")

    tab.list:Select(tab.list.items[1])
    local name = tab.list.items[1].name
    tab.go.scripts.OnClick(tab.go)
    assert(KOS.Hunt.Mine().target == name, "the button commits")
    assert(textOnScreen("HUNTING") and textOnScreen("No sign of them yet"))
    assert(tab.button.label.text:find("on"), tab.button.label.text)
    assert(textOnScreen("you are on it"))

    KOS.Hunt.ReceiveHunt("Ann\\tBbb\\t" .. now .. "\\t" .. (now + 3000), "Ann")
    tab:Refresh()
    assert(textOnScreen("Crew hunts") and textOnScreen("Ann"))
    assert(textOnScreen("Ann is on it"))

    now = now + 60
    KOS.Hunt.Receive(name .. "\\tDurotar\\t" .. now .. "\\t\\t\\t", "Ann")
    tab:RefreshCard()
    assert(textOnScreen("SPOTTED") and textOnScreen("Durotar"))

    tab.stop.scripts.OnClick(tab.stop)
    assert(KOS.Hunt.Mine() == nil and textOnScreen("You are not hunting anyone"))`);
});

test("death window: several killers who are already on the list, with the main window open, all log", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    KOS:ToggleWindow("list")
    KOS:NewDeath()
    KOS:ShowRecent("killed_me", nil, { { name = "Aaa", hitYou = true, at = now }, { name = "Bbb", hitYou = true, at = now }, { name = "Ccc", hitYou = true, at = now } })
    local win = GoopKOSRecentWindow
    assert(win.log.label.text == "Log 3 killers", win.log.label.text)
    local before = #GoopKOSDB.incidents
    win.tag_camp.scripts.OnClick(win.tag_camp)
    win.log.scripts.OnClick(win.log)
    assert(#GoopKOSDB.incidents == before + 3, "logged " .. (#GoopKOSDB.incidents - before))`);
});

test("RecordMany: one entry that blows up does not stop the others, and says so", () => {
  const t = boot();
  t.run(`
    local real = KOS.Record
    function KOS:Record(name, ...)
      if name == "Bbb" then error("boom") end
      return real(self, name, ...)
    end
    KOS:RecordMany({ { name = "Aaa" }, { name = "Bbb" }, { name = "Ccc" } }, "killed_me", "d9")
    KOS.Record = real
    assert(#GoopKOSDB.incidents == 2, "Aaa and Ccc still logged: " .. #GoopKOSDB.incidents)`);
  assert(t.printed().some((l) => /something went wrong logging Bbb/.test(l)), t.printed().join("|"));
});

test("hunt bonus: finishing the target you hunt carries the tag and pays the bonus; passing by does not", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local H = KOS.Hunt
    local bonus = KOS.RULES.claim.huntBonus
    local plain = KOS:Standing("Bbb"); local _, _, base = KOS:Standing("Bbb")

    -- not hunting Bbb: a plain revenge, no tag
    KOS:Record("Bbb", "revenge")
    local e = GoopKOSDB.incidents[#GoopKOSDB.incidents]
    assert(not (e.flags and e.flags >= 4), "no hunt, no tag")

    -- hunting Aaa, then getting them
    assert(H.Commit("Aaa"))
    local _, _, worth = KOS:Standing("Aaa")
    KOS:Record("Aaa", "revenge")
    local a = GoopKOSDB.incidents[#GoopKOSDB.incidents]
    assert(KOS.Engine.hasFlag(a.flags, KOS.RULES.flags.hunted), "tagged as hunted")
    assert(H.Mine() == nil, "the hunt is over")
    local feed = KOS:Leaderboard("characters").feed
    local last
    for _, f in ipairs(feed) do if f.target == "Aaa" and not last then last = f end end   -- newest first
    assert(last and last.points == worth + bonus, "paid the bounty plus the bonus: " .. tostring(last and last.points) .. " vs " .. (worth + bonus))`);
});

// ---------------------------------------------------------------------------
// Profiles, sort and filter, the pot
// ---------------------------------------------------------------------------

test("profile data: enemy page has the record, victims, avengers, streak, why, pot and status", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local P = KOS.Profile
    assert(P.Enemy("Nobody Known") == nil and P.Enemy("Zzz") == nil, "not on the list: no page")
    local c = P.Enemy("Ccc")
    assert(c.theirs == 3 and c.ours == 0 and c.onBoard and c.boardRank == 1)
    assert(c.victimTotal == 3 and #c.victims >= 1)
    assert(c.kills7 == 3 and c.kills30 == 3)
    assert(c.streak == 3, "three unanswered kills: " .. c.streak)
    assert(c.status[1].short == "x3", c.status[1].short)
    assert(c.why:find("3 kills this week") and c.why:find("3 victims"), c.why)
    assert(c.pot.bounty == 5 and c.pot.bonus == KOS.RULES.claim.huntBonus and c.pot.points == 5 + c.pot.bonus)
    assert(c.with[1] == "Aaa")

    local a = P.Enemy("Aaa")
    assert(a.ours == 1 and #a.avengers == 1 and a.avengers[1].name == "Me Myself")
    assert(a.streak == 0, "they were answered")

    KOS.Hunt.Commit("Ccc")
    assert(P.Enemy("Ccc").status[1].short == "HUNT" and P.Enemy("Ccc").status[1].text == "HUNTED BY YOU")`);
});

test("profile data: movement against yesterday, and cooling off", () => {
  const t = boot({ ui: true });
  t.run(`
    now = 1700000000   -- a believable date: the test clock starts too early for "20 days ago"
    local function add(n, by, at) table.insert(GoopKOSDB.incidents, { clientId = n .. at .. by, name = n, kind = "killed_me", reportedBy = by, occurredAt = at, class = "ROGUE" }) end
    -- Old has been around for weeks; New only started an hour ago.
    for i = 1, 6 do add("Old", "V" .. i, now - 20 * 86400 + i) end
    for i = 1, 3 do add("Newbie", "V" .. i, now - 3600 + i) end
    KOS:ReindexIncidents(); KOS:BumpData()
    local P = KOS.Profile
    local n = P.Enemy("Newbie")
    assert(n.onBoard and n.move == "NEW", tostring(n.move))
    local o = P.Enemy("Old")
    assert(o.move ~= "NEW", tostring(o.move))
    now = now + 40 * 86400
    KOS:BumpData()
    local old = P.Enemy("Old")
    assert(not old.onBoard, "faded off the board")
    assert(old.lastKillAt and old.lastKillAt > 0, tostring(old.lastKillAt))
    assert(#old.status == 1 and old.status[1].short == "COOL", #old.status)`);
});

test("profile data: a player page has rank, best payback, hunts, times killed and nemesis", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    KOS.Hunt.Commit("Aaa"); KOS:Record("Aaa", "revenge")
    local lb = KOS:Leaderboard("players", "all")
    local me
    for _, r in ipairs(lb.rows) do if r.me then me = r end end
    local p = KOS.Profile.Player(me)
    assert(p.hunts == 1, "one finished hunt: " .. p.hunts)
    assert(p.best and p.best.points >= 5)
    assert(p.topTarget.name == "Aaa" and p.topTarget.count >= 1)
    assert(p.season and p.season.points >= 5)
    local v = KOS.Profile.Player({ name = "Victim1", chars = { "Victim1" }, points = 0, kills = 0, tier = KOS.Season.Rank(0) })
    assert(v.timesHit >= 1 and v.nemesis and v.nemesis.name == "Aaa" or v.nemesis, "who keeps killing them")`);
});

test("profile window: enemy and player pages show their facts; double-click opens them; /kos profile", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    assert(KOS.Profile.ShowEnemy("Ccc") == true)
    assert(GoopKOSProfileWindow.shown and textOnScreen("MOST WANTED #1") and textOnScreen("WORTH") and textOnScreen("Why they matter"))
    assert(textOnScreen("+" .. (5 + KOS.RULES.claim.huntBonus) .. " pts"), "the pot")
    assert(KOS.Profile.ShowEnemy("Nobody Known") == false)

    -- the buttons on an enemy page
    GoopKOSProfileWindow.hunt.scripts.OnClick(GoopKOSProfileWindow.hunt)
    assert(KOS.Hunt.Mine().target == "Ccc" and textOnScreen("HUNTED BY YOU"))

    -- double-click on a Hit List row
    KOS:ToggleWindow("list")
    local tab = KOS.WindowTabs.list
    GoopKOSProfileWindow:Hide()
    local row = tab.list.rows[1]
    row.scripts.OnDoubleClick(row)
    assert(GoopKOSProfileWindow.shown and tab.list.selected, "double-click selects and opens")

    -- a player page from the leaderboard
    KOS:ToggleWindow("board")
    local board = KOS.WindowTabs.board
    local r1 = board.list.rows[1]
    if r1.item then
      r1.scripts.OnDoubleClick(r1)
      assert(textOnScreen("PLAYER") and textOnScreen("ALL TIME") and textOnScreen("KILL / DEATH") and textOnScreen("KILL STREAK"))
    end`);
  t.clearPrinted();
  t.slash("profile Aaa");
  t.run(`assert(textOnScreen("ENEMY"))`);
  t.slash("profile Nobody Known");
  assert(t.printed().some((l) => /not on the list/.test(l)), t.printed().join("|"));
});

test("hit list: filter chips and sortable headers", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    KOS:ToggleWindow("list")
    local tab = KOS.WindowTabs.list
    local function names() local o = {} for _, p in ipairs(tab.list.items) do o[#o + 1] = p.name end return table.concat(o, ",") end
    assert(#tab.list.items == 3 and tab.list.items[1].name == "Ccc", "default: Most Wanted first")

    tab.chips.wanted.scripts.OnClick(tab.chips.wanted)
    assert(GoopKOSDB.listFilter == "wanted")
    for _, p in ipairs(tab.list.items) do assert(p.onBoard) end
    tab.chips.hunted.scripts.OnClick(tab.chips.hunted)
    assert(#tab.list.items == 0, "nobody hunted yet")
    KOS.Hunt.Commit("Bbb")
    tab:Refresh()
    assert(#tab.list.items == 1 and tab.list.items[1].name == "Bbb")
    tab.chips.week.scripts.OnClick(tab.chips.week)
    assert(#tab.list.items == 3, "all three were reported this week")
    tab.chips.all.scripts.OnClick(tab.chips.all)

    -- sort by name: first click ascending, second descending, third back to default
    local nameHead
    for _, h in ipairs(tab.heads) do if h.sortKey == "name" then nameHead = h end end
    nameHead.scripts.OnClick(nameHead)
    assert(names() == "Aaa,Bbb,Ccc", names())
    nameHead.scripts.OnClick(nameHead)
    assert(names() == "Ccc,Bbb,Aaa", names())
    nameHead.scripts.OnClick(nameHead)
    assert(GoopKOSDB.listSort == nil and tab.list.items[1].name == "Ccc", "back to the default order")

    local threatHead
    for _, h in ipairs(tab.heads) do if h.sortKey == "threat" then threatHead = h end end
    threatHead.scripts.OnClick(threatHead)
    local first = tab.list.items[1].threat
    for _, p in ipairs(tab.list.items) do assert(p.threat <= first) end

    -- the name box still narrows, together with a chip
    tab.filter.text = "aa"; tab.filter.hooks.OnTextChanged(tab.filter)
    assert(#tab.list.items == 1 and tab.list.items[1].name == "Aaa")`);
});

test("bounties tab: each head shows the pot (bounty plus hunt bonus), why they are here and the movement", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    KOS:ToggleWindow("bounties")
    local tab = KOS.WindowTabs.bounties
    local p = tab.list.items[1]
    local row = tab.list.rows[1]
    assert(row.pay.text:find("+" .. (p.bounty + KOS.RULES.claim.huntBonus), 1, true), row.pay.text)
    assert(row.payLabel.text:find("hunt"), row.payLabel.text)
    assert(row.sub.text:find("this week") and row.sub.text:find("NEW"), row.sub.text)`);
});

test("people: everyone who logged anything, kills and deaths (a gank is one death), K/D, streaks", () => {
  const t = boot({ ui: true });
  t.run(`
    now = 1700000000
    local n = 0
    local function add(name, kind, by, at, deathId)
      n = n + 1
      table.insert(GoopKOSDB.incidents, { clientId = "c" .. n, name = name, kind = kind, reportedBy = by, occurredAt = at, deathId = deathId, class = "ROGUE" })
    end
    -- Ann was ganked by three at once (one death), then killed twice and died once more.
    add("E1", "killed_me", "Ann", now - 900, "d1"); add("E2", "killed_me", "Ann", now - 900, "d1"); add("E3", "killed_me", "Ann", now - 900, "d1")
    add("E1", "revenge", "Ann", now - 800); add("E2", "revenge", "Ann", now - 700)
    add("E4", "killed_me", "Ann", now - 600)
    -- Bob only ever died.
    add("E1", "killed_me", "Bob", now - 500)
    -- Cy never died.
    add("E5", "revenge", "Cy", now - 400)
    KOS:ReindexIncidents(); KOS:BumpData()

    local people = KOS.Profile.People()
    assert(#people == 3, #people)
    local by = {}
    for _, p in ipairs(people) do by[p.name] = p end
    assert(by.Ann.kills == 2 and by.Ann.deaths == 2, "a three-killer gank is one death: " .. by.Ann.deaths)
    assert(by.Bob.kills == 0 and by.Bob.deaths == 1 and by.Bob.kdText == "0.0")
    assert(by.Cy.kills == 1 and by.Cy.deaths == 0 and by.Cy.kdText == "perfect")
    assert(people[1].name == "Ann" or people[1].name == "Cy", "best fighters first")
    assert(people[#people].name == "Bob")

    local ann = KOS.Profile.Player(by.Ann)
    assert(ann.kills == 2 and ann.deaths == 2 and ann.kills7 == 2 and ann.deaths7 == 2)
    assert(ann.bestStreak == 2 and ann.streak == 0, "two kills in a row, then she died: " .. ann.bestStreak .. "/" .. ann.streak)
    local bob = KOS.Profile.Player(by.Bob)
    assert(bob.deaths == 1 and bob.kills == 0 and bob.nemesis.name == "E1", "a page even with no points")
    KOS.Profile.ShowPlayer(by.Bob)
    assert(textOnScreen("KILL / DEATH") and textOnScreen("THIS WEEK") and textOnScreen("KILLED MOST BY") and textOnScreen("E1"))`);
});

test("leaderboard: the Crew view lists everyone with kills, K/D and deaths, and opens their page", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    KOS:ToggleWindow("board")
    local board = KOS.WindowTabs.board
    board.views.crew.scripts.OnClick(board.views.crew)
    assert(GoopKOSDB.boardView == "crew")
    assert(board.headText[3].text == "KILLS" and board.headText[4].text == "K/D" and board.headText[5].text == "DEATHS")
    assert(#board.list.items >= 2, "everyone who reported something, not only the scorers")
    local row = board.list.rows[1]
    row.scripts.OnDoubleClick(row)
    assert(GoopKOSProfileWindow.shown and textOnScreen("KILL / DEATH"))
    board.views.players.scripts.OnClick(board.views.players)
    assert(board.headText[3].text == "RANK", "the other views are unchanged")`);
});

test("status: EVEN only when the score is level; LEAD when we are ahead; neither when they are ahead", () => {
  const t = boot({ ui: true });
  t.run(`
    local n = 0
    local function add(name, kind)
      n = n + 1
      table.insert(GoopKOSDB.incidents, { clientId = "s" .. n, name = name, kind = kind, reportedBy = "V" .. n, occurredAt = now - 100 + n })
    end
    add("Even", "killed_me"); add("Even", "revenge")                                     -- 1/1
    add("Lead", "killed_me"); add("Lead", "revenge"); add("Lead", "revenge")             -- 2/1
    add("Behind", "killed_me"); add("Behind", "killed_me"); add("Behind", "revenge")     -- 1/2
    KOS:ReindexIncidents(); KOS:BumpData()
    local function tag(name)
      for _, s in ipairs(KOS.Profile.Enemy(name).status) do if s.short == "EVEN" or s.short == "LEAD" then return s.short end end
    end
    assert(tag("Even") == "EVEN", tostring(tag("Even")))
    assert(tag("Lead") == "LEAD", tostring(tag("Lead")))
    assert(tag("Behind") == nil, "they are ahead: no tag")`);
});

test("ledger: adding to a pledge keeps the longer time, respects the cap, and reports what was there", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    local a = L.Post("Villain Name", 500, 3600)
    local b, before = L.Post("Villain Name", 500, 6 * 3600)
    assert(before == 500 and b.amount == 1000 and b.expiresAt == now + 6 * 3600, "the longer time wins")
    local c = L.Post("Villain Name", 500, 600)
    assert(c.amount == 1500 and c.expiresAt == now + 6 * 3600, "a shorter time does not shorten it")
    local _, none = L.Post("Fresh One", 100, 3600)
    assert(none == 0, "nothing before: zero")
    local big, why = L.Post("Villain Name", 100000000, nil)
    assert(big == nil and why:find("limit"), "the total may not pass the cap")
    assert(L.PoolFor("Villain Name").total == 1500, "and nothing changed")`);
});

test("money: each coin has its own colour, and the plain text is unchanged", () => {
  const t = boot();
  t.run(LEDGER_HELPERS);
  t.run(`
    assert(L.Money(10101) == "1g 1s 1c")
    local c = L.MoneyC(10101)
    local plain = c:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
    assert(plain == "1g 1s 1c", plain)
    local g, s, cu = c:match("|c(%x+)1g|r"), c:match("|c(%x+)1s|r"), c:match("|c(%x+)1c|r")
    assert(g and s and cu and g ~= s and s ~= cu and g ~= cu, "three different colours")
    assert(L.MoneyC(0):find("0c"))`);
});

test("bounties tab: the ADDED notice appears only when you already have gold on them", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    KOS:ToggleWindow("bounties")
    local tab = KOS.WindowTabs.bounties
    tab.list:Select(tab.list.items[1])
    assert(tab.addNotice.text == "", "no pledge yet: no notice")
    tab.post.scripts.OnClick(tab.post)
    assert(tab.addNotice.text:find("ADDED") and tab.addNotice.text:find("You already have"))
    tab.custom.text = "5s"; tab.custom.hooks.OnTextChanged(tab.custom)
    local plain = tab.addNotice.text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
    assert(plain:find("10g %+ 5s = 10g 5s"), plain)
    assert(textOnScreen("= 5s"), "the typed amount reads back")`);
});

test("alerts: anyone on the KOS list gets a 'KOS nearby' banner with a sound; Most Wanted stays louder; it can be turned off", () => {
  const t = boot({ ui: true });
  t.run(`
    now = 1700000000
    local function add(n, by, at) table.insert(GoopKOSDB.incidents, { clientId = n .. by .. at, name = n, kind = "killed_me", reportedBy = by, occurredAt = at, class = "ROGUE" }) end
    -- seven enemies, so the board (top five) leaves two off it
    for i = 1, 7 do for k = 1, (9 - i) do add("Enemy" .. i, "V" .. k, now - 100 - k) end end
    KOS:ReindexIncidents(); KOS:BumpData()
    played = {}
    PlaySound = function(id) played[#played + 1] = id end
    local A = KOS.Alerts

    units.target = { name = "Enemy7", faction = "Horde" }
    assert(KOS:EnemyInfo("Enemy7") and not KOS:EnemyInfo("Enemy7").onBoard, "not on the board")
    assert(A.Spotted("target") == true, "but on the list: a banner")
    assert(textOnScreen("KOS NEARBY") and textOnScreen("Enemy7"))
    assert(#played == 1 and played[1] == A.lastSound, "and a sound")
    local quiet = played[1]

    A.Next()   -- let the first banner go
    units.target = { name = "Enemy1", faction = "Horde" }
    assert(A.Spotted("target") == true and textOnScreen("MOST WANTED"))
    assert(#played == 2 and played[2] ~= quiet, "Most Wanted sounds different from a plain KOS banner")

    -- the same person does not re-announce for two minutes
    units.target = { name = "Enemy7", faction = "Horde" }
    assert(A.Spotted("target") == false)

    -- the new setting: off means only Most Wanted
    now = now + 500
    GoopKOSDB.alertsKosOff = true
    assert(A.Spotted("target") == false, "plain KOS banners off")
    units.target = { name = "Enemy1", faction = "Horde" }
    assert(A.Spotted("target") == true, "Most Wanted still comes through")

    -- sound off keeps the banner but not the noise
    now = now + 500
    GoopKOSDB.alertsKosOff = nil
    GoopKOSDB.alertSoundOff = true
    local before = #played
    units.target = { name = "Enemy7", faction = "Horde" }
    assert(A.Spotted("target") == true and #played == before, "silent")`);
});

test("/kos nearby explains why a banner did or did not come", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  const say = (setup) => { t.run(setup); t.clearPrinted(); t.slash("nearby"); return t.printed().join("|"); };
  assert.match(say(`units.target = nil`), /nobody there/);
  assert.match(say(`units.target = { name = "Nobody Known", faction = "Horde" }`), /not on your KOS list/);
  assert.match(say(`units.target = { name = "Aaa", faction = "Alliance" }`), /not an enemy faction/);
  assert.match(say(`units.target = { name = "Aaa", faction = "Horde" }`), /should raise a banner/);
  t.run(`KOS.Alerts.Spotted("target")`);
  assert.match(say(`units.target = { name = "Aaa", faction = "Horde" }`), /already got a banner/);
  assert.match(say(`IsInInstance = function() return true, "pvp" end`), /instance or battleground/);
  t.run(`IsInInstance = function() return false, "none" end; GoopKOSDB.alertsOff = true`);
  assert.match(say(`units.target = { name = "Aaa", faction = "Horde" }`), /switched off/);
});

test("nearby: enemy nameplates are what lets 'close by' work; the addon says so once and can switch them on", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    cvars = { nameplateShowEnemies = "0" }
    function GetCVar(k) return cvars[k] end
    function SetCVar(k, v) cvars[k] = v end
    function InCombatLockdown() return false end
    assert(KOS.Alerts.EnemyPlatesOn() == false)`);
  t.clearPrinted();
  t.run(`units.target = nil`);
  t.slash("nearby");
  assert.match(t.printed().join("|"), /nameplates are OFF/);
  t.clearPrinted();
  t.slash("nearby on");
  assert.match(t.printed().join("|"), /nameplates on/);
  t.run(`assert(cvars.nameplateShowEnemies == "1" and KOS.Alerts.EnemyPlatesOn() == true)`);
  t.run(`InCombatLockdown = function() return true end`);
  t.clearPrinted();
  t.slash("nearby off");
  assert.match(t.printed().join("|"), /could not change/);
  t.run(`assert(cvars.nameplateShowEnemies == "1", "not touched in combat")`);
});

test("settings: the enemy-nameplate box reads the game's own setting and switches it", () => {
  const t = boot({ ui: true });
  t.run(`
    cvars = { nameplateShowEnemies = "0" }
    function GetCVar(k) return cvars[k] end
    function SetCVar(k, v) cvars[k] = v end
    function InCombatLockdown() return false end
    KOS:ToggleWindow("settings")
    local checks = KOS.WindowTabs.settings.checks
    local box
    for _, c in ipairs(checks) do if c.label.text:find("enemy nameplates", 1, true) then box = c end end
    assert(box, "the box exists")
    assert(box.tick.shown == false, "off in the game: shown as off")
    box.scripts.OnClick(box)
    assert(cvars.nameplateShowEnemies == "1" and box.tick.shown == true, "ticking it turns the game setting on")
    box.scripts.OnClick(box)
    assert(cvars.nameplateShowEnemies == "0" and box.tick.shown == false)
    -- and the [KOS] tag box says what it really is
    local tag
    for _, c in ipairs(checks) do if c.label.text:find("tag on the nameplates", 1, true) then tag = c end end
    assert(tag, "renamed so it no longer looks like the game's nameplates")`);
});

test("nameplate badge: sits above the name by default, can be nudged and reset; a plate appearing makes a sound once in a while", () => {
  const t = boot({ ui: true });
  t.run(SEED);
  t.run(`
    local p = KOS.Alerts
    played = {}
    PlaySound = function(id) played[#played + 1] = id end
    units.target = { name = "Aaa", faction = "Horde" }
    assert(p.Chirp("target", 6) == true and #played == 1, "a sound when someone on the list shows up")
    assert(p.Chirp("target", 6) == false, "not again inside 30 seconds")
    now = now + 31
    assert(p.Chirp("target", 6) == true)
    -- a banner that just played already made the noise
    now = now + 31
    units.target = { name = "Ccc", faction = "Horde" }
    p.Spotted("target")
    local n = #played
    assert(p.Chirp("target", 1) == false and #played == n, "no double sound")
    GoopKOSDB.alertSoundOff = true
    now = now + 500
    units.target = { name = "Aaa", faction = "Horde" }
    assert(p.Chirp("target", 6) == false, "sound off means silent")
    IsInInstance = function() return true, "pvp" end
    GoopKOSDB.alertSoundOff = nil
    assert(p.Chirp("target", 6) == false, "quiet in instances")`);
  t.clearPrinted();
  t.slash("badge");
  assert.match(t.printed().join("|"), /up, down, left, right/);
  t.run(`
    assert(KOS:MoveBadge("up") and GoopKOSDB.badgePos.y == 46, "default is 40, up is +6")
    KOS:MoveBadge("left"); assert(GoopKOSDB.badgePos.x == -6)
    KOS:MoveBadge("above"); assert(GoopKOSDB.badgePos.point == "BOTTOM" and GoopKOSDB.badgePos.rel == "TOP")
    KOS:MoveBadge("below"); assert(GoopKOSDB.badgePos.point == "TOP" and GoopKOSDB.badgePos.rel == "BOTTOM")
    KOS:MoveBadge("reset"); assert(GoopKOSDB.badgePos == nil)
    assert(KOS:MoveBadge("sideways") == nil)`);
});

test("nearby far: raise the nameplate distance, remember the old one, put it back; the box reads the game's value", () => {
  const t = boot({ ui: true });
  t.run(`
    cvars = { nameplateMaxDistance = "41" }
    function GetCVar(k) return cvars[k] end
    function SetCVar(k, v) cvars[k] = tostring(v) end
    function InCombatLockdown() return false end
    assert(KOS.Alerts.PlateDistance() == 41)`);
  t.clearPrinted();
  t.slash("nearby far");
  assert.match(t.printed().join("|"), /out to 60 yards/);
  t.run(`assert(cvars.nameplateMaxDistance == "60" and GoopKOSDB.plateDistanceWas == 41)`);
  t.slash("nearby near");
  t.run(`assert(cvars.nameplateMaxDistance == "41" and GoopKOSDB.plateDistanceWas == nil)`);
  // a game that caps it lower says so
  t.run(`function SetCVar(k, v) cvars[k] = "50" end`);
  t.clearPrinted();
  t.slash("nearby far");
  assert.match(t.printed().join("|"), /50 yards.*would not go higher/);
  // the settings box
  t.run(`
    function SetCVar(k, v) cvars[k] = tostring(v) end
    cvars.nameplateMaxDistance = "41"
    KOS:ToggleWindow("settings")
    local box
    for _, c in ipairs(KOS.WindowTabs.settings.checks) do if c.label.text:find("farther away", 1, true) then box = c end end
    assert(box and box.tick.shown == false)
    box.scripts.OnClick(box)
    assert(cvars.nameplateMaxDistance == "60" and box.tick.shown == true)
    box.scripts.OnClick(box)
    assert(cvars.nameplateMaxDistance == "41" and box.tick.shown == false)
    InCombatLockdown = function() return true end
    assert(KOS.Alerts.SetFarPlates(true) == nil, "not in combat")`);
});

test("tooltip: every line asks for word wrap so it never stretches across the screen", () => {
  const t = boot();
  t.addIncident("Rezzer Rrectem");
  t.setUnit("mouseover", "Rezzer Rrectem");
  t.run(`GameTooltip.tooltipUnit = "mouseover"; tooltipWrap = nil`);
  t.tooltip();
  t.run(`assert(tooltipWrap == true, "wrap is on")`);
  t.setUnit("mouseover", "Innocent Bystander", "Horde");
  t.run(`tooltipWrap = nil`);
  t.tooltip();
  t.run(`assert(tooltipWrap == true, "and on the 'not on the list' line")`);
  t.run(`
    local lines = KOS:TooltipLines({ count = 3, back = 0, bounty = 6, onBoard = true, boardRank = 1, threatTier = "Menace",
      last = now - 100, zone = "A Very Long Zone Name Indeed", with = { "Alphaone", "Betatwo", "Gammathree", "Deltafour" } })
    assert(#lines == 3 and lines[3] == "ganks with Alphaone, Betatwo, Gammathree", lines[3])`);
});
