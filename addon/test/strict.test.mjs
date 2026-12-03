// The addon on a STRICT fake game client, the way a new player meets it.
//
// addon.test.mjs uses stand-in frames where every method exists and event
// errors are swallowed, which is right for testing behavior but hides the
// mistakes only the real client punishes. Here:
//   * a frame only has the methods its real type has (a FontString has no
//     SetScript, a Frame has no SetBackdrop without BackdropTemplate), and
//     arguments are checked (SetShown wants a boolean, SetPoint a real point)
//   * an error in an event handler, a timer or a click is collected, not hidden
//   * saved data starts as nil, like a fresh install, and the files load in TOC order
//   * timers run when the test says so
//   * every SetPoint and SetSize is recorded, so a test can work out where a
//     region ends up and catch one that falls outside its window
// WoW hides Lua errors from players by default, so anything this suite catches
// would otherwise reach us as "the window does not show up".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import fengari from "fengari";
import { PRELUDE, UI_STUBS } from "./stubs.mjs";

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "GoopKOS");

const STRICT = String.raw`
  local REGION = { "SetPoint","ClearAllPoints","SetAllPoints","SetSize","SetWidth","SetHeight","GetWidth","GetHeight",
    "Show","Hide","SetShown","IsShown","IsVisible","SetAlpha","GetAlpha","GetPoint","GetCenter","GetEffectiveScale","SetParent","GetParent","GetName" }
  local FRAME = { "SetScript","GetScript","HookScript","RegisterEvent","UnregisterEvent","UnregisterAllEvents","CreateTexture","CreateFontString",
    "SetFrameStrata","SetFrameLevel","GetFrameLevel","EnableMouse","EnableMouseWheel","SetMovable","SetClampedToScreen","RegisterForDrag",
    "StartMoving","StopMovingOrSizing","SetToplevel","Raise","SetID","GetID" }
  local BACKDROP = { "SetBackdrop","SetBackdropColor","SetBackdropBorderColor" }
  local BUTTON = { "RegisterForClicks","SetHighlightTexture","SetNormalTexture","SetPushedTexture","SetText","GetText","Enable","Disable","SetEnabled","IsEnabled","Click" }
  local EDIT = { "SetText","GetText","SetAutoFocus","SetFontObject","SetTextInsets","SetMaxLetters","SetFocus","ClearFocus","HasFocus","SetNumeric","SetMultiLine","HighlightText" }
  local TEXT = { "SetText","GetText","SetTextColor","SetJustifyH","SetJustifyV","SetWordWrap","SetFont","SetFontObject","GetStringWidth","GetStringHeight","SetMaxLines","SetNonSpaceWrap" }
  local TEX = { "SetColorTexture","SetTexture","SetTexCoord","SetVertexColor","SetDrawLayer","SetBlendMode","SetDesaturated","SetRotation" }
  local FONTS = { GameFontNormal=1, GameFontNormalLarge=1, GameFontNormalSmall=1, GameFontHighlight=1, GameFontHighlightSmall=1, GameFontDisable=1, GameFontHighlightLarge=1, GameFontDisableSmall=1 }
  local POINTS = { TOP=1,BOTTOM=1,LEFT=1,RIGHT=1,CENTER=1,TOPLEFT=1,TOPRIGHT=1,BOTTOMLEFT=1,BOTTOMRIGHT=1 }
  local SCRIPTS = { Frame = { OnEvent=1,OnUpdate=1,OnShow=1,OnHide=1,OnDragStart=1,OnDragStop=1,OnMouseWheel=1,OnEnter=1,OnLeave=1,OnMouseDown=1,OnMouseUp=1,OnSizeChanged=1 } }
  SCRIPTS.Button = setmetatable({ OnClick=1, OnDoubleClick=1 }, { __index = SCRIPTS.Frame })
  SCRIPTS.EditBox = setmetatable({ OnEditFocusGained=1,OnEditFocusLost=1,OnTextChanged=1,OnEscapePressed=1,OnEnterPressed=1,OnTabPressed=1,OnChar=1 }, { __index = SCRIPTS.Frame })
  SCRIPTS.GameTooltip = SCRIPTS.Frame

  allFrames, allText, allButtons = {}, {}, {}
  local function set(...) local s = {} for _, l in ipairs({...}) do for _, k in ipairs(l) do s[k] = true end end return s end
  local function num(v, what) if type(v) ~= "number" or v ~= v then error("bad " .. what .. ": " .. tostring(v), 3) end end

  local function make(kind, allowed, parent)
    local o = { kind = kind, shown = true, text = "", scripts = {}, parent = parent, points = 0, pts = {}, wrap = true }
    local impl = {}
    function impl.SetScript(self, n, fn)
      if not (SCRIPTS[kind] or SCRIPTS.Frame)[n] then error(kind .. " has no script " .. tostring(n), 2) end
      if fn ~= nil and type(fn) ~= "function" then error("SetScript " .. n .. ": handler is " .. type(fn), 2) end
      self.scripts[n] = fn end
    function impl.GetScript(self, n) return self.scripts[n] end
    function impl.HookScript(self, n, fn) local old = self.scripts[n]; self.scripts[n] = function(...) if old then old(...) end fn(...) end end
    function impl.Show(self) local was = self.shown; self.shown = true; if not was and self.scripts.OnShow then self.scripts.OnShow(self) end end
    function impl.Hide(self) local was = self.shown; self.shown = false; if was and self.scripts.OnHide then self.scripts.OnHide(self) end end
    function impl.IsShown(self) return self.shown end
    function impl.IsVisible(self) local p = self; while p do if not p.shown then return false end p = p.parent end return true end
    function impl.SetShown(self, v) if type(v) ~= "boolean" then error("SetShown wants a boolean, got " .. type(v), 2) end if v then self:Show() else self:Hide() end end
    function impl.SetText(self, v) if v ~= nil and type(v) ~= "string" and type(v) ~= "number" then error("SetText got " .. type(v), 2) end self.text = tostring(v or "") ; if self.scripts.OnTextChanged then self.scripts.OnTextChanged(self, false) end end
    function impl.GetText(self) return self.text end
    function impl.GetWidth() return 100 end
    function impl.GetHeight() return 20 end
    function impl.GetPoint(self) if self.points == 0 then return nil end return "CENTER", UIParent, "CENTER", 0, 0 end
    function impl.GetCenter() return 400, 300 end
    function impl.GetEffectiveScale() return 1 end
    function impl.GetFrameLevel() return 1 end
    function impl.HasFocus() return false end
    function impl.GetParent(self) return self.parent end
    function impl.ClearAllPoints(self) self.points = 0; self.pts = {}; self.all = nil end
    function impl.SetAllPoints(self, rel) self.points = 1; self.all = rel or self.parent end
    function impl.SetPoint(self, point, a, b, c, d)
      if not POINTS[point] then error("SetPoint: bad point " .. tostring(point), 2) end
      local rest = { a, b, c, d }
      local i = 1
      if type(rest[i]) == "table" or (rest[i] == nil and (rest[2] ~= nil)) then
        if type(rest[i]) ~= "table" then error("SetPoint: relative frame is nil", 2) end
        i = i + 1
        if type(rest[i]) == "string" then if not POINTS[rest[i]] then error("SetPoint: bad relative point " .. rest[i], 2) end i = i + 1 end
      elseif type(rest[i]) == "string" then error("SetPoint: relativeTo given as a string name: " .. rest[i], 2) end
      for j = i, 4 do if rest[j] ~= nil then num(rest[j], "SetPoint offset") end end
      self.points = self.points + 1
      local relF = type(a) == "table" and a or self.parent
      local relP = type(a) == "table" and (type(b) == "string" and b or point) or point
      self.pts[#self.pts + 1] = { point, relF, relP, rest[i] or 0, rest[i + 1] or 0 }
    end
    function impl.SetSize(self, w, h) num(w, "width"); num(h, "height"); self.w, self.h = w, h end
    function impl.SetWidth(self, w) num(w, "width"); self.w = w end
    function impl.SetHeight(self, h) num(h, "height"); self.h = h end
    function impl.SetAlpha(self, a) num(a, "alpha") end
    function impl.SetTextColor(self, r, g, b, a) num(r, "r"); num(g, "g"); num(b, "b") end
    function impl.SetColorTexture(self, r, g, b, a) num(r, "r"); num(g, "g"); num(b, "b") end
    function impl.SetBackdropColor(self, r, g, b, a) num(r, "r"); num(g, "g"); num(b, "b") end
    function impl.SetBackdropBorderColor(self, r, g, b, a) num(r, "r"); num(g, "g"); num(b, "b") end
    function impl.SetFrameLevel(self, n) num(n, "level") end
    function impl.SetWordWrap(self, v) self.wrap = v end
    function impl.SetJustifyH(self, v) self.justify = v; if v ~= "LEFT" and v ~= "RIGHT" and v ~= "CENTER" then error("SetJustifyH " .. tostring(v), 2) end end
    function impl.SetJustifyV(self, v) if v ~= "TOP" and v ~= "BOTTOM" and v ~= "MIDDLE" then error("SetJustifyV " .. tostring(v), 2) end end
    function impl.SetFrameStrata(self, v) local ok = { BACKGROUND=1,LOW=1,MEDIUM=1,HIGH=1,DIALOG=1,FULLSCREEN=1,FULLSCREEN_DIALOG=1,TOOLTIP=1 } if not ok[v] then error("strata " .. tostring(v), 2) end end
    function impl.CreateFontString(self, name, layer, font)
      if font ~= nil and not FONTS[font] then error("CreateFontString: unknown font " .. tostring(font), 2) end
      local f = make("FontString", set(REGION, TEXT), self); f.hasFont = font ~= nil; f.font = font; allText[#allText + 1] = f; return f end
    function impl.CreateTexture(self) return make("Texture", set(REGION, TEX), self) end
    function impl.SetFont(self, file, size) if type(file) ~= "string" then error("SetFont: no font file", 2) end num(size, "font size"); self.hasFont = true end
    allRegions = allRegions or {}; allRegions[#allRegions + 1] = o
    setmetatable(o, { __index = function(t, k)
      if type(k) ~= "string" or not k:match("^%u") then return nil end
      if not allowed[k] then return nil end   -- real client: attempt to call method (a nil value)
      return impl[k] or function(self) end
    end })
    return o
  end

  function CreateFrame(kind, name, parent, template)
    local allowed
    if kind == "Frame" then allowed = set(REGION, FRAME)
    elseif kind == "Button" then allowed = set(REGION, FRAME, BUTTON)
    elseif kind == "EditBox" then allowed = set(REGION, FRAME, EDIT)
    else error("CreateFrame: unexpected type " .. tostring(kind), 2) end
    if template == "BackdropTemplate" then for _, k in ipairs(BACKDROP) do allowed[k] = true end
    elseif template ~= nil then error("unknown template " .. tostring(template), 2) end
    local f = make(kind, allowed, parent)
    if name then _G[name] = f end
    allFrames[#allFrames + 1] = f
    return f
  end
  UIParent = make("Frame", set(REGION, FRAME)); Minimap = make("Frame", set(REGION, FRAME))
  local plates = {}
  C_NamePlate = { GetNamePlateForUnit = function(u) if units[u] and u:match("^nameplate") then plates[u] = plates[u] or CreateFrame("Frame"); return plates[u] end end,
                  GetNamePlates = function() local t = {} for u, p in pairs(plates) do p.namePlateUnitToken = u; t[#t+1] = p end return t end }
  -- ---- a small layout engine: where does each region end up, in window coordinates
  local CHAR = { GameFontNormalLarge = 8.2, GameFontNormal = 6.6, GameFontHighlight = 6.6, GameFontDisable = 6.6, GameFontNormalSmall = 5.6, GameFontHighlightSmall = 5.6 }
  local LINE = { GameFontNormalLarge = 16, GameFontNormal = 12, GameFontHighlight = 12, GameFontDisable = 12, GameFontNormalSmall = 10, GameFontHighlightSmall = 10 }
  function plain(t) return (tostring(t):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")) end
  local function natural(o)   -- width and height a FontString wants
    local cw, lh = CHAR[o.font] or 6.6, LINE[o.font] or 12
    local widest, lines = 0, 0
    for line in (plain(o.text) .. "\n"):gmatch("(.-)\n") do
      local w = #line * cw
      if o.w and o.wrap and w > o.w then lines = lines + math.ceil(w / o.w); w = o.w else lines = lines + 1 end
      if w > widest then widest = w end
    end
    return widest, lines * lh
  end
  function rectOf(o, depth)
    depth = depth or 0
    if depth > 20 or not o then return nil end
    if o == UIParent then return { l = 0, r = 2000, t = 0, b = -2000 } end
    if o.all then return rectOf(o.all, depth + 1) end
    local w, h = o.w, o.h
    local nw, nh
    if o.kind == "FontString" then nw, nh = natural(o); h = h or nh end
    local c = {}
    for _, p in ipairs(o.pts) do
      local r = rectOf(p[2], depth + 1)
      if not r then return nil end
      local rp, x, y = p[3], p[4], p[5]
      local ax = rp:find("LEFT") and r.l or (rp:find("RIGHT") and r.r or (r.l + r.r) / 2)
      local ay = rp:find("TOP") and r.t or (rp:find("BOTTOM") and r.b or (r.t + r.b) / 2)
      ax, ay = ax + x, ay + y
      local pt = p[1]
      if pt:find("LEFT") then c.l = ax elseif pt:find("RIGHT") then c.r = ax else c.cx = ax end
      if pt:find("TOP") then c.t = ay elseif pt:find("BOTTOM") then c.b = ay else c.cy = ay end
    end
    if #o.pts == 0 then return nil end
    if c.l and c.r then w = c.r - c.l end
    if c.t and c.b then h = c.t - c.b end
    w = w or nw; if not w or not h then return nil end
    local shownW = (o.kind == "FontString" and nw and not (c.l and c.r)) and math.min(w, nw) or w   -- the ink, not the box
    local l = c.l or (c.r and c.r - w) or (c.cx and c.cx - w / 2)
    local t = c.t or (c.b and c.b + h) or (c.cy and c.cy + h / 2)
    if not l or not t then return nil end
    local ink = { l = l, r = l + w, t = t, b = t - h }
    if o.kind == "FontString" then
      -- the text sits at one side of its box
      if o.justify == "RIGHT" then ink.l = ink.r - shownW elseif o.justify == "CENTER" then local m = (l + l + w) / 2; ink.l, ink.r = m - shownW / 2, m + shownW / 2 else ink.r = l + shownW end
      ink.cut = (not o.wrap) and o.w and nw and (#plain(o.text) * (CHAR[o.font] or 6.6)) > o.w + 1 or false
      ink.over = o.wrap and o.h and nh and nh > o.h + 1 or false
    end
    return ink
  end
  allRegions = allRegions or {}
  errors = {}
  function fire(event, ...)
    for _, f in ipairs(allFrames) do
      if f.scripts.OnEvent and (not f.events or true) then
        local ok, err = xpcall(f.scripts.OnEvent, debug.traceback, f, event, ...)
        if not ok then errors[#errors + 1] = event .. ": " .. tostring(err) end
      end
    end
  end
  timers = {}
  C_Timer = { After = function(s, fn) timers[#timers + 1] = { s = s, fn = fn } end }
  function runTimers(rounds)
    for _ = 1, rounds or 3 do
      local batch = timers; timers = {}
      for _, t in ipairs(batch) do
        local ok, err = xpcall(t.fn, debug.traceback)
        if not ok then errors[#errors + 1] = "timer(" .. t.s .. "s): " .. tostring(err) end
      end
    end
  end
  function tick(dt)   -- OnUpdate for every shown frame
    for _, f in ipairs(allFrames) do
      if f.scripts.OnUpdate and f:IsVisible() then
        local ok, err = xpcall(f.scripts.OnUpdate, debug.traceback, f, dt or 0.1)
        if not ok then errors[#errors + 1] = "OnUpdate: " .. tostring(err) end
      end
    end
  end
  function try(label, fn, ...)
    local ok, err = xpcall(fn, debug.traceback, ...)
    if not ok then errors[#errors + 1] = label .. ": " .. tostring(err) end
  end
  function slash(msg) try("/kos " .. msg, SlashCmdList.GOOPKOS, msg) end
  -- click every visible button once
  function clickAll(label)
    local n = 0
    for _, f in ipairs(allFrames) do
      if f.kind == "Button" and f.scripts.OnClick and f:IsVisible() then
        n = n + 1
        try(label .. " click", f.scripts.OnClick, f, "LeftButton")
      end
    end
    return n
  end
  function GameTooltip:SetOwner() end
  function GameTooltip:Hide() end
  C_ChatInfo = { SendAddonMessage = function() end, RegisterAddonMessagePrefix = function() end }
  function JoinChannelByName() end
  function GetChannelName() return 7 end
  function GetCVar(n) return cvars and cvars[n] or "0" end
  function SetCVar(n, v) cvars = cvars or {}; cvars[n] = tostring(v) end
  function InCombatLockdown() return false end
  function PlaySound() end
  SOUNDKIT = {}
  function GetRealZoneText() return "Barrens" end
  function GetGuildInfo() return nil end
  function GetPlayerInfoByGUID(guid) return "Rogue", "ROGUE", "Orc", "Orc", 2, "x", "" end
`;

