local ADDON_NAME, KOS = ...

-- The game talking back. A banner (and a sound) drops from the top of the screen
-- when something happens that matters to the bounty game:
--   a Most Wanted enemy shows up near you (nameplate, target, mouseover); anyone
--   else on the KOS list gets a calmer "KOS nearby" banner
--   you claim a bounty
--   you collect gold pledges, or owe some
--   a friend puts gold on someone
--
-- Our own frame only. We only look at units the game already hands to every addon
-- (nameplates, target, mouseover); nothing here touches Blizzard's frames and
-- nothing reads the combat log. Skipped inside instances and battlegrounds.

local A = {}
KOS.Alerts = A

local SHOW   = 4.5     -- seconds on screen
local FADE_IN, FADE_OUT = 0.15, 0.6
local COOLDOWN = 120   -- seconds before the same enemy can alert again
local MAX_QUEUE = 4

local C = KOS.UI.C
local KINDS = {
  alert = { C.pink[1], C.pink[2], C.pink[3] },     -- somebody dangerous
  win   = { C.green[1], C.green[2], C.green[3] },  -- you got paid
  info  = { C.cyan[1], C.cyan[2], C.cyan[3] },     -- news
}

local frame, queue, shownFor = nil, {}, 0

local function on() return not (GoopKOSDB and GoopKOSDB.alertsOff) end
local function soundOn() return not (GoopKOSDB and GoopKOSDB.alertSoundOff) end

-- Three sounds: a level-up chime for money, the raid warning for somebody
-- dangerous, a lighter map ping for news (including "KOS nearby").
local function ping(kind)
  if not soundOn() or not PlaySound then return end
  local ids = SOUNDKIT or {}
  local id
  if kind == "win" then id = ids.LEVELUP or 888
  elseif kind == "alert" then id = ids.RAID_WARNING or 8959
  else id = ids.MAP_PING or 3175 end
  A.lastSound = id
  -- pcall: if the id means nothing on this client, silence beats an error
  pcall(PlaySound, id)
end

local function build()
  frame = CreateFrame("Frame", "GoopKOSToast", UIParent, "BackdropTemplate")
  frame:SetSize(400, 62)
  frame:SetPoint("TOP", UIParent, "TOP", 0, -150)
  frame:SetFrameStrata("FULLSCREEN_DIALOG")
  frame:EnableMouse(false)
  frame:SetBackdrop({ bgFile = KOS.UI.FLAT, edgeFile = KOS.UI.FLAT, edgeSize = 1 })
  frame:SetBackdropColor(C.bg[1], C.bg[2], C.bg[3], 0.94)

  frame.bar = frame:CreateTexture(nil, "ARTWORK")
  frame.bar:SetPoint("TOPLEFT", 1, -1)
  frame.bar:SetPoint("BOTTOMLEFT", 1, 1)
  frame.bar:SetWidth(6)

  frame.title = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
  frame.title:SetPoint("TOPLEFT", 20, -10)
  frame.title:SetWidth(370)
  frame.title:SetJustifyH("LEFT")
  frame.title:SetWordWrap(false)

  frame.sub = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  frame.sub:SetPoint("BOTTOMLEFT", 20, 10)
  frame.sub:SetWidth(370)
  frame.sub:SetJustifyH("LEFT")
  frame.sub:SetWordWrap(false)

  frame:SetScript("OnUpdate", function(self, dt)
    if not self.active then return end
    self.age = self.age + dt
    local a = 1
    if self.age < FADE_IN then a = self.age / FADE_IN
    elseif self.age > SHOW - FADE_OUT then a = math.max(0, (SHOW - self.age) / FADE_OUT) end
    self:SetAlpha(a)
    if self.age >= SHOW then
      self.active = false
      self:Hide()
      A.Next()
    end
  end)
  frame:Hide()
end

local function show(t)
  if not frame then build() end
  local c = KINDS[t.kind] or KINDS.info
  frame:SetBackdropBorderColor(c[1], c[2], c[3], 1)
  frame.bar:SetColorTexture(c[1], c[2], c[3], 1)
  frame.title:SetTextColor(c[1], c[2], c[3])
  frame.title:SetText(t.title)
  frame.sub:SetText(t.sub or "")
  frame.age, frame.active = 0, true
  frame:SetAlpha(0)
  frame:Show()
  ping(t.kind)
  A.current = t
