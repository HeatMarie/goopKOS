local ADDON_NAME, KOS = ...

-- The payoff: anyone on the list gets a [KOS] badge over their nameplate,
-- so you never have to read the list while you are playing.
--
-- The badge is our own frame on the base nameplate, not a tweak to whatever
-- draws the health bar. Nameplate addons (EllesmereUI, Plater, ElvUI...)
-- replace or hide the default UnitFrame but still anchor to the base plate,
-- so this works with or without them.
--
-- Never write fields onto Blizzard's plate frames (plate.foo = ...) or call
-- setters on their regions. That taints them, and the next time Blizzard's
-- own code uses the plate for a protected action the game blocks it and
-- blames GoopKOS with the "blocked from an action" popup. Our badges live
-- in our own table, keyed by plate.

local BADGE_TEXT = "[KOS]"
local BADGE_SIZE = 16
local COLOR      = { 1.0, 0.48, 0.09 }

-- Where the badge sits: just above the name, where you are already looking. Plates
-- differ a lot (the default one, EllesmereUI, Plater...), so /kos badge nudges it.
local DEFAULT_POS = { point = "BOTTOM", rel = "TOP", x = 0, y = 40 }
local PRESETS = {
  below = { point = "TOP", rel = "BOTTOM", x = 0, y = -2 },
  above = { point = "BOTTOM", rel = "TOP", x = 0, y = 40 },
}
local STEP = 6

local function pos()
  local p = GoopKOSDB and GoopKOSDB.badgePos
  if type(p) == "table" and p.point and p.rel then return p end
  return DEFAULT_POS
end

local names  = {}
local badges = setmetatable({}, { __mode = "k" })

local function enabled()
  return not (GoopKOSDB and GoopKOSDB.platesOff)
end

local function badgeFor(plate)
  if badges[plate] then return badges[plate] end

  local badge = CreateFrame("Frame", nil, plate)
  badge:SetSize(1, 1)
  local p = pos()
  badge:SetPoint(p.point, plate, p.rel, p.x or 0, p.y or 0)
  badge:SetFrameLevel(plate:GetFrameLevel() + 100)

  local text = badge:CreateFontString(nil, "OVERLAY")
  text:SetFont(STANDARD_TEXT_FONT, BADGE_SIZE, "OUTLINE")
  text:SetTextColor(COLOR[1], COLOR[2], COLOR[3])
  text:SetText(BADGE_TEXT)
  text:SetPoint("CENTER")
  badge.text = text   -- our own frame, so it is safe to keep fields on it

  badge:Hide()
  badges[plate] = badge
  return badge
end

--- Move every badge to the saved position (after /kos badge ...).
local function replaceAll()
  local p = pos()
  for plate, badge in pairs(badges) do
    badge:ClearAllPoints()
    badge:SetPoint(p.point, plate, p.rel, p.x or 0, p.y or 0)
  end
end

--- /kos badge up|down|left|right|above|below|reset. Returns a sentence for chat.
function KOS:MoveBadge(what)
  local cur = pos()
  local p = { point = cur.point, rel = cur.rel, x = cur.x or 0, y = cur.y or 0 }
  if what == "reset" then p = nil
  elseif PRESETS[what] then p = { point = PRESETS[what].point, rel = PRESETS[what].rel, x = PRESETS[what].x, y = PRESETS[what].y }
  elseif what == "up" then p.y = p.y + STEP
  elseif what == "down" then p.y = p.y - STEP
  elseif what == "left" then p.x = p.x - STEP
  elseif what == "right" then p.x = p.x + STEP
  else return nil end
  GoopKOSDB.badgePos = p
  replaceAll()
  return what == "reset" and "badge back to the default spot (above the name)." or "badge moved."
end

function KOS:IsOnList(unit)
  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return false end
  return names[name:lower()] or false   -- the bounty on them, or false
end

function KOS:DecorateNameplate(unit)
  if not enabled() then return end
  local plate = C_NamePlate.GetNamePlateForUnit(unit)
  if not plate then return end
  -- Plates are recycled between units, so always set the state both ways.
  local badge = badgeFor(plate)
  local worth = KOS:IsOnList(unit)
  -- A fat bounty shows on the plate: [KOS +4].
  badge.text:SetText((worth and worth >= 2) and (BADGE_TEXT:sub(1, -2) .. " +" .. worth .. "]") or BADGE_TEXT)
  local wasShown = badge:IsShown()
  badge:SetShown(worth and true or false)
  -- Somebody on the list just walked into range: a short sound, even if the banner
  -- is resting. (The banner brings its own sound when it fires.)
  if worth and not wasShown and KOS.Alerts and KOS.Alerts.Chirp then KOS.Alerts.Chirp(unit, worth) end
end

function KOS:RefreshNameplates()
  names = self:ActiveNames()
  if not enabled() then
    for _, badge in pairs(badges) do badge:Hide() end
    return
  end
  for _, plate in ipairs(C_NamePlate.GetNamePlates() or {}) do
    local unit = plate.namePlateUnitToken or (plate.UnitFrame and plate.UnitFrame.unit)
    if unit then KOS:DecorateNameplate(unit) end
  end
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_LOGIN")
f:RegisterEvent("NAME_PLATE_UNIT_ADDED")
f:RegisterEvent("NAME_PLATE_UNIT_REMOVED")

f:SetScript("OnEvent", function(_, event, unit)
  if event == "PLAYER_LOGIN" then
    KOS:RefreshNameplates()
  elseif event == "NAME_PLATE_UNIT_ADDED" and unit then
    KOS:DecorateNameplate(unit)
  elseif event == "NAME_PLATE_UNIT_REMOVED" and unit then
    local plate = C_NamePlate.GetNamePlateForUnit(unit)
    if plate and badges[plate] then badges[plate]:Hide() end
  end
end)