/** Load the addon as the game does. Returns run(lua), errors() and printed(). */
function boot() {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const run = (code, name = "chunk") => {
    const status = lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring(name));
    if (status !== lua.LUA_OK || lua.lua_pcall(L, 0, lua.LUA_MULTRET, 0) !== lua.LUA_OK) {
      throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
    }
  };
  const str = (expr) => {
    run(`__o = tostring(${expr})`);
    lua.lua_getglobal(L, to_luastring("__o"));
    const v = to_jsstring(lua.lua_tostring(L, -1));
    lua.lua_pop(L, 1);
    return v;
  };
  const list = (name) => {
    const out = [];
    for (let i = 1, n = Number(str(`#${name}`)); i <= n; i++) out.push(str(`${name}[${i}]`));
    return out;
  };

  run(PRELUDE, "prelude");
  run(UI_STUBS, "ui stubs");
  run(STRICT, "strict");
  run(`GoopKOSDB = nil; KOS = {}`); // a fresh install: no saved data until ADDON_LOADED
  const toc = readFileSync(join(dir, "GoopKOS.toc"), "utf8")
    .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  for (const f of toc) {
    lua.lua_pushstring(L, to_luastring(readFileSync(join(dir, f), "utf8")));
    lua.lua_setglobal(L, to_luastring("__src"));
    run(`loadAddonFile(__src, "${f}")`, f);
  }
  run(`fire("ADDON_LOADED", "GoopKOS"); fire("PLAYER_LOGIN"); fire("PLAYER_ENTERING_WORLD"); runTimers(8)`);
  return {
    run,
    str,
    /** Errors collected since the last call (first lines of each traceback). */
    errors: () => {
      const out = list("errors").map((e) => e.split("\n").slice(0, 3).join(" | "));
      run("errors = {}");
      return out;
    },
    printed: () => list("printed"),
  };
}

