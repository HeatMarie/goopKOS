local ADDON_NAME, KOS = ...

-- Remembers the enemy players you've recently seen (target, mouseover, focus,
-- soft target, party targets, nameplates) so you can log one with a click
-- instead of typing a name.
-- When you die the window opens on its own: the killer is almost always
-- someone you just saw. Forever forbids the combat log, so this is the
-- closest we get to "who killed me".
--
-- Only our own frames and unit queries here; nothing touches the combat log
-- or Blizzard's frames.

local KEEP         = 8     -- enemies remembered / buttons in the window
local DEATH_WINDOW = 180   -- after a death, offer enemies seen in the last N seconds
local GOOP_GREEN   = "|cff7dff3a"

local recent = {}   -- newest first: { name, class, level, at }

local function remember(unit)
  if not UnitExists(unit) or not UnitIsPlayer(unit) or not KOS.IsEnemyFaction(unit) then return end
  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return end

  local _, class = UnitClass(unit)
  local level = UnitLevel(unit)
  if level == -1 then level = nil end

  local key = name:lower()
  for i = #recent, 1, -1 do
    if recent[i].name:lower() == key then table.remove(recent, i) end
  end
  table.insert(recent, 1, { name = name, class = class, level = level, at = time() })
  while #recent > KEEP do table.remove(recent) end
end

function KOS:RecentEnemies()
  return recent
end

-- Pounced: how weak were we when they first went for us? When an enemy player
-- first targets us we note our health %, and at death the killers carry it
-- (RULES.pounce turns it into extra threat). A first engagement stands for
-- ENGAGE_KEEP seconds, so a fight that drags on is still "when they began".
-- Unit queries only; no combat log.
local ENGAGE_KEEP = 600
local engaged = {}   -- lower name -> { at, hp }

local function ownHealthPercent()
  local hp, max = UnitHealth("player"), UnitHealthMax("player")
  if issecretvalue and (issecretvalue(hp) or issecretvalue(max)) then return nil end
  if type(hp) ~= "number" or type(max) ~= "number" or max <= 0 then return nil end
  return math.floor(hp * 100 / max)
end

local function noteEngagement(unit)
  if not unit or not UnitExists(unit) or not UnitIsPlayer(unit) or not KOS.IsEnemyFaction(unit) then return end
  local theirTarget = unit .. "target"
  if not UnitExists(theirTarget) then return end
  local onUs = UnitIsUnit(theirTarget, "player")
  if issecretvalue and issecretvalue(onUs) then return end
  if not onUs then return end
  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return end
  local key = name:lower()
  local held = engaged[key]
  if held and time() - held.at < ENGAGE_KEEP then return end   -- keep the first
  engaged[key] = { at = time(), hp = ownHealthPercent() }
end

--- Our health % when this enemy first engaged us, if we saw it lately.
function KOS.EngagedHp(name)
  local e = type(name) == "string" and engaged[name:lower()]
  if e and time() - e.at <= ENGAGE_KEEP then return e.hp end
  return nil
end

function KOS.ForgetEngagements() engaged = {} end

-- Death recap: the "killed by" breakdown WoW keeps for your last death. It
-- lists everyone who hit you, so a Horde player shows up even when the
-- monster you were fighting landed the killing blow. Forever may hide some
-- or all of it (secret values, or no C_DeathRecap at all); anything we
-- can't read is skipped and the window falls back on who we saw.
local lastRecap = 0

local function readable(v)
  return v ~= nil and not (issecretvalue and issecretvalue(v))
end

