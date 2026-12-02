local ADDON_NAME, KOS = ...

-- The game talking back. A banner (and a sound) drops from the top of the screen
-- when something happens that matters to the bounty game:
--   a Most Wanted enemy shows up near you (nameplate, target, mouseover)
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

local function ping(kind)
  if not soundOn() or not PlaySound then return end
  local ids = SOUNDKIT or {}
  -- pcall: if the id means nothing on this client, silence beats an error
  pcall(PlaySound, kind == "win" and (ids.LEVELUP or 888) or (ids.RAID_WARNING or 8959))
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
  if not e or not e.onBoard then return false end

  local k, t = name:lower(), time()
  if lastAlert[k] and t - lastAlert[k] < COOLDOWN then return false end
  lastAlert[k] = t

  local pool = KOS.Ledger and KOS.Ledger.PoolFor(name)
  KOS.Toast("MOST WANTED  #" .. e.boardRank,
    name .. "    +" .. e.bounty .. " pts" .. (pool and ("    " .. KOS.Ledger.Money(pool.total) .. " in gold") or ""),
    "alert")
  return true
end

local f = CreateFrame("Frame")
f:RegisterEvent("NAME_PLATE_UNIT_ADDED")
f:RegisterEvent("PLAYER_TARGET_CHANGED")
f:RegisterEvent("UPDATE_MOUSEOVER_UNIT")
f:SetScript("OnEvent", function(_, event, unit)
  if event == "NAME_PLATE_UNIT_ADDED" then A.Spotted(unit)
  elseif event == "PLAYER_TARGET_CHANGED" then A.Spotted("target")
  else A.Spotted("mouseover") end
end)