/** A list with a board, a pledge, a hunt and a payback, so every tab has rows to draw. */
const SOME_HISTORY = `
  BNGetInfo = function() return 1, "Me#1000" end
  for i, n in ipairs({ "Gank Face", "Stab Stab", "Bad Orc", "Mean Troll", "Cow Man", "Dead Guy", "Elf Blood", "Gob Lin", "Ninth One", "Tenth One", "Eleven", "Twelve" }) do
    now = now + 40
    KOS:Record(n, i % 2 == 0 and "killed_me" or "ganked", "note " .. i, nil, nil, { class = "ROGUE", level = 60, hp = 15 },
      { deathId = "Me Myself-d" .. (i % 3), flags = i % 4 })
  end
  now = now + 100; KOS:Record("Gank Face", "killed_me")
  KOS:Merge({ clientId = "p1", name = "Gank Face", kind = "revenge", occurredAt = now, reportedBy = "Pal", account = "Pal#2222" })
  KOS.Ledger.Post("Gank Face", 50000, 3600)
  KOS.Ledger.Receive("PLEDGE", table.concat({ "Pal-p-" .. now .. "-1", "Stab Stab", "20000", "Pal", tostring(now), "" }, string.char(9)))
  now = now + 100; KOS:Record("Stab Stab", "revenge")
  KOS.Hunt.Commit("Bad Orc")
`;