--- Recap ids that still have events, oldest first. Ids keep counting up
--- across deaths and WoW drops old ones (seen in game: 1-17 empty, 18-30+
--- filled), so scan from a little before the newest we know of until a long
--- run of empty ids.
function KOS.RecapIds()
  local ids = {}
  if not C_DeathRecap or not C_DeathRecap.GetRecapEvents then return ids end
  local empty = 0
  for id = math.max(1, lastRecap - 40), lastRecap + 2000 do
    local ok, ev = pcall(C_DeathRecap.GetRecapEvents, id)
    if ok and type(ev) == "table" and #ev > 0 then
      ids[#ids + 1] = id
      empty = 0
    else
      empty = empty + 1
      if #ids > 0 and empty >= 25 then break end
    end
  end
  if ids[#ids] then lastRecap = ids[#ids] end
  return ids
end

--- "player, enemy" / "player" / nil for a recap event source, for /kos recap.
function KOS.RecapSourceTag(e)
  local guid = e.sourceGUID
  if not readable(guid) or type(guid) ~= "string" then return "guid hidden" end
  if not guid:match("^Player%-") then return nil end
  return KOS.IsEnemyFaction(nil, guid) and "player, enemy" or "player"
end

--- Enemy players in the newest death recap, and what that recap was:
--- { id, onlyMobs } or nil when there is none to read. onlyMobs is true when every
--- hit came from something we could read and none of it was a player.
local function recapEnemies()
  local out = {}
  if not C_DeathRecap or not C_DeathRecap.GetRecapEvents then return out, nil end

  local ids = KOS.RecapIds()
  local newest = ids[#ids]
  if not newest then return out, nil end
  local ok, events = pcall(C_DeathRecap.GetRecapEvents, newest)
  if not ok or type(events) ~= "table" then return out, nil end

  local seen, onlyMobs = {}, #events > 0
  for _, e in ipairs(events) do
    local guid, name = e.sourceGUID, e.sourceName
    local isPlayer = readable(guid) and type(guid) == "string" and guid:match("^Player%-") ~= nil
    -- A hidden source could be anyone, so it is not "only monsters".
    if isPlayer or (guid ~= nil and not readable(guid)) then onlyMobs = false end
    -- Any player in the recap who is not known to be on our side counts. Asking for
    -- "known enemy" would lose exactly the people this is for: with nameplates off
    -- the game may know nothing about a ganker except that they hit you.
    if isPlayer and readable(name) and not KOS.IsKnownFriendly(guid) and not seen[name:lower()] then
      seen[name:lower()] = true
      local ok, _, class = pcall(GetPlayerInfoByGUID, guid)
      out[#out + 1] = { name = name, class = ok and class or nil, hitYou = true, at = time() }
    end
  end
  return out, { id = newest, onlyMobs = onlyMobs }
end

local function label(e)
  local text = e.name .. (e.level and ("  (" .. e.level .. ")") or "") .. (e.hitYou and "  - hit you" or "")
  local c = e.class and RAID_CLASS_COLORS and RAID_CLASS_COLORS[e.class]
  if c and c.colorStr then return "|c" .. c.colorStr .. text .. "|r" end
  return text
end

-- Look: flat dark panel, thin pink line on top, same palette as the site
-- (shared with the main window, see UI.lua).
local UI = KOS.UI
local WIDTH, ROW_H, HEAD_H = 280, 28, 34
local ORANGE = UI.HEX.orange
local TITLE  = UI.HEX.title
local CYAN   = UI.HEX.cyan
local C_FIELD, C_PINK, C_CYAN, C_DIM = UI.C.field, UI.C.pink, UI.C.cyan, UI.C.dim
local makePanel, flatButton = UI.Panel, UI.Button

local win

--- Redraw the ticks and the footer button for the "who killed you" window.
local function refreshPicks()
  if not win or not win.multi then return end
  local n = 0
  for i = 1, KEEP do
    local b = win.buttons[i]
    if b:IsShown() then
      local on = win.picked[b.entry.name:lower()]
      if on then n = n + 1 end
      b.tick:SetShown(on and true or false)
      b.box:SetBackdropBorderColor(on and 0.49 or C_DIM[1] * 0.6, on and 1 or C_DIM[2] * 0.6, on and 0.23 or C_DIM[3] * 0.6, 1)
      b.bg:SetColorTexture(on and 0.2 or C_FIELD[1], on and 0.1 or C_FIELD[2], on and 0.25 or C_FIELD[3], 1)
    end
  end
  win.log.label:SetText(n == 0 and "Pick everyone who got you" or ("Log " .. n .. (n == 1 and " killer" or " killers")))
end

local function build()
  win = makePanel("GoopKOSRecentWindow", WIDTH, HEAD_H + 8 + KEEP * ROW_H, "")
  win:SetPoint("CENTER", 0, 140)

  win.buttons = {}
  for i = 1, KEEP do
    local b = CreateFrame("Button", nil, win)
    b:SetSize(WIDTH - 16, ROW_H - 3)
    b:SetPoint("TOP", 0, -HEAD_H - (i - 1) * ROW_H)

    b.bg = b:CreateTexture(nil, "BACKGROUND")
    b.bg:SetAllPoints()
    b.bg:SetColorTexture(C_FIELD[1], C_FIELD[2], C_FIELD[3], 1)

    b.hl = b:CreateTexture(nil, "HIGHLIGHT")
    b.hl:SetAllPoints()
    b.hl:SetColorTexture(C_CYAN[1], C_CYAN[2], C_CYAN[3], 0.16)

    b.stripe = b:CreateTexture(nil, "ARTWORK")   -- class colour
    b.stripe:SetPoint("TOPLEFT")
    b.stripe:SetPoint("BOTTOMLEFT")
    b.stripe:SetWidth(3)

    b.level = b:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    b.level:SetPoint("RIGHT", -8, 0)
    b.level:SetJustifyH("RIGHT")

    b.tag = b:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    b.tag:SetPoint("RIGHT", b.level, "LEFT", -8, 0)

    b.name = b:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    -- A real checkbox on the left (only in the "who killed you" window).
    b.box = CreateFrame("Frame", nil, b, "BackdropTemplate")
    b.box:SetSize(16, 16)
    b.box:SetPoint("LEFT", 10, 0)
    b.box:SetBackdrop({ bgFile = UI.FLAT, edgeFile = UI.FLAT, edgeSize = 1 })
    b.box:SetBackdropColor(UI.C.bg[1], UI.C.bg[2], UI.C.bg[3], 1)
    b.box:SetBackdropBorderColor(C_DIM[1] * 0.6, C_DIM[2] * 0.6, C_DIM[3] * 0.6, 1)
    b.tick = b.box:CreateTexture(nil, "OVERLAY")
    b.tick:SetColorTexture(0.49, 1, 0.23, 1)
    b.tick:SetPoint("TOPLEFT", 3, -3)
    b.tick:SetPoint("BOTTOMRIGHT", -3, 3)
    b.tick:Hide()

    b.name:SetPoint("LEFT", 12, 0)
    b.name:SetPoint("RIGHT", b.tag, "LEFT", -6, 0)
    b.name:SetJustifyH("LEFT")
    b.name:SetWordWrap(false)

    b:SetScript("OnClick", function(self)
      if win.multi then
        -- Dying: tick everyone who got you, then log them together.
        local key = self.entry.name:lower()
        win.picked[key] = (not win.picked[key]) or nil
        refreshPicks()
      else
        KOS:Record(self.entry.name, win.kind, nil, nil, nil, self.entry)
        win:Hide()
      end
    end)
    win.buttons[i] = b
  end

  win.picked = {}
  win.tags = {}

  -- Offense tags: how did they do it? One tap each, no typing. They apply to
  -- everyone ticked. (How weak we were when they struck is read automatically.)
  local function tagLook(btn, on)
    local c = on and UI.C.green or C_DIM
    btn.label:SetTextColor(c[1], c[2], c[3])
    btn:SetBackdropBorderColor(on and c[1] or UI.C.line[1], on and c[2] or UI.C.line[2], on and c[3] or UI.C.line[3], 1)
  end
  local function makeTag(key, text, anchorPoint, x)
    local btn = flatButton(win, text, C_DIM[1], C_DIM[2], C_DIM[3])
    btn:SetHeight(24)
    btn:SetPoint(anchorPoint, x, 40)
    btn:SetWidth((WIDTH - 24) / 2)
    btn:SetScript("OnClick", function()
      win.tags[key] = (not win.tags[key]) or nil
      tagLook(btn, win.tags[key])
    end)
    btn.look = function() tagLook(btn, win.tags[key]) end
    win["tag_" .. key] = btn
  end
  makeTag("camp", "Camped me", "BOTTOMLEFT", 8)
  makeTag("sabotage", "Quest / escort", "BOTTOMRIGHT", -8)

  -- Footer for the "who killed you" window: log all the ticked names at once.
  win.log = flatButton(win, "", C_PINK[1], C_PINK[2], C_PINK[3])
  win.log:SetHeight(26)
  win.log:SetPoint("BOTTOMLEFT", 8, 8)
  win.log:SetPoint("BOTTOMRIGHT", -8, 8)
  win.log:SetScript("OnClick", function()
    local chosen = {}
    for i = 1, KEEP do
      local b = win.buttons[i]
      if b:IsShown() and win.picked[b.entry.name:lower()] then chosen[#chosen + 1] = b.entry end
    end
    if #chosen == 0 then return end
    local flags = 0
    if win.tags.camp then flags = flags + KOS.RULES.flags.camp end
    if win.tags.sabotage then flags = flags + KOS.RULES.flags.sabotage end
    local camped = win.tags.camp
    win:Hide()
    -- Everyone picked here died-to-together: one death, however many killers,
    -- and a second pick a minute later still joins it. The camp tag gets the
    -- time we were dead too, now if we are already alive, else when we are.
    -- If anything goes wrong, say so in chat instead of failing silently.
    local ok, err = pcall(function()
      local deathId = KOS:DeathId()
      KOS:RecordMany(chosen, win.kind, deathId, { flags = flags, dead = camped and KOS:DeadFor() or nil })
      if camped then KOS:MarkCampTagged() end
    end)
    if not ok then
      KOS.Say("|cffff4d6dcould not log those killers:|r " .. tostring(err) .. "  (please send this line to Heat)")
    elseif #chosen > 1 then
      KOS.Say("logged " .. #chosen .. " killers from one death.")
    end
  end)

  win.empty = win:CreateFontString(nil, "OVERLAY", "GameFontDisable")
  win.empty:SetPoint("TOP", 0, -HEAD_H - 14)
  win.empty:SetText("No enemies seen yet. The goop waits.")
  win:Hide()
end

--- Open the window. kind is what a click logs ("ganked" or "killed_me").
--- maxAge limits it to enemies seen in the last N seconds. Returns how many
--- are shown; with none and a maxAge, the window stays closed. first: extra
--- entries (from the death recap) listed ahead of the ones we saw.
function KOS:ShowRecent(kind, maxAge, first)
  if not win then
    -- The game hides Lua errors by default, so say it in chat; a half-made window
    -- is thrown away so the next try starts clean.
    local ok, err = pcall(build)
    if not ok then
      if win then pcall(win.Hide, win) end
      win = nil
      KOS.Say("|cffff4d6dthe enemy picker could not be built:|r " .. tostring(err) .. "  (please send this line to Heat)")
      return 0
    end
  end
  win.kind = kind
  win.multi = (kind == "killed_me")
  win.picked = {}
  win.tags = {}
  win.title:SetText(TITLE .. (win.multi and "Who Killed You?" or "Goop someone") .. "|r")

  local now, n, shown = time(), 0, {}
  local list = {}
  for _, e in ipairs(first or {}) do
    -- Recap entries come from a GUID and have no level; borrow it (and the
    -- class, if missing) from the same player in the recently-seen list.
    if not e.level or not e.class then
      local key = e.name:lower()
      for _, r in ipairs(recent) do
        if r.name:lower() == key then
          e.level = e.level or r.level
          e.class = e.class or r.class
          break
        end
      end
    end
    list[#list + 1] = e
  end
  for _, e in ipairs(recent) do list[#list + 1] = e end
  for _, e in ipairs(list) do
    -- How weak were we when this one first went for us? (killers only)
    e.hp = (kind == "killed_me") and KOS.EngagedHp(e.name) or nil
  end
  for _, e in ipairs(list) do
    if n < KEEP and not shown[e.name:lower()] and (not maxAge or (now - e.at) <= maxAge) then
      shown[e.name:lower()] = true
      n = n + 1
      local b = win.buttons[n]
      b.entry = e
      local c = e.class and RAID_CLASS_COLORS and RAID_CLASS_COLORS[e.class]
      if c then
        b.stripe:SetColorTexture(c.r, c.g, c.b, 1)
        b.name:SetTextColor(c.r, c.g, c.b)
      else
        b.stripe:SetColorTexture(0.5, 0.5, 0.5, 1)
        b.name:SetTextColor(1, 1, 1)
      end
      b.name:SetText(e.name)
      b.tag:SetText(e.hitYou and (ORANGE .. "hit you|r") or "")
      b.level:SetText(e.level and ("|cffa29cc4" .. e.level .. "|r") or "|cff5a5580?|r")
      b.box:SetShown(win.multi and true or false)
      b.tick:Hide()
      b.name:ClearAllPoints()
      b.name:SetPoint("LEFT", win.multi and 34 or 12, 0)
      b.name:SetPoint("RIGHT", b.tag, "LEFT", -6, 0)
      b.bg:SetColorTexture(C_FIELD[1], C_FIELD[2], C_FIELD[3], 1)
      -- The recap says who hit you: start those ticked.
      if win.multi and e.hitYou then win.picked[e.name:lower()] = true end
      b:Show()
    end
  end
  for i = n + 1, KEEP do win.buttons[i]:Hide() end
  win.empty:SetShown(n == 0)
  win.log:SetShown(win.multi and n > 0)
  win.tag_camp:SetShown(win.multi and n > 0)
  win.tag_sabotage:SetShown(win.multi and n > 0)
  win.tag_camp.look(); win.tag_sabotage.look()
  win:SetHeight(HEAD_H + 8 + math.max(n, 2) * ROW_H + (win.multi and n > 0 and 68 or 0))
  refreshPicks()

  if n == 0 and maxAge then
    win:Hide()
  else
    win:Show()
  end
  return n
end

-- Revenge prompt. When someone on the list drops dead near you while you're
-- in a fight, ask. Never auto-log: a groupmate or a guard may have done it,
-- and only you know. Unit queries only, same as above; no combat log.
local REVENGE_COMBAT = 15    -- seconds after leaving combat that a death still counts
local lastFight, asked, prompt = 0, {}, nil

local function buildPrompt()
  prompt = makePanel("GoopKOSRevengePrompt", WIDTH, 106, CYAN .. "Revenge?|r")
  prompt:SetPoint("CENTER", 0, 240)

  prompt.text = prompt:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  prompt.text:SetPoint("TOP", 0, -38)
  prompt.text:SetWidth(WIDTH - 24)

  local yes = flatButton(prompt, "Got 'em!", C_CYAN[1], C_CYAN[2], C_CYAN[3])
  yes:SetSize(124, 26)
  yes:SetPoint("BOTTOMLEFT", 12, 12)
  yes:SetScript("OnClick", function()
    local e = prompt.entry
    prompt:Hide()
    if e then KOS:Record(e.name, "revenge", nil, nil, nil, e) end
  end)

  local no = flatButton(prompt, "Not me", C_DIM[1], C_DIM[2], C_DIM[3])
  no:SetSize(124, 26)
  no:SetPoint("BOTTOMRIGHT", -12, 12)
  no:SetScript("OnClick", function() prompt:Hide() end)
end

local function checkRevenge(unit)
  if not unit or not UnitExists(unit) or not UnitIsPlayer(unit) then return end
  local dead = UnitIsDeadOrGhost(unit)
  if issecretvalue and issecretvalue(dead) then return end
  if not dead or not KOS.IsEnemyFaction(unit) then return end
  if GoopKOSDB and GoopKOSDB.revengeOff then return end
  if not UnitAffectingCombat("player") and time() - lastFight > REVENGE_COMBAT then return end

  local name = KOS.FullName(unit)
  if not name or (issecretvalue and issecretvalue(name)) then return end
  local key = name:lower()
  if not KOS:ActiveNames()[key] then return end
  local _, _, worth = KOS:Standing(name)   -- what getting them back pays right now
  if asked[key] and time() - asked[key] < 120 then return end
  asked[key] = time()

  local _, class = UnitClass(unit)
  local level = UnitLevel(unit)
  if level == -1 then level = nil end
  local e = { name = name, class = class, level = level }

  if not prompt then buildPrompt() end
  prompt.entry = e
  prompt.text:SetText(label(e) .. " is down!  " .. GOOP_GREEN .. "+" .. worth .. "|r")
  prompt:Show()
  C_Timer.After(30, function()
    if prompt.entry == e then prompt:Hide() end
  end)
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_REGEN_DISABLED")
f:RegisterEvent("PLAYER_REGEN_ENABLED")
f:RegisterEvent("UNIT_HEALTH")
f:RegisterEvent("PLAYER_TARGET_CHANGED")
f:RegisterEvent("UPDATE_MOUSEOVER_UNIT")
f:RegisterEvent("NAME_PLATE_UNIT_ADDED")
f:RegisterEvent("PLAYER_DEAD")
f:RegisterEvent("PLAYER_ALIVE")
f:RegisterEvent("PLAYER_UNGHOST")
f:RegisterEvent("PLAYER_FOCUS_CHANGED")
f:RegisterEvent("UNIT_TARGET")
-- Soft targeting (action targeting) only exists in newer clients; an unknown
-- event name errors, so ask nicely.
pcall(f.RegisterEvent, f, "PLAYER_SOFT_ENEMY_CHANGED")

-- Dying. The recap can arrive a moment after the death, so when there is nobody
-- to show we look once more before giving up.
local RECAP_WAITS = { 0.5, 1.5 }   -- seconds: after the death, then after the first look
local HINT_EVERY  = 300            -- seconds between "I could not see who did it" lines
local usedRecap, lastHint = nil, 0

--- Nobody to offer after a death: say so once in a while, with what to do about
--- it, instead of leaving the player wondering why no window came. Quiet when
--- the recap shows it was only monsters, and inside instances.
local function deathHint(recap)
  if recap and recap.onlyMobs then return end
  if IsInInstance and IsInInstance() then return end
  if time() - lastHint < HINT_EVERY then return end
  lastHint = time()
  local platesOff = KOS.Alerts and KOS.Alerts.EnemyPlatesOn() == false
  KOS.Say("you died, but no enemy player was seen near you, so there is nobody to pick. "
    .. "If a player got you: /kos add Name."
    .. (platesOff and " The game's death recap named no player this time; with enemy nameplates on (/kos nearby on) the addon also sees who is around you." or ""))
end

local function openDeathWindow(attempt)
  local ok, hitters, recap = pcall(recapEnemies)
  if not ok then hitters, recap = nil, nil end
  -- A recap we already used is from an earlier death: this one is not in yet.
  if recap and recap.id == usedRecap then hitters, recap = nil, nil end

  local shown = KOS:ShowRecent("killed_me", DEATH_WINDOW, hitters)
  if shown > 0 then
    if recap then usedRecap = recap.id end
    return
  end
  if attempt < #RECAP_WAITS then
    C_Timer.After(RECAP_WAITS[attempt + 1], function() openDeathWindow(attempt + 1) end)
    return
  end
  if recap then usedRecap = recap.id end
  deathHint(recap)
end

-- Battlegrounds and arenas: everyone is an enemy and deaths are constant, so
-- no tracking, death window or revenge prompt there. /kos recent still works.
local function inPvPInstance()
  local _, kind = IsInInstance()
  return kind == "pvp" or kind == "arena"
end

f:SetScript("OnEvent", function(_, event, unit)
  if inPvPInstance() then return end
  if event == "PLAYER_REGEN_DISABLED" or event == "PLAYER_REGEN_ENABLED" then
    lastFight = time()
  elseif event == "UNIT_HEALTH" then
    if unit and unit:match("^nameplate%d+$") then
      -- Anyone whose health is changing near you is in a fight near you:
      -- keep them fresh in the list, not just from when their plate appeared.
      remember(unit)
      checkRevenge(unit)
    elseif unit == "target" then
      checkRevenge(unit)
    end
  elseif event == "PLAYER_TARGET_CHANGED" then
    remember("target")
    checkRevenge("target")
  elseif event == "UPDATE_MOUSEOVER_UNIT" then
    remember("mouseover")
  elseif event == "NAME_PLATE_UNIT_ADDED" and unit then
    remember(unit)
    noteEngagement(unit)
  elseif event == "PLAYER_FOCUS_CHANGED" then
    remember("focus")
  elseif event == "PLAYER_SOFT_ENEMY_CHANGED" then
    remember("softenemy")
  elseif event == "UNIT_TARGET" then
    -- What your party or raid is targeting: they may see the ganker first.
    if unit and (unit:match("^party%d$") or unit:match("^raid%d+$")) then remember(unit .. "target") end
    -- An enemy player turning on us: how weak were we?
    if unit and unit:match("^nameplate%d+$") then noteEngagement(unit) end
  elseif event == "PLAYER_ALIVE" or event == "PLAYER_UNGHOST" then
    -- Releasing your spirit also fires PLAYER_ALIVE; only a real resurrection counts.
    if not UnitIsDeadOrGhost("player") then
      KOS:Resurrected()
      engaged = {}
    end
  elseif event == "PLAYER_DEAD" then
    KOS:NewDeath()
    if GoopKOSDB and GoopKOSDB.deathWindowOff then return end
    -- Last look at every plate still up, then give the recap a moment to fill.
    for i = 1, 40 do remember("nameplate" .. i) end
    C_Timer.After(RECAP_WAITS[1], function()
      local ok, err = pcall(openDeathWindow, 1)
      if not ok then
        KOS.Say("|cffff4d6dthe \"who killed you\" window could not open:|r " .. tostring(err) .. "  (please send this line to Heat)")
      end
    end)
  end
end)
