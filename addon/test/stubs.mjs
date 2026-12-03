// The fake WoW API shared by the addon test suites (addon.test.mjs runs behavior
// tests on it, strict.test.mjs replaces the frames with a strict version).

export const PRELUDE = `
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
export const UI_STUBS = `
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