const TABS = { list: "open", bounties: "bounties", hunt: "hunts", ledger: "ledger", board: "leaderboard", settings: "settings" };

/** Open a tab, then enter, click, double-click and leave every button on it, scroll, and type. */
const pokeTab = (key, cmd) => `
  local function reopen()
    if GoopKOSMainWindow and GoopKOSMainWindow:IsShown() then GoopKOSMainWindow:Hide() end
    slash("${cmd}"); tick()
  end
  reopen()
  assert(GoopKOSMainWindow and GoopKOSMainWindow:IsShown(), "/kos ${cmd} did not show the window")
  local buttons = {}
  for _, f in ipairs(allFrames) do
    if f.kind == "Button" and f:IsVisible() and (f.scripts.OnClick or f.scripts.OnDoubleClick) then buttons[#buttons + 1] = f end
  end
  poked = 0
  for _, b in ipairs(buttons) do
    for _, s in ipairs({ "OnEnter", "OnClick", "OnLeave", "OnDoubleClick", "OnClick" }) do
      if not b:IsVisible() then reopen() end
      if b.scripts[s] and b:IsVisible() then
        poked = poked + 1
        try("${key} " .. s .. " [" .. tostring(b.label and b.label.text or "?") .. "]", b.scripts[s], b, "LeftButton")
      end
      tick(); runTimers(1)
    end
  end
  reopen()
  for _, f in ipairs(allFrames) do
    if f:IsVisible() and f.scripts.OnMouseWheel then
      try("${key} wheel", f.scripts.OnMouseWheel, f, -1); try("${key} wheel", f.scripts.OnMouseWheel, f, 1)
    end
    if f.kind == "EditBox" and f:IsVisible() then
      for _, typed in ipairs({ "gank", "", "3g 50s", "zzzz" }) do
        f:SetText(typed)
        if f.scripts.OnEnterPressed then try("${key} enter", f.scripts.OnEnterPressed, f) end
      end
      for _, s in ipairs({ "OnEditFocusGained", "OnEditFocusLost", "OnEscapePressed" }) do
        if f.scripts[s] then try("${key} " .. s, f.scripts[s], f) end
      end
      f:SetText("")
    end
  end
`;

