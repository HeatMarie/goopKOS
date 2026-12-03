local ADDON_NAME, KOS = ...

local DEBOUNCE    = 5    -- same target + kind inside this window is one incident
local MAX_NOTE    = 150  -- keeps a serialized incident inside one addon message
local PRUNE_DAYS  = 90   -- the scoring rules remember up to 60 days (camp doubling, hated); see KOS.RetentionDays

-- englishRace (4th return of GetPlayerInfoByGUID) -> faction. Races missing
-- here (Pandaren, Dracthyr, anything new) resolve to nil and fail safe.
local RACE_FACTION = {
  Human = "Alliance", Dwarf = "Alliance", NightElf = "Alliance", Gnome = "Alliance",
  Draenei = "Alliance", Worgen = "Alliance", VoidElf = "Alliance",
  LightforgedDraenei = "Alliance", DarkIronDwarf = "Alliance", KulTiran = "Alliance",
  Mechagnome = "Alliance",
  Orc = "Horde", Scourge = "Horde", Tauren = "Horde", Troll = "Horde",
  BloodElf = "Horde", Goblin = "Horde", Nightborne = "Horde",
  HighmountainTauren = "Horde", MagharOrc = "Horde", ZandalariTroll = "Horde",
  Vulpera = "Horde",
}

--- True only if the other player is on the opposite faction from whoever is
--- logged in right now. Duel opponents and same-side players fail this.
local function isEnemyFaction(unit, guid)
  local mine = UnitFactionGroup("player")
  if mine ~= "Alliance" and mine ~= "Horde" then return false end

  local theirs
  if unit then
    theirs = UnitFactionGroup(unit)
  elseif guid then
    local _, _, _, race = GetPlayerInfoByGUID(guid)
    theirs = race and RACE_FACTION[race]
  end

  if theirs ~= "Alliance" and theirs ~= "Horde" then return false end
  return theirs ~= mine
end
KOS.IsEnemyFaction = isEnemyFaction

--- True only when we KNOW this player is on our own side. The game cannot always
--- say (it may hold nothing about a player you never targeted or saw a nameplate
--- for), and then the answer is false: unknown is not friendly.
function KOS.IsKnownFriendly(guid)
  local mine = UnitFactionGroup("player")
  local ok, _, _, _, race = pcall(GetPlayerInfoByGUID, guid)
  local theirs = ok and race and RACE_FACTION[race] or nil
  return theirs ~= nil and theirs == mine
end

-- Every chat line goes through here, so the voice stays in one place.
local GOOP = "|cff7dff3aGoop|r "
function KOS.Say(text) print(GOOP .. text) end
local say = KOS.Say

KOS.VERSION = (C_AddOns and C_AddOns.GetAddOnMetadata and C_AddOns.GetAddOnMetadata(ADDON_NAME, "Version"))
  or (GetAddOnMetadata and GetAddOnMetadata(ADDON_NAME, "Version")) or "0"

local function classColored(name, class)
  local c = class and RAID_CLASS_COLORS and RAID_CLASS_COLORS[class]
  if c and c.colorStr then return "|c" .. c.colorStr .. name .. "|r" end
  return name
end

local function ago(t)
  local s = time() - (t or 0)
  if s < 60 then return "just now" end
  if s < 3600 then return math.floor(s / 60) .. "m ago" end
  if s < 86400 then return math.floor(s / 3600) .. "h ago" end
  return math.floor(s / 86400) .. "d ago"
end
KOS.Ago, KOS.ClassColored = ago, classColored

local LIST_MAX = 20   -- chat lines; the rest is summed up as "+N more"

