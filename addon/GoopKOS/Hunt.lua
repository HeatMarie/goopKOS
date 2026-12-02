local ADDON_NAME, KOS = ...

-- The hunt is a commitment. You pick someone on the list and say "I'm on it":
--   * your crew sees it ("Heat is hunting Ccc"), so nobody doubles up by accident
--   * everyone's addon watches for your target; when any of them lays eyes on
--     them, you get a banner with the zone, live
--   * a small tracker on screen follows ONLY your hunt (and what friends are
--     hunting). Nothing about where people used to be: a sighting only counts
--     while it is fresh, then it is gone
--   * the hunt ends when your target dies to us, when you stop, or after 2 hours
--
-- Our own frame only. We read units the game hands to every addon (nameplates,
-- target, mouseover), never the combat log, and stay quiet in instances.

local H = {}
KOS.Hunt = H

local C, HEX = KOS.UI.C, KOS.UI.HEX

local HUNT_FOR     = 2 * 3600   -- a hunt lasts this long unless renewed
local FRESH        = 120        -- seconds a sighting counts as "right now"
local SHARE_EVERY  = 30         -- seconds between broadcasts of the same sighting
local SAVE_EVERY   = 5
local PING_EVERY   = 90         -- seconds before "your target" banners again
local ROWS         = 3
local ROW_H        = 36

local function key(name) return (name or ""):lower() end
local function me() return KOS.FullName("player") end
local function inInstance() return IsInInstance and IsInInstance() and true or false end
local function clean(v) return (tostring(v or ""):gsub("[\t\n\\]", " ")) end

--- Someone we have a grievance with (not just a name that appeared in a revenge).
local function onList(name)
  local e = name and KOS:EnemyInfo(name)
  return (e and (e.theirs or 0) > 0) and e or nil
end

local function hunts()
  GoopKOSDB.hunts = GoopKOSDB.hunts or {}
  return GoopKOSDB.hunts
end

local function duration(s)
  s = math.floor(s)
  if s < 60 then return s .. "s" end
  if s < 3600 then return math.floor(s / 60) .. "m" end
  return math.floor(s / 3600) .. "h " .. math.floor((s % 3600) / 60) .. "m"
end

H.Duration = function(s) return duration(s) end

-- ===================================================================
-- Where we are (only used to point at a FRESH sighting)
-- ===================================================================

local function myPosition()
  if not (C_Map and C_Map.GetBestMapForUnit and C_Map.GetPlayerMapPosition) then return nil end
  local ok, m = pcall(C_Map.GetBestMapForUnit, "player")
  if not ok or not m then return nil end
  local ok2, pos = pcall(C_Map.GetPlayerMapPosition, m, "player")
  if not ok2 or not pos or not pos.GetXY then return nil end
  local x, y = pos:GetXY()
  if not x or not y or (x == 0 and y == 0) then return nil end
  return m, x, y
end

--- Compass word and a distance word (close / near / far) from one map spot to
--- another. Map y grows downward, so north is -y.
function H.Compass(fromX, fromY, toX, toY)
  local dx, dy = toX - fromX, toY - fromY
  local dist = math.sqrt(dx * dx + dy * dy)
  if dist < 0.02 then return "HERE", "close" end
  local atan2 = math.atan2 or function(y, x) return math.atan(y, x) end
  local deg = math.deg(atan2(dx, -dy))
  local names = { "N", "NE", "E", "SE", "S", "SW", "W", "NW" }
  return names[math.floor(((deg + 22.5) % 360) / 45) + 1],
    (dist < 0.08 and "close") or (dist < 0.25 and "near") or "far"
end

-- ===================================================================
-- Commitments
-- ===================================================================