test("a fresh install loads, logs in and runs its login timers without an error", () => {
  const t = boot();
  assert.deepEqual(t.errors(), []);
  assert.equal(t.str("type(GoopKOSDB)"), "table", "saved data is created at ADDON_LOADED");
});

test("/kos open: every tab opens on an empty list, and every button, wheel and text box works", () => {
  const t = boot();
  for (const [key, cmd] of Object.entries(TABS)) {
    t.run(pokeTab(key, cmd), key);
    assert.deepEqual(t.errors(), [], `${key} tab, empty list`);
    assert.ok(Number(t.str("poked")) > 0, `${key}: nothing was clickable`);
  }
});

test("/kos open: every tab, button, wheel and text box works with a full list", () => {
  const t = boot();
  t.run(SOME_HISTORY);
  assert.deepEqual(t.errors(), [], "building the history");
  for (const [key, cmd] of Object.entries(TABS)) {
    t.run(pokeTab(key, cmd), key);
    assert.deepEqual(t.errors(), [], `${key} tab`);
  }
  t.run(`KOS.Profile.ShowEnemy("Gank Face"); tick()
    for _, r in ipairs(KOS:Leaderboard("players", "all").rows) do KOS.Profile.ShowPlayer(r) end; tick()`);
  assert.deepEqual(t.errors(), [], "profiles");
});