end

--- Show the next waiting banner, if any.
function A.Next()
  A.current = nil
  local nextOne = table.remove(queue, 1)
  if nextOne then show(nextOne) end
end

--- Drop a banner. kind: "alert" (pink), "win" (green) or "info" (cyan).
--- Banners queue (up to 4 waiting) instead of covering each other.
function KOS.Toast(title, sub, kind)
  if not on() then return false end
  local t = { title = title, sub = sub, kind = kind or "info" }
  if A.current then
    if #queue < MAX_QUEUE then queue[#queue + 1] = t end
    return true
  end
  show(t)
  return true
end

-- ===================================================================
-- Most Wanted nearby
-- ===================================================================

local lastAlert = {}

--- Called with a unit token. Alerts when it is a Most Wanted enemy player we have
--- not just warned about. Returns true when a banner was raised.
function A.Spotted(unit)
  if not on() or not unit or not UnitExists(unit) or not UnitIsPlayer(unit) then return false end
  if not KOS.IsEnemyFaction(unit) then return false end
  if IsInInstance and IsInInstance() then return false end   -- battlegrounds, dungeons, arenas
  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return false end
  local e = KOS:EnemyInfo(name)
  if not e or e.theirs == 0 then return false end          -- not on the list
  if not e.onBoard and not KOS.Option("alertsKosOff") then return false end

  local k, t = name:lower(), time()
  if lastAlert[k] and t - lastAlert[k] < COOLDOWN then return false end
  lastAlert[k] = t

  local pool = KOS.Ledger and KOS.Ledger.PoolFor(name)
  if e.onBoard then
    KOS.Toast("MOST WANTED  #" .. e.boardRank,
      name .. "    +" .. e.bounty .. " pts" .. (pool and ("    " .. KOS.Ledger.Money(pool.total) .. " in gold") or ""),
      "alert")
  else
    -- Anyone else on the KOS list: a calmer banner, same idea.
    KOS.Toast("KOS NEARBY",
      name .. "    " .. KOS.ScoreText(e.ours, e.theirs) .. " us/them"
        .. (e.threatTier and ("    " .. e.threatTier) or "")
        .. (pool and ("    " .. KOS.Ledger.Money(pool.total) .. " in gold") or ""),
      "info")
  end
  return true
end

-- ===================================================================
-- Close, not just targeted
-- ===================================================================
-- An addon cannot list "everyone near me". The game only hands us a unit when it
-- is targeted, under the mouse, or has a NAMEPLATE. So "close by" works exactly
-- as far as enemy nameplates do: with them off, only targeting or hovering finds
-- someone. The CVar below is the game's own "show enemy nameplates" switch (the V key).

--- Are enemy nameplates on? true, false, or nil when the client will not say.
function A.EnemyPlatesOn()
  if not GetCVar then return nil end
  local ok, v = pcall(GetCVar, "nameplateShowEnemies")
  if not ok or v == nil then return nil end
  return v == "1"
end

--- Switch them on or off. Returns true when it was done (not in combat).
function A.SetEnemyPlates(on)
  if not SetCVar then return false end
  if InCombatLockdown and InCombatLockdown() then return false end
  return (pcall(SetCVar, "nameplateShowEnemies", on and "1" or "0"))
end

-- A plate appearing makes a short sound of its own, at most every 30 seconds per
-- person, and never on top of a banner that just played one.
local lastChirp = {}
local CHIRP_EVERY = 30

--- Called when a [KOS] badge first appears on a plate. Returns true when it sounded.
function A.Chirp(unit, worth)
  if not soundOn() or not unit or not UnitExists(unit) then return false end
  if IsInInstance and IsInInstance() then return false end
  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return false end
  local k, t = name:lower(), time()
  if lastAlert[k] and t - lastAlert[k] <= 2 then return false end      -- the banner already made noise
  if lastChirp[k] and t - lastChirp[k] < CHIRP_EVERY then return false end
  lastChirp[k] = t
  ping((worth and worth >= 2) and "alert" or "info")
  return true
