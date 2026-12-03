local ADDON_NAME, KOS = ...

-- The game inside the game, as the rest of the addon sees it.
--
-- The rules and the maths live in Engine.lua (twin of packages/core/src/
-- threat.ts) and RulesData.lua (generated from rules-v1.json). This file turns
-- the engine's answer into what the chat commands and the window need:
-- Roster, Leaderboard, Standing, and the printed lists.
--
-- Three layers per enemy:
--   us/them  ours = times one of us got them back (revenge), theirs = times they
--            got us. Never fades.
--   Threat   rises with their offenses (kills, pouncing on someone weak, camping,
--            quest sabotage), fades with time, halves when they are collected.
--   Hated    how many of us they have wronged. Separate from Threat.
-- Only the top 5 by Threat carry a bounty (the Most Wanted board). Getting one
-- pays it; getting anyone else pays a flat amount.
--
-- Nothing is stored: every number is replayed from the incidents, which already
-- sync between everyone's clients.

local GREEN  = "|cff7dff3a"
local ORANGE = "|cffff7a18"
local GREY   = "|cff9d9d9d"
local DAYS   = 86400

local Engine = KOS.Engine

--- Bump when the incident list changes, so the cached analysis is rebuilt.
function KOS:BumpData()
  self.dataVersion = (self.dataVersion or 0) + 1
end

--- The engine's answer for the incidents we hold, as of now (cached a few
--- seconds, since decay only moves slowly). Pass asOf for a one-off past view.
function KOS:Analysis(asOf)
  local explicit = asOf ~= nil
  asOf = asOf or time()
  local c = self.analysisCache
  if not explicit and c and c.version == (self.dataVersion or 0) and c.count == #GoopKOSDB.incidents
    and asOf >= c.asOf and asOf - c.asOf < 5 then
    return c.result
  end
  local result = Engine.analyze(GoopKOSDB.incidents, asOf)
  if not explicit then
    self.analysisCache = { version = self.dataVersion or 0, count = #GoopKOSDB.incidents, asOf = asOf, result = result }
  end
  return result
end

--- The engine's record for one enemy (ours, theirs, threat, hated, tiers, onBoard,
--- bounty, camps), or nil if we know nothing about them.
function KOS:EnemyInfo(name)
  if type(name) ~= "string" or name == "" then return nil end
  return self:Analysis().byKey[Engine.key(name)]
end

--- ours, theirs, and what getting them back pays right now (their bounty if
--- they are on the board, else the flat amount).
function KOS:Standing(name)
  local e = self:EnemyInfo(name)
  if not e then return 0, 0, KOS.RULES.claim.flatPoints end
  return e.ours, e.theirs, e.bounty
end

--- "1/3" for display, us first.
function KOS.ScoreText(ours, theirs)
  return ours .. "/" .. theirs
end

--- "14.2" for a threat or hated value: whole numbers when they are close to one.
function KOS.Num(v)
  if v >= 10 then return tostring(math.floor(v + 0.5)) end
  local s = string.format("%.1f", v)
  return (s:gsub("%.0$", ""))
end

--- deathId -> { lower name -> name }, for every non-revenge incident that has
--- one. Build it once when you need Crew for many names.
function KOS:CrewIndex()
  local deaths = {}
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.deathId and e.name and e.kind ~= "revenge" then
      deaths[e.deathId] = deaths[e.deathId] or {}
      deaths[e.deathId][e.name:lower()] = e.name
    end
  end
  return deaths
end