test("/goopkos is the same command as /kos, for when another addon owns /kos", () => {
  const t = boot();
  assert.equal(t.str("SLASH_GOOPKOS1"), "/kos");
  assert.equal(t.str("SLASH_GOOPKOS2"), "/goopkos");
});

test("the minimap button, banners, nameplate tags, the tooltip and the Revenge? box run clean", () => {
  const t = boot();
  t.run(SOME_HISTORY);
  t.run(`
    for _, f in ipairs(allFrames) do
      if f.parent == Minimap then
        for s, fn in pairs(f.scripts) do try("minimap " .. s, fn, f, s == "OnClick" and "RightButton" or "LeftButton") end
      end
    end
    units.nameplate2 = { name = "Gank Face", faction = "Horde" }
    fire("NAME_PLATE_UNIT_ADDED", "nameplate2"); fire("UPDATE_MOUSEOVER_UNIT")
    units.target = { name = "Bad Orc", faction = "Horde" }; fire("PLAYER_TARGET_CHANGED")
    for i = 1, 80 do tick(0.2) end   -- banners fade in, show, fade out, and the next one comes
    KOS:RefreshNameplates(); fire("NAME_PLATE_UNIT_REMOVED", "nameplate2")
    units.target = { name = "Gank Face", faction = "Horde", dead = true }
    fire("PLAYER_REGEN_DISABLED"); fire("PLAYER_TARGET_CHANGED"); fire("UNIT_HEALTH", "target")
    assert(GoopKOSRevengePrompt and GoopKOSRevengePrompt:IsShown(), "the Revenge? box shows")
    clickAll("revenge prompt"); runTimers(1)
    GameTooltip.tooltipUnit = "target"; runTooltip()
    rightClick("MENU_UNIT_ENEMY_PLAYER", "target"); for _, m in ipairs(menuItems) do m.fn() end
    for _, c in ipairs({ "help", "score", "list", "check", "recent", "recap", "debug", "status", "version", "nearby", "nearby on",
      "nearby far", "nearby near", "hunt", "hunt stop", "profile Gank Face", "pledge Gank Face 10g 1h", "ledger", "badge up",
      "plates off", "plates on" }) do slash(c); tick(); runTimers(1) end`);
  assert.deepEqual(t.errors(), []);
});

test("dying with enemies seen: the window opens, ticking and logging work, resurrecting adds the time dead", () => {
  const t = boot();
  t.run(`
    units.target = { name = "Gank Face", faction = "Horde" }; fire("PLAYER_TARGET_CHANGED")
    units.nameplate1 = { name = "Stab Stab", faction = "Horde" }
    fire("NAME_PLATE_UNIT_ADDED", "nameplate1"); fire("UNIT_TARGET", "nameplate1"); fire("UNIT_HEALTH", "nameplate1")
    fire("PLAYER_DEAD"); runTimers(1)
    assert(GoopKOSRecentWindow and GoopKOSRecentWindow:IsShown(), "the death window shows")
    assert(#timers == 0, "no second look is needed once the window is up")
    local w = GoopKOSRecentWindow
    for _, b in ipairs(w.buttons) do if b:IsShown() then try("tick a killer", b.scripts.OnClick, b) end end
    try("Camped me", w.tag_camp.scripts.OnClick, w.tag_camp)
    assert(w.log.label.text == "Log 2 killers", w.log.label.text)
    try("Log", w.log.scripts.OnClick, w.log)
    assert(not w:IsShown(), "logging closes the window")
    assert(#GoopKOSDB.incidents == 2, "both killers logged, got " .. #GoopKOSDB.incidents)
    now = now + 90; fire("PLAYER_UNGHOST"); fire("PLAYER_ALIVE")
    assert(GoopKOSDB.incidents[1].dead == 90, "time dead filled in for the camp tag")`);
  assert.deepEqual(t.errors(), []);
  assert.ok(!t.printed().some((l) => /nobody to pick/.test(l)), "no hint when the window opened");
});