end

--- How far away nameplates are drawn, in yards (the game's own setting), or nil.
function A.PlateDistance()
  if not GetCVar then return nil end
  local ok, v = pcall(GetCVar, "nameplateMaxDistance")
  return ok and tonumber(v) or nil
end

local FAR = 60

--- Draw nameplates from farther away, or put the old distance back. Remembers what
--- it was. Returns the distance the game now reports (it may refuse a high one),
--- or nil when it could not be changed (combat).
function A.SetFarPlates(on)
  if not SetCVar or (InCombatLockdown and InCombatLockdown()) then return nil end
  local now = A.PlateDistance()
  if on then
    if now and now < FAR then GoopKOSDB.plateDistanceWas = now end
    pcall(SetCVar, "nameplateMaxDistance", FAR)
  else
    pcall(SetCVar, "nameplateMaxDistance", GoopKOSDB.plateDistanceWas or 41)
    GoopKOSDB.plateDistanceWas = nil
  end
  return A.PlateDistance()
end

--- Why a banner did or did not come for this unit, in words (for /kos nearby).
function A.Explain(unit)
  if not on() then return "pop-up banners are switched off in Settings" end
  if not unit or not UnitExists(unit) then
    return "there is nobody there: target or mouse over an enemy player first"
      .. (A.EnemyPlatesOn() == false and ". Enemy nameplates are OFF, so someone merely close by is invisible to the addon. /kos nearby on turns them on" or "")
  end
  if not UnitIsPlayer(unit) then return "that is not a player" end
  if not KOS.IsEnemyFaction(unit) then
    return "that player is not an enemy faction (you are " .. tostring(UnitFactionGroup("player"))
      .. ", they are " .. tostring(UnitFactionGroup(unit)) .. ")"
  end
  if IsInInstance and IsInInstance() then return "you are in an instance or battleground: banners stay quiet there" end
  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return "the game is hiding that player's name right now (secret value)" end
  local e = KOS:EnemyInfo(name)
  if not e or e.theirs == 0 then return name .. " is not on your KOS list" end
  if not e.onBoard and not KOS.Option("alertsKosOff") then return name .. " is on the list but the 'anyone on the KOS list' banner is off in Settings" end
  local k = name:lower()
  if lastAlert[k] and time() - lastAlert[k] < COOLDOWN then
    return name .. " already got a banner " .. (time() - lastAlert[k]) .. "s ago (it waits " .. COOLDOWN .. "s before the next one)"
  end
  return name .. " should raise a banner now" .. (soundOn() and "" or " (sound is off in Settings)")
    .. (A.EnemyPlatesOn() == false and ". Note: enemy nameplates are OFF, so this only works when you target or hover. /kos nearby on turns them on" or "")
end

-- A one-time nudge: without enemy nameplates the banner only fires for a target.
local tipFrame = CreateFrame("Frame")
tipFrame:RegisterEvent("PLAYER_ENTERING_WORLD")
tipFrame:SetScript("OnEvent", function()
  tipFrame:UnregisterAllEvents()
  if not (C_Timer and C_Timer.After) then return end
  C_Timer.After(8, function()
    if not on() or GoopKOSDB.platesTipSeen or A.EnemyPlatesOn() ~= false then return end
    GoopKOSDB.platesTipSeen = true
    KOS.Say("enemy nameplates are off, so the KOS nearby banner only fires when you target or hover someone. "
      .. "Type /kos nearby on to turn enemy nameplates on (or press V).")
  end)
end)

local f = CreateFrame("Frame")
f:RegisterEvent("NAME_PLATE_UNIT_ADDED")
f:RegisterEvent("PLAYER_TARGET_CHANGED")
f:RegisterEvent("UPDATE_MOUSEOVER_UNIT")
f:SetScript("OnEvent", function(_, event, unit)
  if event == "NAME_PLATE_UNIT_ADDED" then A.Spotted(unit)
  elseif event == "PLAYER_TARGET_CHANGED" then A.Spotted("target")
  else A.Spotted("mouseover") end
end)