--- Who runs with this player: everyone else logged in the same deaths (see
--- deathId in Capture.lua), most shared deaths first. Revenge never counts, and
--- scoring ignores all of this: it only tells you who ganks together.
function KOS:Crew(name, index)
  if type(name) ~= "string" then return {} end
  local me = name:lower()
  local shared, names = {}, {}
  for _, members in pairs(index or KOS:CrewIndex()) do
    if members[me] then
      for key, n in pairs(members) do
        if key ~= me then
          shared[key] = (shared[key] or 0) + 1
          names[key] = n
        end
      end
    end
  end
  local out = {}
  for key in pairs(shared) do out[#out + 1] = key end
  table.sort(out, function(a, b)
    if shared[a] ~= shared[b] then return shared[a] > shared[b] end
    return a < b
  end)
  for i, key in ipairs(out) do out[i] = names[key] end
  return out
end

--- The same rules in two short lines, for the Bounties tab.
function KOS.RulesShort()
  local r = KOS.RULES
  return ("The top %d by Threat carry a bounty. Collect it and their Threat halves. Anyone else pays %d."):format(r.board.size, r.claim.flatPoints)
end

--- The rules, in words, for the window. Built from the rules table so it can
--- never say something the numbers do not.
function KOS.RulesText()
  local r = KOS.RULES
  return ("Threat rises with their offenses and fades with time. The top %d by Threat carry a bounty: "
    .. "getting one pays it and halves their Threat. Anyone else pays %d points."):format(r.board.size, r.claim.flatPoints)
end

--- Everyone on the list: Most Wanted first, then by Threat. Each:
--- { name, class, level, ours, theirs, threat, hated, threatTier, hatedTier,
---   onBoard, boardRank, bounty, camps, last, zone, by, note, with }
--- Someone with only revenge entries is not on the list (never a threat).
function KOS:Roster()
  local a = self:Analysis()
  local info = {}
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.name and e.kind ~= "revenge" then
      local k = Engine.key(e.name)
      local p = info[k]
      if not p then p = { last = 0 }; info[k] = p end
      if (e.occurredAt or 0) >= p.last then
        p.last, p.zone, p.by, p.note = e.occurredAt or 0, e.zone, e.reportedBy, e.note
      end
      p.class = e.class or p.class
      p.level = e.level or p.level
    end
  end

  local index = KOS:CrewIndex()
  local list = {}
  for _, en in ipairs(a.enemies) do
    if en.theirs > 0 then
      local p = info[en.key] or { last = en.lastKillAt }
      list[#list + 1] = {
        name = en.name, class = p.class, level = p.level,
        ours = en.ours, theirs = en.theirs, threat = en.threat, hated = en.hated,
        threatTier = en.threatTier, hatedTier = en.hatedTier,
        onBoard = en.onBoard, boardRank = en.boardRank, bounty = en.bounty, camps = en.camps,
        last = p.last, zone = p.zone, by = p.by, note = p.note,
        with = KOS:Crew(en.name, index),
      }
    end
  end
  return list
end

--- Everything the Leaderboard tab shows.
--- { rows = {{ rank, name, kills, points, last, me }...}, ours, theirs,
---   feed = {{ target, by, points, bountied }...} newest first,
---   me = the row for you, or nil if you have no revenge yet, myRank }
--- "Name#1234" shaped, or nil.
local function validTag(tag)
  if type(tag) ~= "string" or #tag > 48 then return nil end
  return tag:match("^[^#%s][^#]*#%d%d%d%d*$") and tag or nil
end

--- Remember that this character belongs to this BattleTag (announced by that
--- player's addon at login, so even their older kills attribute correctly).
--- The first claim for a character stands. Returns true when it was new.
function KOS:LearnAccount(name, tag)
  tag = validTag(tag)
  if not tag or type(name) ~= "string" or name == "" or #name > 60 then return false end
  GoopKOSDB.accounts = GoopKOSDB.accounts or {}
  local k = Engine.key(name)
  if GoopKOSDB.accounts[k] then return false end
  GoopKOSDB.accounts[k] = { name = name, account = tag }
  self:BumpData()
  return true
end

--- character (lower name) -> BattleTag: what players announced, what incidents
--- carry, plus ourselves. Cached until the data changes. A character with none
--- of these (older addons, the website) simply stays on its own.
function KOS:AccountMap()
  local c = self.accountCache
  if c and c.version == (self.dataVersion or 0) and c.count == #GoopKOSDB.incidents then return c.map end
  local map = {}
  for k, v in pairs(GoopKOSDB.accounts or {}) do
    if type(v) == "table" and validTag(v.account) then map[k] = v.account end
  end
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.account and e.reportedBy then map[Engine.key(e.reportedBy)] = e.account end
  end
  local mine = KOS.MyAccount and KOS.MyAccount()
  if mine and KOS.FullName then map[Engine.key(KOS.FullName("player"))] = mine end
  self.accountCache = { version = self.dataVersion or 0, count = #GoopKOSDB.incidents, map = map }
  return map
end

--- The payback board. view "characters" (default): one row per character.
--- view "players": characters that share a BattleTag are one row, with their
--- points and kills added up. Rows: { rank, name, kills, points, last, me,
--- account, chars }. A player's name is their BattleTag.
function KOS:Leaderboard(view, scope)
  view = (view == "players") and "players" or "characters"
  scope = (scope == "season") and "season" or "all"
  local a = self:Analysis()
  local now = time()
  local season = KOS.Season.Current(now)

  -- Who has points: everything we hold, or only what was earned this season
  -- (the payback feed says who got what and when).
  local avs = a.avengers
  if scope == "season" then
    local byKey, list = {}, {}
    for _, e in ipairs(a.feed) do
      if e.at >= season.startsAt then
        local k = Engine.key(e.by)
        local g = byKey[k]
        if not g then g = { name = e.by, kills = 0, points = 0, lastAt = 0 }; byKey[k] = g; list[#list + 1] = g end
        g.kills, g.points = g.kills + 1, g.points + e.points
        if e.at > g.lastAt then g.lastAt = e.at end
      end
    end
    table.sort(list, function(x, y)
      if x.points ~= y.points then return x.points > y.points end
      if x.kills ~= y.kills then return x.kills > y.kills end
      if x.lastAt ~= y.lastAt then return x.lastAt > y.lastAt end
      return x.name < y.name
    end)
    avs = list
  end
  local mine = Engine.key(KOS.FullName and KOS.FullName("player") or "")
  local rows, me = {}, nil

  if view == "players" then
    local map, groups, order = self:AccountMap(), {}, {}
    for _, av in ipairs(avs) do
      local acct = map[Engine.key(av.name)]
      local k = acct and ("a:" .. acct:lower()) or ("c:" .. Engine.key(av.name))
      local g = groups[k]
      if not g then
        g = { name = acct or av.name, account = acct, chars = {}, kills = 0, points = 0, last = nil, me = false }
        groups[k] = g
        order[#order + 1] = g
      end
      g.kills, g.points = g.kills + av.kills, g.points + av.points
      if av.lastAt and (not g.last or av.lastAt > g.last) then g.last = av.lastAt end
      g.chars[#g.chars + 1] = av.name
      if Engine.key(av.name) == mine then g.me = true end
    end
    table.sort(order, function(x, y)
      if x.points ~= y.points then return x.points > y.points end
      if x.kills ~= y.kills then return x.kills > y.kills end
      if (x.last or 0) ~= (y.last or 0) then return (x.last or 0) > (y.last or 0) end
      return x.name < y.name
    end)
    for i, g in ipairs(order) do
      g.rank = i
      rows[i] = g
      if g.me then me = g end
    end
  else
    local map = self:AccountMap()
    for i, av in ipairs(avs) do
      local row = { rank = i, name = av.name, kills = av.kills, points = av.points, last = av.lastAt,
                    me = Engine.key(av.name) == mine, account = map[Engine.key(av.name)], chars = { av.name } }
      rows[i] = row
      if row.me then me = row end
    end
  end

  for _, row in ipairs(rows) do row.tier = KOS.Season.Rank(row.points) end

  return { rows = rows, ours = a.ours, theirs = a.theirs, feed = a.feed, me = me,
           myRank = me and me.rank or nil, view = view, scope = scope, season = season }
end

--- How many days of history the rules care about, for pruning.
function KOS.RetentionDays() return 90 end

--- /kos score: the leaderboard, the crew record and the Most Wanted board.
function KOS:PrintScore()
  local lb = KOS:Leaderboard()
  KOS.Say("payback board  " .. GREY .. "(crew " .. KOS.ScoreText(lb.ours, lb.theirs) .. ", us/them)|r")

  if #lb.rows == 0 then
    print("  " .. GREY .. "Nobody has gotten anyone back yet. Kill someone on the list, then /kos revenge.|r")
  else
    for i = 1, math.min(#lb.rows, 5) do
      local a = lb.rows[i]
      print("  " .. i .. ". " .. a.name .. "  " .. GREEN .. a.points .. (a.points == 1 and " pt" or " pts") .. "|r  "
        .. GREY .. a.kills .. (a.kills == 1 and " kill" or " kills") .. "|r")
    end
  end

  local board = KOS:Analysis().board
  if #board > 0 then
    print("  " .. ORANGE .. "Most Wanted:|r")
    for _, e in ipairs(board) do
      print("    #" .. e.boardRank .. " " .. e.name .. "  " .. KOS.ScoreText(e.ours, e.theirs)
        .. "  " .. GREY .. (e.threatTier or "") .. " (threat " .. KOS.Num(e.threat) .. ")|r"
        .. "  " .. ORANGE .. "+" .. e.bounty .. "|r")
    end
  end
end

--- /kos help
function KOS:PrintHelp()
  KOS.Say("GoopKOS " .. (KOS.VERSION or "?") .. "  " .. GREY .. "/kos <command>|r")
  local rows = {
    { "/kos open", "the GoopKOS window (also the minimap button). /goopkos works too, if another addon took /kos" },
    { "/kos bounties|leaderboard|settings", "open the window on that tab" },
    { "/kos [note]", "log your target (they got us)" },
    { "/kos add Name [note]", "log someone by name" },
    { "/kos pledge Name 10g [1h|6h|24h|standing]", "put gold on someone's head (or use the Bounties tab)" },
    { "/kos ledger", "who owes you gold, and who you owe" },
    { "/kos recent", "pick from enemies you just saw" },
    { "/kos revenge [Name]", "you got them back (target the body)" },
    { "/kos hunt [Name]", "commit to hunting someone (your target by default); /kos hunt stop to give up" },
    { "/kos profile [Name]", "a full page on an enemy or a player (or double-click a row in the window)" },
    { "/kos nearby [on|off|far|near]", "why the KOS nearby banner did or did not show; on/off = enemy nameplates; far = draw them out to 60 yards" },
    { "/kos list", "everyone on the list, Most Wanted first" },
    { "/kos score", "payback leaderboard and the Most Wanted board" },
    { "/kos check [Name]", "is someone on the list? (uses your target)" },
    { "/kos death", "try the \"who killed you\" window without dying" },
    { "/kos recap", "who killed you, from the death recap" },
    { "/kos badge up|down|left|right|above|below|reset", "move the [KOS] tag on nameplates" },
    { "/kos plates on|off", "the [KOS] badge over nameplates" },
    { "/kos sync on|off", "share with other GoopKOS users" },
    { "/kos status", "faction, entries and sync connection" },
    { "/kos version", "your addon version" },
  }
  for _, r in ipairs(rows) do
    print("  " .. ORANGE .. r[1] .. "|r  " .. GREY .. r[2] .. "|r")
  end
  print("  " .. GREEN .. "The game:|r every enemy has a score, us/them. They kill one of us: 0/1."
    .. " Get them back: 1/1.")
  print("  " .. KOS.RulesText())
  print("  " .. GREY .. "Dying opens the \"who gooped you\" box. Killing someone on the list opens a Revenge? box.|r")
end