test("dying with nobody seen: looks a second time, then says why no window came, and how to log it by hand", () => {
  const t = boot();
  t.run(`fire("PLAYER_DEAD"); runTimers(1)
    assert(not (GoopKOSRecentWindow and GoopKOSRecentWindow:IsShown()), "nothing to show yet")
    assert(#timers == 1, "a second look is scheduled")
    runTimers(1)`);
  assert.deepEqual(t.errors(), []);
  const hint = t.printed().filter((l) => /nobody to pick/.test(l));
  assert.equal(hint.length, 1, "one line of explanation");
  assert.match(hint[0], /\/kos add Name/);
  assert.match(hint[0], /nameplates on/, "and the likely reason, when enemy nameplates are off");

  // Dying again straight away does not repeat it (corpse runs in a bad zone).
  t.run(`printed = {}; fire("PLAYER_DEAD"); runTimers(3)`);
  assert.ok(!t.printed().some((l) => /nobody to pick/.test(l)), "not again within five minutes");
});

test("dying: an enemy who shows up in the recap on the second look still opens the window", () => {
  const t = boot();
  t.run(`
    local events = {}
    C_DeathRecap = { GetRecapEvents = function(id) if id == 7 then return events end return {} end }
    fire("PLAYER_DEAD"); runTimers(1)       -- first look: the recap is not in yet
    assert(not (GoopKOSRecentWindow and GoopKOSRecentWindow:IsShown()))
    events[1] = { sourceGUID = "Player-1-0000ABCD", sourceName = "Late Rogue" }
    runTimers(1)                             -- second look
    assert(GoopKOSRecentWindow:IsShown(), "the window opens on the second look")
    assert(textOnScreen("Late Rogue"), "with the name from the recap")`);
  assert.deepEqual(t.errors(), []);
  assert.ok(!t.printed().some((l) => /nobody to pick/.test(l)));
});

test("nameplates off: a ganker the game knows nothing about still comes from the recap; a known friend does not", () => {
  const t = boot();
  t.run(`
    -- Nothing targeted, no nameplates: the recap is all we have.
    GetPlayerInfoByGUID = function(guid)
      if guid == "Player-1-FRIEND" then return "Mage", "MAGE", "Human", "Human" end
      return nil   -- never seen: the game has no class or race for them
    end
    C_DeathRecap = { GetRecapEvents = function(id)
      if id ~= 5 then return {} end
      return {
        { sourceGUID = "Player-1-STRANGER", sourceName = "Unseen Rogue" },
        { sourceGUID = "Player-1-STRANGER", sourceName = "Unseen Rogue" },
        { sourceGUID = "Player-1-FRIEND", sourceName = "Friendly Mage" },
        { sourceGUID = "Creature-0-1-2", sourceName = "Boar" },
      }
    end }
    assert(#KOS:RecentEnemies() == 0, "nobody was seen")
    fire("PLAYER_DEAD"); runTimers(1)
    assert(GoopKOSRecentWindow and GoopKOSRecentWindow:IsShown(), "the window opens from the recap alone")
    assert(textOnScreen("Unseen Rogue"), "the unknown player who hit us is offered")
    assert(not textOnScreen("Friendly Mage") and not textOnScreen("Boar"), "our own side and monsters are not")
    local w = GoopKOSRecentWindow
    assert(w.log.label.text == "Log 1 killer", "and is already ticked: " .. w.log.label.text)
    try("Log", w.log.scripts.OnClick, w.log)
    assert(#GoopKOSDB.incidents == 1 and GoopKOSDB.incidents[1].name == "Unseen Rogue" and GoopKOSDB.incidents[1].kind == "killed_me")`);
  assert.deepEqual(t.errors(), []);
});

test("dying to monsters only (the recap says so) stays quiet", () => {
  const t = boot();
  t.run(`C_DeathRecap = { GetRecapEvents = function(id) if id == 3 then return { { sourceGUID = "Creature-0-1-2", sourceName = "Boar" } } end return {} end }
    fire("PLAYER_DEAD"); runTimers(3)`);
  assert.deepEqual(t.errors(), []);
  assert.ok(!t.printed().some((l) => /nobody to pick/.test(l)), "no line for a plain PvE death");
});

test("a recap already used for one death is not offered again for the next", () => {
  const t = boot();
  t.run(`C_DeathRecap = { GetRecapEvents = function(id) if id == 7 then return { { sourceGUID = "Player-1-0000ABCD", sourceName = "Old Killer" } } end return {} end }
    fire("PLAYER_DEAD"); runTimers(1)
    assert(GoopKOSRecentWindow:IsShown() and textOnScreen("Old Killer"))
    GoopKOSRecentWindow:Hide()
    now = now + 600; fire("PLAYER_DEAD"); runTimers(3)   -- a new death, and the game has no new recap yet
    assert(not GoopKOSRecentWindow:IsShown(), "the earlier death's killer is not shown as this one's")`);
  assert.deepEqual(t.errors(), []);
});