--- Every hunt still running: { hunter, target, since, exp, mine } newest first.
--- Mine is always first. Expired ones are dropped as we look.
function H.Active()
  local out, now, mine = {}, time(), key(me())
  for k, h in pairs(hunts()) do
    if type(h) ~= "table" or (h.exp or 0) <= now then
      hunts()[k] = nil
    else
      out[#out + 1] = { hunter = h.hunter, target = h.target, since = h.since, exp = h.exp, mine = (k == mine) }
    end
  end
  table.sort(out, function(a, b)
    if a.mine ~= b.mine then return a.mine end
    return a.since > b.since
  end)
  return out
end

--- My own hunt, or nil.
function H.Mine()
  for _, h in ipairs(H.Active()) do if h.mine then return h end end
  return nil
end

--- Is this the person I am hunting right now?
function H.IsMyTarget(name)
  local mine = H.Mine()
  return mine ~= nil and key(mine.target) == key(name)
end

--- What finishing a hunt is worth on top of the bounty.
function H.Bonus() return KOS.RULES.claim.huntBonus end

--- Is anybody hunting this person? Returns the hunt (mine first) or nil.
function H.HuntedBy(name)
  for _, h in ipairs(H.Active()) do
    if key(h.target) == key(name) then return h end
  end
  return nil
end

local function announce(hunter, target, since, exp)
  if KOS.SendRaw then
    KOS:SendRaw("v1\tHUNT\t" .. clean(hunter) .. "\t" .. clean(target) .. "\t" .. (since or "") .. "\t" .. (exp or ""))
  end
end

--- "I'm on it." Returns true, or false and why.
function H.Commit(name)
  local e = onList(name)
  if not e then return false, "not on the KOS list" end
  local mine = H.Mine()
  if mine and key(mine.target) == key(e.name) then return false, "already hunting them" end
  local now = time()
  local h = { hunter = me(), target = e.name, since = now, exp = now + HUNT_FOR }
  hunts()[key(me())] = h
  announce(h.hunter, h.target, h.since, h.exp)
  if KOS.Toast then
    KOS.Toast("HUNT STARTED", e.name .. "    +" .. (e.bounty + H.Bonus()) .. " pts if you finish it"
      .. "    (bounty " .. e.bounty .. " + hunt bonus " .. H.Bonus() .. ")", "alert")
  end
  H.Refresh()
  if KOS.RefreshWindow then KOS:RefreshWindow() end
  return true
end

--- Give up the hunt. Returns true when there was one.
function H.Stop()
  local mine = H.Mine()
  if not mine then return false end
  hunts()[key(me())] = nil
  announce(me(), "", nil, nil)
  H.Refresh()
  if KOS.RefreshWindow then KOS:RefreshWindow() end
  return true
end

--- A HUNT message from a friend: hunter, target, since, exp. An empty target
--- means they stopped. Returns true when it changed anything.
function H.ReceiveHunt(body, sender)
  local hunter, target, since, exp = (body or ""):match("^([^\t]*)\t([^\t]*)\t?([^\t]*)\t?([^\t]*)")
  if not hunter or hunter == "" or #hunter > 60 or #(target or "") > 60 then return false end
  if key(hunter) == key(me()) then return false end
  local now = time()
  if target == "" then
    local had = hunts()[key(hunter)] ~= nil
    hunts()[key(hunter)] = nil
    if had then H.Refresh(); if KOS.RefreshWindow then KOS:RefreshWindow() end end
    return had
  end
  since, exp = tonumber(since), tonumber(exp)
  if not since or not exp or exp <= now or exp > now + 4 * 3600 or since > now + 60 then return false end
  local e = onList(target)
  if not e then return false end
  local held = hunts()[key(hunter)]
  if held and held.since >= since then return false end

  hunts()[key(hunter)] = { hunter = hunter, target = e.name, since = since, exp = exp }
  if KOS.Toast and not inInstance() then
    KOS.Toast("HUNT", hunter .. " is hunting " .. e.name .. "    +" .. e.bounty .. " pts", "info")
  end
  H.Refresh()
  if KOS.RefreshWindow then KOS:RefreshWindow() end
  return true
end

--- A kill on someone (ours or a friend's) ends every hunt on them.
--- Called from where revenge entries are logged and received.
function H.AfterRevenge(entry)
  if type(entry) ~= "table" or not entry.name then return end
  local mine = H.Mine()
  local was = mine and key(mine.target) == key(entry.name) and mine or nil
  local ended = false
  for k, h in pairs(hunts()) do
    if type(h) == "table" and key(h.target) == key(entry.name) then hunts()[k] = nil; ended = true end
  end
  if was and KOS.Toast then
    if key(entry.reportedBy) == key(me()) then
      KOS.Toast("HUNT COMPLETE", entry.name .. " is down after " .. duration(time() - was.since)
        .. "    hunt bonus +" .. H.Bonus(), "win")
    else
      KOS.Toast("HUNT OVER", (entry.reportedBy or "A friend") .. " got " .. entry.name, "info")
    end
  end
  if ended then H.Refresh() end
end

-- ===================================================================
-- Sightings: only the fresh ones matter
-- ===================================================================

local seen, lastShared, lastPing = {}, {}, {}

--- The last time we or a friend saw this person, if it was just now:
--- { t, zone, m, x, y, by } or nil. Stale sightings are never returned.
function H.Fresh(name)
  local s = seen[key(name)]
  if not s or time() - s.t > FRESH then return nil end
  return s
end

local function ping(name, s, who)
  local mine = H.Mine()
  if not mine or key(mine.target) ~= key(name) then return end
  local k = key(name)
  if time() - (lastPing[k] or 0) < PING_EVERY then return end
  lastPing[k] = time()
  if KOS.Toast then
    KOS.Toast("YOUR TARGET", name .. "  in " .. (s.zone or "somewhere")
      .. (who and ("    seen by " .. who) or "    right here, right now"), "alert")
  end
end

--- Called with a unit token for anything we look at. If somebody is hunting
--- this person, remember the sighting, tell the crew, and ping ourselves when
--- it is our own target. Returns true when it was a hunted target.
function H.Seen(unit)
  if not unit or not UnitExists(unit) or not UnitIsPlayer(unit) then return false end
  if not KOS.IsEnemyFaction(unit) or inInstance() then return false end
  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return false end
  if not H.HuntedBy(name) then return false end

  local now = time()
  local held = seen[key(name)]
  if held and held.by == me() and now - held.t < SAVE_EVERY then return true end
  local zone = GetRealZoneText and GetRealZoneText() or GetZoneText and GetZoneText() or nil
  if zone == "" then zone = nil end
  local m, x, y = myPosition()
  local s = { t = now, zone = zone, m = m, x = x, y = y, by = me() }
  seen[key(name)] = s

  if KOS.SendRaw and now - (lastShared[key(name)] or 0) >= SHARE_EVERY then
    lastShared[key(name)] = now
    KOS:SendRaw("v1\tSEEN\t" .. clean(name) .. "\t" .. clean(zone) .. "\t" .. now
      .. "\t" .. (m or "") .. "\t" .. (x and math.floor(x * 1000 + 0.5) or "")
      .. "\t" .. (y and math.floor(y * 1000 + 0.5) or ""))
  end
  ping(name, s, nil)
  H.Refresh()
  return true
end

--- A SEEN message from a friend. Kept only for people somebody is hunting, and
--- only while fresh. Returns true when it was kept.
function H.Receive(body, sender)
  local name, zone, t, m, x, y = (body or ""):match("^([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t?([^\t]*)")
  t = tonumber(t)
  if not name or name == "" or #name > 60 or not t then return false end
  local now = time()
  if t > now + 60 or now - t > FRESH then return false end
  if not H.HuntedBy(name) then return false end
  local held = seen[key(name)]
  if held and held.t >= t then return false end

  local s = { t = t, zone = (zone ~= "" and #zone <= 60) and zone or nil, by = sender }
  m, x, y = tonumber(m), tonumber(x), tonumber(y)
  if m and x and y and x >= 0 and x <= 1000 and y >= 0 and y <= 1000 then
    s.m, s.x, s.y = m, x / 1000, y / 1000
  end
  seen[key(name)] = s
  if not inInstance() then ping(name, s, sender) end
  H.Refresh()
  return true
end

-- ===================================================================
-- The tracker
-- ===================================================================

--- What the tracker shows: my hunt first, then friends' (up to 3 rows).
--- { hunter, target, mine, bounty, class, since, exp, live, where } each.
function H.Rows()
  local out = {}
  for _, h in ipairs(H.Active()) do
    if #out >= ROWS then break end
    local e = KOS:EnemyInfo(h.target)
    local row = { hunter = h.hunter, target = h.target, mine = h.mine, since = h.since, exp = h.exp,
      bounty = e and e.bounty or 0, class = e and e.class }
    local s = H.Fresh(h.target)
    if s then
      row.live = s
      if s.m and s.x and s.y then
        local m, x, y = myPosition()
        if m == s.m then
          local word, far = H.Compass(x, y, s.x, s.y)
          row.where = word == "HERE" and "right here" or (word .. ", " .. far)
        end
      end
    end
    out[#out + 1] = row
  end
  return out
end

local frame

local function build()
  local f = CreateFrame("Frame", "GoopKOSHunt", UIParent, "BackdropTemplate")
  f:SetSize(260, 30 + ROWS * ROW_H)
  f:SetFrameStrata("MEDIUM")
  f:SetClampedToScreen(true)
  f:SetMovable(true)
  f:EnableMouse(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local point, _, rel, x, y = self:GetPoint()
    GoopKOSDB.huntPos = { point, rel, x, y }
  end)
  f:SetBackdrop({ bgFile = KOS.UI.FLAT, edgeFile = KOS.UI.FLAT, edgeSize = 1 })
  f:SetBackdropColor(C.bg[1], C.bg[2], C.bg[3], 0.85)
  f:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1)

  local pos = GoopKOSDB.huntPos
  if type(pos) == "table" and pos[1] then
    f:SetPoint(pos[1], UIParent, pos[2] or pos[1], pos[3] or 0, pos[4] or 0)
  else
    f:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", -20, -240)
  end

  local line = f:CreateTexture(nil, "ARTWORK")
  line:SetColorTexture(C.pink[1], C.pink[2], C.pink[3], 1)
  line:SetPoint("TOPLEFT", 1, -1)
  line:SetPoint("TOPRIGHT", -1, -1)
  line:SetHeight(2)

  f.title = f:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  f.title:SetPoint("TOPLEFT", 10, -8)
  f.title:SetText(HEX.pink .. "THE HUNT|r")

  local stop = CreateFrame("Button", nil, f)
  stop:SetSize(60, 16)
  stop:SetPoint("TOPRIGHT", -6, -6)
  stop.label = stop:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  stop.label:SetPoint("RIGHT")
  stop.label:SetText(HEX.dim .. "give up|r")
  stop:SetScript("OnClick", function() H.Stop() end)
  f.stop = stop

  f.rows = {}
  for i = 1, ROWS do
    local r = {}
    r.stripe = f:CreateTexture(nil, "ARTWORK")
    r.stripe:SetSize(3, ROW_H - 6)
    r.stripe:SetPoint("TOPLEFT", 8, -(24 + (i - 1) * ROW_H))
    r.top = f:CreateFontString(nil, "OVERLAY", "GameFontNormal")
    r.top:SetPoint("TOPLEFT", 18, -(24 + (i - 1) * ROW_H))
    r.top:SetWidth(236)
    r.top:SetJustifyH("LEFT")
    r.top:SetWordWrap(false)
    r.sub = f:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    r.sub:SetPoint("TOPLEFT", 18, -(24 + (i - 1) * ROW_H + 15))
    r.sub:SetWidth(236)
    r.sub:SetJustifyH("LEFT")
    r.sub:SetWordWrap(false)
    f.rows[i] = r
  end

  f:SetScript("OnUpdate", function(self, dt)
    self.acc = (self.acc or 0) + dt
    if self.acc < 1 then return end
    self.acc = 0
    H.Refresh()
  end)
  f:Hide()
  return f
end

function H.Wanted() return KOS.Option("huntOff") and not inInstance() end

--- Redraw the tracker; it exists only while somebody is hunting.
function H.Refresh()
  local rows = H.Wanted() and H.Rows() or {}
  if #rows == 0 then
    if frame then frame:Hide() end
    return
  end
  if not frame then frame = build() end

  local now = time()
  frame:SetHeight(30 + #rows * ROW_H)
  frame.stop:SetShown(rows[1].mine)
  for i = 1, ROWS do
    local r, row = frame.rows[i], rows[i]
    if row then
      local who = row.mine and (HEX.pink .. "YOU|r") or (HEX.cyan .. row.hunter .. "|r")
      r.top:SetText(who .. HEX.dim .. "  >  |r" .. KOS.ClassColored(row.target, row.class)
        .. "  " .. HEX.green .. "+" .. row.bounty .. "|r")
      local c
      if row.live then
        c = C.green
        r.sub:SetText(HEX.green .. "SPOTTED " .. duration(now - row.live.t) .. " ago|r"
          .. HEX.grey .. "  " .. (row.live.zone or "somewhere") .. "|r"
          .. (row.where and ("  " .. HEX.cyan .. row.where .. "|r") or ""))
      else
        c = row.mine and C.pink or C.dim
        r.sub:SetText(HEX.grey .. "hunting " .. duration(now - row.since) .. "  ·  no sign of them  ·  "
          .. duration(row.exp - now) .. " left|r")
      end
      r.stripe:SetColorTexture(c[1], c[2], c[3], 1)
      r.stripe:Show(); r.top:Show(); r.sub:Show()
    else
      r.stripe:Hide(); r.top:Hide(); r.sub:Hide()
    end
  end
  frame:Show()
end

--- Show or hide the tracker (the hunts keep running). Returns the new state.
function H.ToggleTracker()
  GoopKOSDB.huntOff = KOS.Option("huntOff") and true or nil
  H.Refresh()
  return KOS.Option("huntOff")
end

--- /kos hunt ... Returns true when the text was ours.
--- hunt            hunt your target (or show where the hunt stands)
--- hunt Name       hunt someone by name
--- hunt stop       give up
--- hunt show|hide  the on-screen tracker
function H.Slash(msg)
  local say = KOS.Say
  local arg = msg == "hunt" and "" or msg:match("^hunt%s+(.*)$")
  if not arg then return false end

  if arg == "stop" or arg == "cancel" or arg == "give up" then
    say(H.Stop() and "hunt called off." or "you are not hunting anyone.")
  elseif arg == "show" or arg == "hide" then
    GoopKOSDB.huntOff = (arg == "hide") or nil
    H.Refresh()
    say("Hunt tracker " .. (arg == "show" and "on" or "off") .. ".")
  else
    local name = arg:gsub('^"(.-)"$', "%1")
    if name == "" then
      if UnitExists("target") and UnitIsPlayer("target") and KOS.IsEnemyFaction("target") then
        name = KOS.FullName("target")
      else
        local mine = H.Mine()
        if mine then
          say("hunting " .. mine.target .. " for " .. duration(time() - mine.since)
            .. ", " .. duration(mine.exp - time()) .. " left. /kos hunt stop to give up.")
        else
          say("who are you hunting? Target an enemy and type /kos hunt, or /kos hunt Name.")
        end
        return true
      end
    end
    if not name or (issecretvalue and issecretvalue(name)) then return true end
    if not KOS:Lookup(name) and not name:find("%s") then
      local spaced = name:gsub("%-", " ")
      if KOS:Lookup(spaced) then name = spaced end
    end
    local ok, why = H.Commit(name)
    if not ok then say(name .. ": " .. why .. ".") end
  end
  return true
end

-- ===================================================================
-- Events
-- ===================================================================

local f = CreateFrame("Frame")
f:RegisterEvent("NAME_PLATE_UNIT_ADDED")
f:RegisterEvent("PLAYER_TARGET_CHANGED")
f:RegisterEvent("UPDATE_MOUSEOVER_UNIT")
f:RegisterEvent("PLAYER_ENTERING_WORLD")
f:SetScript("OnEvent", function(_, event, unit)
  if event == "NAME_PLATE_UNIT_ADDED" then H.Seen(unit)
  elseif event == "PLAYER_TARGET_CHANGED" then H.Seen("target")
  elseif event == "UPDATE_MOUSEOVER_UNIT" then H.Seen("mouseover")
  else
    -- Entering or leaving a battleground hides or brings back the tracker; also
    -- tell the crew about a hunt that is still running (they may have just logged in).
    if C_Timer and C_Timer.After then C_Timer.After(8, function()
      local mine = H.Mine()
      if mine then announce(mine.hunter, mine.target, mine.since, mine.exp) end
      H.Refresh()
    end) else H.Refresh() end
  end
end)