--- /kos list: one line per person, Most Wanted first, then by Threat.
--- Score, threat and bounty come from the incidents, same as the website
--- (see Engine.lua).
function KOS:PrintList()
  local people = KOS:Roster()
  if #people == 0 then
    say("the KOS list is empty.")
    return
  end

  say(#people .. (#people == 1 and " player" or " players") .. " on the KOS list:")
  for i = 1, math.min(#people, LIST_MAX) do
    local p = people[i]
    local crew = p.with
    print("  " .. classColored(p.name, p.class)
      .. (p.level and (" (" .. p.level .. ")") or "")
      .. "  |cffff7a18" .. KOS.ScoreText(p.ours, p.theirs) .. "|r"
      .. "  |cff9d9d9d" .. (p.threatTier or "-") .. "|r"
      .. (p.onBoard and ("  |cff7dff3a+" .. p.bounty .. "|r") or "")
      .. "  |cff9d9d9d" .. ago(p.last) .. (p.by and (" by " .. p.by) or "")
      .. (#crew > 0 and ("  with " .. table.concat(crew, ", ", 1, math.min(#crew, 3))) or "") .. "|r")
  end
  if #people > LIST_MAX then
    print("  |cff9d9d9d...and " .. (#people - LIST_MAX) .. " more on the website|r")
  end
end

--- "First Last". Forever has surnames and UnitName drops them;
--- GetUnitName(unit, true) keeps them (and adds -Realm for other realms).
function KOS.FullName(unit)
  return (GetUnitName and GetUnitName(unit, true)) or UnitName(unit)
end

--- Our own BattleTag ("Name#1234"), or nil. BNGetInfo works on Forever (its 2nd
--- value). Wrapped in pcall so a client without it just leaves the field empty.
function KOS.MyAccount()
  if not BNGetInfo then return nil end
  local ok, _, tag = pcall(BNGetInfo)
  if ok and type(tag) == "string" and tag:find("#", 1, true) and #tag <= 48 then return tag end
  return nil
end

--- Rebuild the clientId index after a load or a bulk merge.
function KOS:ReindexIncidents()
  self.byClientId = {}
  for _, entry in ipairs(GoopKOSDB.incidents) do
    if entry.clientId then self.byClientId[entry.clientId] = entry end
  end
end

--- OR of two small non-negative integers, with arithmetic only (Lua 5.1).
local function bor(a, b)
  a, b = a or 0, b or 0
  local out, bit = 0, 1
  while a > 0 or b > 0 do
    if a % 2 == 1 or b % 2 == 1 then out = out + bit end
    a, b, bit = math.floor(a / 2), math.floor(b / 2), bit * 2
  end
  return out
end
KOS.BitOr = bor

--- Add an incident that arrived from a friend.
--- Returns isNew, upgraded. A copy we already hold can still teach us something:
--- a relay from an older addon strips the extras, and the victim learns how long
--- a camp lasted only after resurrecting. So the first death id and hp win, flags
--- only gain bits, and time dead only grows; never the other way round.
function KOS:Merge(entry)
  if type(entry) ~= "table" or not entry.clientId then return false, false end
  local held = self.byClientId[entry.clientId]
  if held then
    local changed = false
    if not held.deathId and entry.deathId then held.deathId, changed = entry.deathId, true end
    local flags = bor(held.flags, entry.flags)
    if flags ~= (held.flags or 0) then held.flags, changed = flags, true end
    if held.hp == nil and entry.hp ~= nil then held.hp, changed = entry.hp, true end
    if (entry.dead or 0) > (held.dead or 0) then held.dead, changed = entry.dead, true end
    if not held.account and entry.account then held.account, changed = entry.account, true end
    if changed then self:BumpData() end
    return false, changed
  end
  table.insert(GoopKOSDB.incidents, entry)
  self.byClientId[entry.clientId] = entry
  self:BumpData()
  return true, false
end

--- Names currently on the list, for the nameplate highlight: lower name -> the
--- bounty on them if they are on the Most Wanted board, else 1 (a plain [KOS]
--- badge). Always a number, so truthy.
function KOS:ActiveNames()
  local names = {}
  for _, e in ipairs(self:Analysis().enemies) do
    if e.theirs > 0 then names[e.name:lower()] = e.onBoard and e.bounty or 1 end
  end
  return names
end

--- Is this name on the KOS list? Returns nil if not, otherwise
--- { name, count, back, bounty, last, zone, by, class, level } from the reports
--- we hold. count = times they got us, back = times we got them.
--- Someone with only revenge entries is not a threat, so not listed.
--- Used by /kos check, the tooltip and the target warning.
function KOS:Lookup(name)
  if type(name) ~= "string" or name == "" then return nil end
  local key = name:lower()
  local r
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.name and e.name:lower() == key then
      r = r or { name = e.name, count = 0, back = 0, last = 0 }
      if e.kind == "revenge" then
        r.back = r.back + 1
      else
        r.count = r.count + 1
        if (e.occurredAt or 0) >= r.last then
          r.last, r.zone, r.by = e.occurredAt or 0, e.zone, e.reportedBy
          r.class = e.class or r.class
          r.level = e.level or r.level
        end
      end
    end
  end
  if r and r.count > 0 then
    local e = KOS:EnemyInfo(r.name)
    if e then
      r.bounty, r.onBoard, r.boardRank = e.bounty, e.onBoard, e.boardRank
      r.threat, r.threatTier, r.hated, r.hatedTier = e.threat, e.threatTier, e.hated, e.hatedTier
    else
      r.bounty = KOS.RULES.claim.flatPoints
    end
    r.with = KOS:Crew(r.name)
    return r
  end
  return nil
end

--- lower -> proper-case name, for everyone listed or recently seen.
local function knownNames()
  local known = {}
  for _, entry in ipairs(GoopKOSDB.incidents) do
    if entry.name then known[entry.name:lower()] = entry.name end
  end
  for _, e in ipairs(KOS.RecentEnemies and KOS:RecentEnemies() or {}) do
    known[e.name:lower()] = e.name
  end
  return known
end

--- Split the text after "/kos add" into name and note. A pasted "First Last"
--- or chat-style "First-Last" stays whole when it matches someone listed or
--- recently seen; otherwise quote it: /kos add "First Last" note
local function splitNameAndNote(rest)
  local quoted, qnote = rest:match('^"(.-)"%s*(.*)$')
  if quoted then return quoted, qnote end

  local w1, w2, tail = rest:match("^(%S+)%s*(%S*)%s*(.-)$")
  if not w1 then return nil end
  local after = (w2 .. " " .. tail):match("^%s*(.-)%s*$")

  local known = knownNames()
  if w2 ~= "" and known[(w1 .. " " .. w2):lower()] then
    return known[(w1 .. " " .. w2):lower()], tail
  end
  local _, dashes = w1:gsub("%-", "")
  if dashes == 1 then
    local spaced = w1:gsub("%-", " ")
    return known[spaced:lower()] or spaced, after
  end
  return known[w1:lower()] or w1, after
end

--- /kos with no name, or the "Goop my target" key binding.
function KOS:LogTarget(note)
  if not UnitExists("target") or not UnitIsPlayer("target") or not isEnemyFaction("target") then
    say("target an enemy player to add them. Or use /kos recent, /kos add Name, /kos list")
    return
  end
  KOS:Record(KOS.FullName("target"), "ganked", note, "target")
end

-- Key bindings (Bindings.xml). Esc > Options > Keybindings > AddOns > GoopKOS.
BINDING_HEADER_GOOPKOS      = "GoopKOS"
BINDING_NAME_GOOPKOS_TARGET = "Goop my target (KOS)"
BINDING_NAME_GOOPKOS_RECENT = "Who can I goop? (recent enemies)"
function GoopKOS_KosTarget() KOS:LogTarget(nil) end
BINDING_NAME_GOOPKOS_REVENGE = "Got revenge on my target"
BINDING_NAME_GOOPKOS_WINDOW = "Open the GoopKOS window"
function GoopKOS_ToggleWindow() if KOS.ToggleWindow then KOS:ToggleWindow() end end
function GoopKOS_ShowRecent() KOS:ShowRecent("ganked") end
function GoopKOS_Revenge() KOS:LogRevenge(nil) end

--- /kos revenge with no name, or the key binding. Works on a corpse too:
--- target the body and press it.
function KOS:LogRevenge(note)
  if not UnitExists("target") or not UnitIsPlayer("target") or not isEnemyFaction("target") then
    say("target the enemy you got (their body works), or /kos revenge Name")
    return
  end
  KOS:Record(KOS.FullName("target"), "revenge", note, "target")
end

--- known: optional { class, level } for when there is no live unit, e.g. a
--- click in the recent-enemies window after they've run off.
--- extra: nil, a deathId string, or { deathId, flags, dead }. deathId is shared
--- by everyone logged from the same death (see KOS:DeathId); flags are the
--- offense tags (camped, quest sabotage); dead is seconds spent dead. known.hp
--- is our health % when this enemy first engaged, if the addon saw it.
function KOS:Record(name, kind, note, unit, guid, known, extra)
  if not name or name == "" then return end
  local deathId, flags, dead
  if type(extra) == "table" then
    deathId, flags, dead = extra.deathId, extra.flags, extra.dead
  else
    deathId = extra
  end

  local now = time()
  local slot = name:lower() .. "|" .. kind
  self.recent = self.recent or {}
  if self.recent[slot] and (now - self.recent[slot]) < DEBOUNCE then return end
  self.recent[slot] = now

  GoopKOSDB.counter = (GoopKOSDB.counter or 0) + 1

  -- What this is worth is decided by the board before it lands.
  local before = KOS:EnemyInfo(name)
  local oursBefore = before and before.ours or 0
  local theirsBefore = before and before.theirs or 0
  local worth = before and before.bounty or KOS.RULES.claim.flatPoints
  local collected = before and before.onBoard or false

  -- Finishing a hunt you committed to pays a bonus on top; the incident carries
  -- the tag so everyone's board (and the site) agrees.
  local hunted = kind == "revenge" and KOS.Hunt and KOS.Hunt.IsMyTarget(name)
  if hunted then
    flags = KOS.BitOr(flags or 0, KOS.RULES.flags.hunted)
    worth = worth + KOS.RULES.claim.huntBonus
  end

  local class
  if unit then
    local _, eng = UnitClass(unit)
    class = eng
  elseif guid then
    local _, eng = GetPlayerInfoByGUID(guid)
    class = eng
  end
  if not class and known then class = known.class end

  local level = unit and UnitLevel(unit) or (known and known.level) or nil
  if level == -1 then level = nil end

  if note and #note > MAX_NOTE then note = note:sub(1, MAX_NOTE) end

  local entry = {
    clientId   = KOS.FullName("player") .. "-" .. now .. "-" .. GoopKOSDB.counter,
    name       = name,
    class      = class,
    level      = level,
    kind       = kind,
    note       = (note and note ~= "") and note or nil,
    zone       = GetZoneText(),
    occurredAt = now,
    reportedBy = KOS.FullName("player"),
    deathId    = deathId,
    flags      = (flags and flags > 0) and flags or nil,
    hp         = known and type(known.hp) == "number" and known.hp or nil,
    dead       = (dead and dead > 0) and dead or nil,
    account    = KOS.MyAccount(),
  }

  table.insert(GoopKOSDB.incidents, entry)
  self.byClientId[entry.clientId] = entry
  self:BumpData()

  if self.Broadcast then self:Broadcast(entry) end
  if self.RefreshNameplates then self:RefreshNameplates() end
  if self.RefreshWindow then self:RefreshWindow() end

  if kind == "revenge" then
    say("revenge logged: you got " .. name .. " back. |cff7dff3a+" .. worth
      .. (worth == 1 and " point" or " points") .. "|r"
      .. (collected and " (Most Wanted bounty collected, their threat is halved)" or "")
      .. (hunted and (" |cff7dff3aHunt bonus +" .. KOS.RULES.claim.huntBonus .. "|r") or "")
      .. ", now " .. KOS.ScoreText(oursBefore + 1, theirsBefore) .. " with them.")
    if KOS.Toast then
      KOS.Toast(collected and "BOUNTY CLAIMED" or "REVENGE", name .. "    |cff7dff3a+" .. worth .. " pts|r"
        .. (hunted and ("   hunt bonus +" .. KOS.RULES.claim.huntBonus) or ""), "win")
    end
    if KOS.Ledger then KOS.Ledger.AfterRevenge(entry) end   -- gold pledges on them are now yours
    if KOS.Hunt then KOS.Hunt.AfterRevenge(entry) end        -- the hunt on them is over
    if KOS.Season then KOS.Season.CheckRankUp() end           -- did that earn a new rank?
  else
    local after = KOS:EnemyInfo(name)
    local score = KOS.ScoreText(oursBefore, theirsBefore + 1)
    local threat = after and (" Threat " .. KOS.Num(after.threat) .. (after.threatTier and (" (" .. after.threatTier .. ")") or "")) or ""
    local board = (after and after.onBoard) and (" Most Wanted #" .. after.boardRank .. ", worth |cff7dff3a+" .. after.bounty .. "|r.") or ""
    if kind == "killed_me" then
      say(name .. " killed you and was added to the KOS list. " .. score .. "." .. threat .. "." .. board)
    else
      say(name .. " was added to the KOS list. " .. score .. "." .. threat .. "." .. board)
    end
  end
end

--- Add to incidents you already logged from one death, e.g. the camp tag and
--- how long you were dead arrive after the fact. flags only gain bits and dead
--- only grows. Each changed incident is sent again, which peers and the website
--- treat as an upgrade of the one they hold. Returns how many changed.
function KOS:AmendDeath(deathId, fields)
  if not deathId then return 0 end
  local me, changed = KOS.FullName("player"), 0
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.deathId == deathId and e.reportedBy == me and e.kind ~= "revenge" then
      local dirty = false
      local flags = bor(e.flags, fields.flags)
      if flags ~= (e.flags or 0) then e.flags, dirty = flags, true end
      if (fields.dead or 0) > (e.dead or 0) then e.dead, dirty = fields.dead, true end
      if dirty then
        changed = changed + 1
        if self.Broadcast then self:Broadcast(e) end
      end
    end
  end
  if changed > 0 then
    self:BumpData()
    if self.RefreshNameplates then self:RefreshNameplates() end
    if self.RefreshWindow then self:RefreshWindow() end
  end
  return changed
end

--- Log several people at once, e.g. everyone who killed you in one gank.
--- entries: { { name, class, level }... }. Duplicate names are logged once.
--- When there are two or more killers they are tagged as one death (deathId),
--- so the list can show who runs together. Scoring is unchanged: each killer
--- still counts once. Returns how many were logged.
function KOS:RecordMany(entries, kind, deathId, extra)
  local list, done = {}, {}
  for _, e in ipairs(entries or {}) do
    local key = e.name and e.name:lower()
    if key and not done[key] then
      done[key] = true
      list[#list + 1] = e
    end
  end
  if #list > 1 and not deathId and kind ~= "revenge" then deathId = KOS:DeathId() end
  local shared = { deathId = deathId, flags = extra and extra.flags, dead = extra and extra.dead }
  -- One bad entry must not stop the rest: each killer is logged on its own, and
  -- a failure is reported (not swallowed) once everyone else has been logged.
  local failed
  for _, e in ipairs(list) do
    local ok, err = pcall(KOS.Record, KOS, e.name, kind, nil, nil, nil, e, shared)
    if not ok and not failed then failed = e.name .. ": " .. tostring(err) end
  end
  if failed then say("|cffff4d6dsomething went wrong logging|r " .. failed .. "  (please send this line to Heat)") end
  return #list
end

local DEATH_REUSE = 600   -- a pick this soon after you are alive again is still the same death

--- The id for "this death". PLAYER_DEAD starts a new one (KOS:NewDeath); anyone
--- logged from it afterwards, even a minute later, joins the same death. With
--- no recent death (e.g. /kos death to try the window) a fresh id is made.
--- Format: "<reporter>-d<unix time>", unique because you only die once a second.
function KOS:DeathId()
  local d = self.death
  if d then
    -- Still dead (a long camp): it is the same death for as long as it lasts,
    -- up to a safety limit in case the resurrection was never seen. Once alive
    -- again, a pick made within DEATH_REUSE still joins it.
    local age = time() - (d.resolvedAt or d.at)
    local limit = d.resolvedAt and DEATH_REUSE or 6 * 3600
    if age < limit then return d.id end
  end
  return KOS:NewDeath()
end

function KOS:NewDeath()
  local now = time()
  self.death = { id = KOS.FullName("player") .. "-d" .. now, at = now }
  return self.death.id
end

--- Remember that the camp tag was used for the current death, so the time we
--- spent dead can be added once we are alive again.
function KOS:MarkCampTagged()
  if self.death then self.death.campTagged = true end
end

--- Seconds spent dead for the current death, once we are alive again; else nil.
function KOS:DeadFor()
  return self.death and self.death.deadFor or nil
end

--- We are truly alive again (not just released as a ghost). Records how long
--- we were dead (an upper bound: it includes the corpse run), and if the camp
--- tag was used, upgrades those incidents with it.
function KOS:Resurrected()
  local d = self.death
  if not d or d.deadFor then return end
  d.deadFor = math.max(1, time() - d.at)
  d.resolvedAt = time()
  if d.campTagged then self:AmendDeath(d.id, { dead = d.deadFor }) end
end

local function prune()
  local cutoff = time() - PRUNE_DAYS * 86400
  local kept = {}
  for _, entry in ipairs(GoopKOSDB.incidents) do
    if (entry.occurredAt or 0) >= cutoff then kept[#kept + 1] = entry end
  end
  local dropped = #GoopKOSDB.incidents - #kept
  GoopKOSDB.incidents = kept
  KOS:BumpData()
  if dropped > 0 then
    say(dropped .. " old KOS entr" .. (dropped == 1 and "y" or "ies") .. " removed (older than " .. PRUNE_DAYS .. " days)")
  end
end

-- No COMBAT_LOG_EVENT_UNFILTERED: Forever (Midnight rules) forbids addons
-- from registering it, and doing so shows the "blocked from an action"
-- popup the moment the UI loads. So deaths are not auto-logged.
local f = CreateFrame("Frame")
f:RegisterEvent("ADDON_LOADED")

f:SetScript("OnEvent", function(_, event, arg1)
  if event == "ADDON_LOADED" and arg1 == ADDON_NAME then
    GoopKOSDB = GoopKOSDB or {}
    GoopKOSDB.incidents = GoopKOSDB.incidents or {}
    GoopKOSDB.counter   = GoopKOSDB.counter or 0
    prune()
    KOS:ReindexIncidents()

    -- Site -> game: WebData.lua (written by the watcher, loaded before this
    -- file) carries web and Discord adds. Same clientId check as peer sync,
    -- so anything already held is skipped.
    local web = GoopKOSWebData and GoopKOSWebData.incidents
    if type(web) == "table" then
      local cutoff, added = time() - PRUNE_DAYS * 86400, 0
      for _, entry in ipairs(web) do
        if type(entry) == "table" and (entry.occurredAt or 0) >= cutoff and KOS:Merge(entry) then
          added = added + 1
        end
      end
      if added > 0 then
        say(added .. " new KOS entr" .. (added == 1 and "y" or "ies") .. " added from the website. /kos list to see who")
      end
    end
  end
end)

-- /goopkos is the same command: another addon may already own /kos.
SLASH_GOOPKOS1 = "/kos"
SLASH_GOOPKOS2 = "/goopkos"
SlashCmdList.GOOPKOS = function(msg)
  msg = msg and msg:match("^%s*(.-)%s*$") or ""

  if KOS.Ledger and KOS.Ledger.Slash(msg) then return end   -- /kos pledge, /kos ledger

  if msg == "list" then
    KOS:PrintList()
    return
  end

  if KOS.Hunt and KOS.Hunt.Slash(msg) then return end   -- /kos hunt ...
  if KOS.Profile and KOS.Profile.Slash(msg) then return end   -- /kos profile ...

  -- /kos nearby: say why the "KOS nearby" banner did or did not show for your target.
  if msg == "nearby on" or msg == "nearby off" then
    local want = (msg == "nearby on")
    if KOS.Alerts.SetEnemyPlates(want) then
      say("enemy nameplates " .. (want and "on: anyone on the list who comes close now raises a banner." or "off."))
    else
      say("could not change the nameplate setting (are you in combat?). Press V, or try again.")
    end
    return
  end
  if msg == "nearby far" or msg == "nearby near" then
    local want = (msg == "nearby far")
    local got = KOS.Alerts.SetFarPlates(want)
    if not got then
      say("could not change it (are you in combat?). Try again out of combat.")
    elseif want then
      say("nameplates now draw out to " .. got .. " yards." .. (got < 60 and " (The game would not go higher.)" or "")
        .. " Enemy nameplates must be on too: /kos nearby on")
    else
      say("nameplate distance back to " .. got .. " yards.")
    end
    return
  end
  if msg == "nearby" then
    local unit = UnitExists("target") and "target" or (UnitExists("mouseover") and "mouseover" or nil)
    say(KOS.Alerts and KOS.Alerts.Explain(unit) or "alerts are not loaded")
    return
  end

  if msg == "recent" then
    KOS:ShowRecent("ganked")
    return
  end

  -- Opens the "who killed you" window as if you had just died, to try it out.
  if msg == "death" then
    if KOS:ShowRecent("killed_me") == 0 then say("no enemies seen yet. Target or mouse over a few Horde players first.") end
    return
  end

  -- The main window. Tab names: list, bounties, leaderboard, settings.
  local windows = {
    hunts = "hunt",
    open = false, window = false, show = false, toggle = false, menu = false, gui = false,
    bounties = "bounties", bounty = "bounties", board = "bounties",
    leaderboard = "board", lb = "board",
    settings = "settings", config = "settings", options = "settings", opt = "settings",
  }
  if windows[msg] ~= nil then
    if KOS.ToggleWindow then KOS:ToggleWindow(windows[msg] or nil) end
    return
  end

  if msg == "help" or msg == "?" then
    KOS:PrintHelp()
    return
  end

  if msg == "score" or msg == "scores" or msg == "top" then
    KOS:PrintScore()
    return
  end

  -- /kos check (target) or /kos check Name: read-only lookup, never records.
  if msg == "check" or msg:match("^check%s") then
    -- No note here, so everything after "check" is the name ("First Last",
    -- quoted, or chat-style First-Last).
    local name = (msg:match("^check%s+(.*)$") or ""):gsub('^"(.-)"$', "%1")
    -- A pasted "First-Last" may be a spaced name or Name-Realm: try as typed first.
    if name ~= "" and not KOS:Lookup(name) and not name:find("%s") then
      local spaced = name:gsub("%-", " ")
      if KOS:Lookup(spaced) then name = spaced end
    end
    if (not name or name == "") and UnitExists("target") and UnitIsPlayer("target") then
      name = KOS.FullName("target")
    end
    if not name or name == "" or (issecretvalue and issecretvalue(name)) then
      say("who are we checking? /kos check Name, or target someone")
      return
    end
    local r = KOS:Lookup(name)
    if not r then
      say(name .. " is not on the KOS list.")
    else
      say(r.name .. " is on the KOS list: " .. r.count .. (r.count == 1 and " report" or " reports")
        .. ", score " .. KOS.ScoreText(r.back, r.count)
        .. (r.threatTier and (", " .. r.threatTier .. " (threat " .. KOS.Num(r.threat) .. ")") or "")
        .. (r.onBoard and (", Most Wanted #" .. r.boardRank) or "")
        .. ", worth +" .. r.bounty
        .. (r.zone and (", last in " .. r.zone) or "")
        .. (#r.with > 0 and (", ganks with " .. table.concat(r.with, ", ", 1, math.min(#r.with, 3))) or ""))
    end
    return
  end

  -- Your last few deaths from WoW's death recap, cleaned up: each name once
  -- with a count, split into enemy players, friendly players and mobs.
  if msg == "recap" or msg == "deaths" then
    local ids = KOS.RecapIds and KOS.RecapIds() or {}
    if #ids == 0 then
      say("no deaths on record yet.")
      return
    end
    local GROUPS = {
      { key = "enemy",    label = "|cffff4040enemy|r" },
      { key = "friendly", label = "|cff4fa3fffriendly|r" },
      { key = "unknown",  label = "|cffffd100player?|r" },
      { key = "mob",      label = "|cff9d9d9dmobs|r" },
    }
    say("your last " .. math.min(3, #ids) .. " death" .. (#ids == 1 and "" or "s") .. ", newest first:")
    for k = #ids, math.max(1, #ids - 2), -1 do
      local ok, events = pcall(C_DeathRecap.GetRecapEvents, ids[k])
      local byGroup, counts = {}, {}
      for _, ev in ipairs((ok and type(events) == "table") and events or {}) do
        local src = ev.sourceName
        local name = (src == nil) and "falling/environment"
          or ((issecretvalue and issecretvalue(src)) and "someone hidden" or tostring(src))
        local tag = KOS.RecapSourceTag(ev)
        local group = (src == nil and "mob") or (tag == "player, enemy" and "enemy")
          or (tag == "player" and "friendly") or (tag == "guid hidden" and "unknown") or "mob"
        byGroup[group] = byGroup[group] or {}
        if not counts[name] then
          counts[name] = 0
          table.insert(byGroup[group], name)
        end
        counts[name] = counts[name] + 1
      end
      local parts = {}
      for _, g in ipairs(GROUPS) do
        local names = byGroup[g.key]
        if names then
          local list = {}
          for _, n in ipairs(names) do
            list[#list + 1] = n .. (counts[n] > 1 and (" x" .. counts[n]) or "")
          end
          parts[#parts + 1] = g.label .. ": " .. table.concat(list, ", ")
        end
      end
      print("  " .. (#ids - k + 1) .. ". " .. (#parts > 0 and table.concat(parts, "  |cff666666·|r  ") or "nothing recorded"))
    end
    return
  end

  -- Probe: what do the tooltip and right-click menu hooks see? Hover a player
  -- first, then run this.
  if msg == "debug" then
    local t = KOS.tip or {}
    say("loaded GoopKOS " .. (KOS.VERSION or "?") .. " | entries: " .. #GoopKOSDB.incidents)
    say("tooltip hook: " .. tostring(t.mode) .. ", fired " .. tostring(t.fired)
      .. "x, last unit: " .. tostring(t.unit) .. ", name: " .. tostring(t.name)
      .. ", on list: " .. tostring(t.found))
    say("right-click menu API: " .. ((Menu and Menu.ModifyMenu) and "yes" or "NO")
      .. " | menu entries built: " .. tostring(KOS.menuBuilt or 0))
    local n = UnitExists("target") and KOS.FullName("target") or nil
    say("target: " .. tostring(n) .. " | on list: " .. tostring(n and KOS:Lookup(n) ~= nil))
    return
  end

  -- /kos badge up|down|left|right|above|below|reset: move the [KOS] tag on plates.
  local badgeWord = msg:match("^badge%s+(%a+)$")
  if badgeWord then
    local said = KOS.MoveBadge and KOS:MoveBadge(badgeWord)
    say(said or "badge: up, down, left, right, above, below or reset.")
    return
  end
  if msg == "badge" then
    say("badge: up, down, left, right, above, below or reset. Example: /kos badge above")
    return
  end

  if msg == "plates off" or msg == "plates on" then
    GoopKOSDB.platesOff = (msg == "plates off") or nil
    say("nameplate badges " .. (GoopKOSDB.platesOff and "off" or "on") .. " — /reload to apply fully")
    if KOS.RefreshNameplates then KOS:RefreshNameplates() end
    return
  end

  if msg == "sync off" or msg == "sync on" then
    GoopKOSDB.syncOff = (msg == "sync off") or nil
    say("sharing with other GoopKOS users " .. (GoopKOSDB.syncOff and "off" or "on") .. " — /reload to apply")
    return
  end

  if msg == "status" then
    local channel = KOS.SyncChannel and KOS:SyncChannel()
    say("KOS entries: " .. #GoopKOSDB.incidents
      .. " | faction: " .. tostring(UnitFactionGroup("player"))
      .. " | guild: " .. tostring(GetGuildInfo("player"))
      .. " | sync channel: " .. (channel and ("sharing channel #" .. channel) or "NOT connected to the sharing channel"))
    -- What the pop-ups depend on, for when someone says "nothing showed up".
    local plates = KOS.Alerts and KOS.Alerts.EnemyPlatesOn()
    local instance = IsInInstance and select(2, IsInInstance())
    say("version " .. (KOS.VERSION or "?")
      .. " | death window: " .. (GoopKOSDB.deathWindowOff and "OFF in Settings" or "on")
      .. " | banners: " .. (GoopKOSDB.alertsOff and "OFF in Settings" or "on")
      .. " | enemies seen lately: " .. #(KOS.RecentEnemies and KOS:RecentEnemies() or {})
      .. " | enemy nameplates: " .. (plates == nil and "unknown" or (plates and "on" or "OFF (/kos nearby on)"))
      .. " | death recap: " .. ((C_DeathRecap and C_DeathRecap.GetRecapEvents) and "available" or "not available")
      .. ((instance == "pvp" or instance == "arena") and " | in a battleground: tracking is paused" or ""))
    return
  end

  -- /kos revenge (target) or /kos revenge Name [note]. "got" is the short form.
  local rest = msg:match("^revenge%s*(.*)$") or msg:match("^got%s*(.*)$")
  if rest then
    if rest == "" then
      KOS:LogRevenge(nil)
    else
      local name, note = splitNameAndNote(rest)
      if name and name ~= "" then KOS:Record(name, "revenge", note) end
    end
    return
  end

  if msg == "version" then
    say("you have GoopKOS " .. (KOS.VERSION or "?"))
    return
  end

  -- Manual add for someone you can't target, e.g. a friend without the addon
  -- reporting their ganker. No unit or GUID to check, so this skips the
  -- faction gate: typing the name out is the confirmation.
  if msg == "add" or msg:match("^add%s") then
    local name, note = splitNameAndNote(msg:match("^add%s+(.*)$") or "")
    if not name or name == "" then
      say('who should be added? /kos add Name [note]  or  /kos add "First Last" [note]')
      return
    end
    KOS:Record(name, "ganked", note)
    return
  end

  KOS:LogTarget(msg)
end