test("a window that fails to build says so in chat and works again once the cause is gone", () => {
  const t = boot();
  t.run(`realCreateFrame = CreateFrame
    local n = 0
    CreateFrame = function(...) n = n + 1; if n > 3 then error("boom from the game client") end return realCreateFrame(...) end
    slash("open")`);
  assert.deepEqual(t.errors(), [], "the error is caught, not thrown at the player");
  assert.ok(t.printed().some((l) => /window could not be built.*boom from the game client/.test(l)), t.printed().join("\n"));
  t.run(`CreateFrame = realCreateFrame; slash("open")
    assert(GoopKOSMainWindow:IsShown(), "the next try builds a clean window")`);

  t.run(`printed = {}; units.target = { name = "Gank Face", faction = "Horde" }; fire("PLAYER_TARGET_CHANGED")
    CreateFrame = function() error("boom again") end
    fire("PLAYER_DEAD"); runTimers(3)`);
  assert.deepEqual(t.errors(), []);
  assert.ok(t.printed().some((l) => /could not be built.*boom again/.test(l)), t.printed().join("\n"));
  t.run(`CreateFrame = realCreateFrame; slash("death")
    assert(GoopKOSRecentWindow:IsShown(), "and the death window builds once it can")`);
  assert.deepEqual(t.errors(), []);
});

/** Every visible region under a window that ends up outside it, as text. */
const OUTSIDE = (windowName) => `
  local win = _G["${windowName}"]
  local frame = rectOf(win)
  outside = {}
  local function under(o) local p = o; while p do if p == win then return true end p = p.parent end return false end
  for _, o in ipairs(allRegions) do
    if o ~= win and under(o) and o:IsVisible() and (o.kind ~= "FontString" or plain(o.text) ~= "") then
      local r = rectOf(o)
      if r and (r.l < frame.l - 1 or r.r > frame.r + 1 or r.t > frame.t + 1 or r.b < frame.b - 1) then
        outside[#outside + 1] = (o.kind == "FontString" and plain(o.text):sub(1, 50) or o.kind)
          .. string.format(" [%d..%d across, %d..%d down; the window is %d by %d]",
            r.l - frame.l, r.r - frame.l, frame.t - r.t, frame.t - r.b, frame.r - frame.l, frame.t - frame.b)
      end
    end
  end
`;

test("layout: nothing on any tab, with an empty or a full list, falls outside the window", () => {
  const t = boot();
  const outside = () => {
    t.run(OUTSIDE("GoopKOSMainWindow"));
    const n = Number(t.str("#outside"));
    return Array.from({ length: n }, (_, i) => t.str(`outside[${i + 1}]`));
  };
  for (const pass of ["empty", "full"]) {
    if (pass === "full") t.run(SOME_HISTORY);
    for (const key of Object.keys(TABS)) {
      t.run(`if GoopKOSMainWindow and GoopKOSMainWindow:IsShown() then GoopKOSMainWindow:Hide() end
        KOS:ToggleWindow("${key}"); tick()
        -- select the first row, so the detail text and the buttons under the list are filled in
        for _, f in ipairs(allFrames) do if f.kind == "Button" and f.item and f:IsVisible() then f.scripts.OnClick(f); break end end`);
      assert.deepEqual(outside(), [], `${key} tab, ${pass} list`);
    }
  }
  assert.deepEqual(t.errors(), []);
});

test("layout: the death window, the Revenge? box, the hunt tracker, banners and profiles stay inside their frames", () => {
  const t = boot();
  t.run(SOME_HISTORY);
  const check = (name, code) => {
    t.run(code);
    t.run(OUTSIDE(name));
    const n = Number(t.str("#outside"));
    assert.deepEqual(Array.from({ length: n }, (_, i) => t.str(`outside[${i + 1}]`)), [], name);
  };
  check("GoopKOSRecentWindow", `units.target = { name = "Gank Face", faction = "Horde" }; fire("PLAYER_TARGET_CHANGED")
    units.nameplate1 = { name = "Stabby Mcstabface Longname", faction = "Horde" }; fire("NAME_PLATE_UNIT_ADDED", "nameplate1")
    fire("PLAYER_DEAD"); runTimers(1)`);
  check("GoopKOSRecentWindow", `GoopKOSRecentWindow:Hide(); slash("recent")`);
  check("GoopKOSRevengePrompt", `units.target = { name = "Gank Face", faction = "Horde", dead = true }
    fire("PLAYER_REGEN_DISABLED"); fire("PLAYER_TARGET_CHANGED")`);
  check("GoopKOSHunt", `KOS.Hunt.Refresh()`);
  check("GoopKOSToast", `KOS.Toast("MOST WANTED  #1", "Example Enemy With A Long Name    +12 pts    25g in gold", "alert"); tick()`);
  check("GoopKOSProfileWindow", `KOS.Profile.ShowEnemy("Gank Face"); tick()`);
  check("GoopKOSProfileWindow", `KOS.Profile.ShowPlayer(KOS:Leaderboard("players", "all").rows[1]); tick()`);
  assert.deepEqual(t.errors(), []);
});
