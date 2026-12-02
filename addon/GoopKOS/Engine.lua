local ADDON_NAME, KOS = ...

-- The scoring engine: us/them, Threat, Hated, the Most Wanted board, claims.
--
-- This is the Lua twin of packages/core/src/threat.ts. Read that file's header
-- for the rules in words. The two are kept identical by golden test vectors
-- (packages/core/test/golden/engine-v1.json) that both engines must reproduce,
-- and the numbers come from RulesData.lua, generated from rules-v1.json.
--
-- Pure: a function of the incident list and a point in time. No saved state,
-- no WoW API. Keep it that way so it can be tested outside the game.
--
-- Lua 5.1 only (what WoW runs): no bit operators, no goto, no integer division.

local Engine = {}
KOS.Engine = Engine

local DAY = 86400

local function round(x) return math.floor(x + 0.5) end

local function decay(value, seconds, halfLifeDays)
  if seconds <= 0 or value == 0 then return value end
  return value * 2 ^ (-seconds / (halfLifeDays * DAY))
end

--- Case and spacing do not matter in a name.
local function key(s)
  s = tostring(s):lower()
  s = s:gsub("^%s+", "")
  s = s:gsub("%s+$", "")
  s = s:gsub("%s+", " ")
  return s
end
Engine.key = key

local function trim(s)
  s = tostring(s)
  s = s:gsub("^%s+", "")
  s = s:gsub("%s+$", "")
  return s
end

--- Integer bit test with arithmetic only.
function Engine.hasFlag(flags, bit)
  return type(flags) == "number" and math.floor(flags / bit) % 2 == 1
end

function Engine.pounceBonus(hp, rules)
  if type(hp) ~= "number" then return 0 end
  for _, step in ipairs(rules.pounce) do
    if hp < step.hpBelow then return step.bonus end
  end
  return 0
end

function Engine.tierName(value, tiers)
  local name = nil
  for _, t in ipairs(tiers) do
    if value >= t.min then name = t.name end
  end
  return name
end

local function idLess(a, b) return a < b end

--- Camp events for every enemy, with the doubling already applied.
local function campEvents(kills, asOf, rules)
  local gap = rules.camp.gapMinutes * 60
  local byEnemy, enemyOrder = {}, {}
  for _, k in ipairs(kills) do
    local ek = key(k.name)
    if not byEnemy[ek] then byEnemy[ek] = {}; enemyOrder[#enemyOrder + 1] = ek end
    table.insert(byEnemy[ek], k)
  end

  local out = {}
  for _, enemy in ipairs(enemyOrder) do
    local list = byEnemy[enemy]
    local intervals = {}

    -- Killed more than once by them, close together, same person: a camp.
    local byVictim, victimOrder = {}, {}
    for _, k in ipairs(list) do
      local v = key(k.reportedBy)
      if not byVictim[v] then byVictim[v] = {}; victimOrder[#victimOrder + 1] = v end
      table.insert(byVictim[v], k)
    end
    for _, v in ipairs(victimOrder) do
      local mine = byVictim[v]
      table.sort(mine, function(a, b)
        if a.occurredAt ~= b.occurredAt then return a.occurredAt < b.occurredAt end
        return idLess(tostring(a.clientId), tostring(b.clientId))
      end)
      local first = mine[1].occurredAt
      local last, count = first, 1
      for i = 2, #mine do
        local t = mine[i].occurredAt
        if t - last <= gap then
          last = t
          count = count + 1
        else
          if count >= 2 then intervals[#intervals + 1] = { start = first, stop = last } end
          first, last, count = t, t, 1
        end
      end
      if count >= 2 then intervals[#intervals + 1] = { start = first, stop = last } end
    end

    -- The victim tagged it: they were camped for this long.
    for _, k in ipairs(list) do
      if Engine.hasFlag(k.flags, rules.flags.camp) then
        local len = (type(k.dead) == "number" and k.dead > 0) and k.dead or rules.camp.tagDefaultSeconds
        intervals[#intervals + 1] = { start = k.occurredAt, stop = k.occurredAt + len }
      end
    end

    if #intervals > 0 then
      -- Overlapping or touching intervals are one camp.
      table.sort(intervals, function(a, b)
        if a.start ~= b.start then return a.start < b.start end
        return a.stop < b.stop
      end)
      local merged = {}
      for _, iv in ipairs(intervals) do
        local top = merged[#merged]
        if top and iv.start <= top.stop + gap then
          if iv.stop > top.stop then top.stop = iv.stop end
        else
          merged[#merged + 1] = { start = iv.start, stop = iv.stop }
        end
      end

      -- The same enemy camping again doubles the bonus, up to the cap; the
      -- count starts over after a long quiet stretch.
      local n, prevEnd = 0, 0
      for _, c in ipairs(merged) do
        if n > 0 and c.start - prevEnd <= rules.camp.resetDays * DAY then n = n + 1 else n = 1 end
        prevEnd = c.stop
        local minutes = math.min((c.stop - c.start) / 60, rules.camp.maxLengthMinutes)
        local bonus = rules.camp.base + math.floor(minutes / 10) * rules.camp.perTenMinutes
        local weight = bonus * 2 ^ math.min(n - 1, rules.camp.maxDoublings)
        out[#out + 1] = {
          t = math.min(c.stop, asOf), order = 1, id = "camp:" .. enemy .. ":" .. c.stop, enemy = enemy,
          campWeight = weight, campStart = c.start, campEnd = c.stop,
        }
      end
    end
  end
  return out
end

--- Replay the incidents up to asOf and return everything the UI needs:
--- { asOf, enemies, byKey, board, avengers, feed, ours, theirs }.
--- Events after asOf are ignored, so asking twice (now, a day ago) gives a trend.
function Engine.analyze(events, asOf, rules)
  rules = rules or KOS.RULES

  local seen, kills = {}, {}
  for _, e in ipairs(events) do
    if type(e) == "table" and type(e.name) == "string" and trim(e.name) ~= ""
      and type(e.occurredAt) == "number" and e.occurredAt <= asOf then
      seen[#seen + 1] = e
      if e.kind ~= "revenge" then kills[#kills + 1] = e end
    end
  end

  local items = {}
  for _, ev in ipairs(seen) do
    items[#items + 1] = {
      t = ev.occurredAt, order = (ev.kind == "revenge") and 2 or 0,
      id = tostring(ev.clientId), ev = ev, enemy = key(ev.name),
    }
  end
  for _, c in ipairs(campEvents(kills, asOf, rules)) do items[#items + 1] = c end
  table.sort(items, function(a, b)
    if a.t ~= b.t then return a.t < b.t end
    if a.order ~= b.order then return a.order < b.order end
    return idLess(a.id, b.id)
  end)

  local states = {}
  local function get(k, name)
    local s = states[k]
    if not s then
      s = {
        key = k, name = trim(name), ours = 0, theirs = 0, base = 0, camp = 0, last = 0,
        victims = {}, lastKillAt = 0, camps = { count = 0, longestSeconds = 0, lastAt = 0 },
      }
      states[k] = s
    end
    return s
  end
  local function touch(s, t)
    if s.last == 0 then s.last = t end
    s.base = decay(s.base, t - s.last, rules.threat.halfLifeDays)
    s.camp = decay(s.camp, t - s.last, rules.threat.campHalfLifeDays)
    if t > s.last then s.last = t end
  end
  local function threatAt(s, t)
    return decay(s.base, t - s.last, rules.threat.halfLifeDays) + decay(s.camp, t - s.last, rules.threat.campHalfLifeDays)
  end
  local function boardAt(t)
    local list = {}
    for k, s in pairs(states) do
      local v = threatAt(s, t)
      if v >= rules.board.minThreat then list[#list + 1] = { k = k, v = v } end
    end
    table.sort(list, function(a, b)
      if a.v ~= b.v then return a.v > b.v end
      return a.k < b.k
    end)
    local out = {}
    for i = 1, math.min(#list, rules.board.size) do out[i] = list[i].k end
    return out
  end
  local function contains(list, k)
    for i, x in ipairs(list) do if x == k then return i end end
    return nil
  end

  local avengers, avengerList, feed = {}, {}, {}
  local ours, theirs = 0, 0

  for _, it in ipairs(items) do
    if it.campWeight then
      local s = states[it.enemy]
      touch(s, it.t)
      s.camp = s.camp + it.campWeight
      s.camps.count = s.camps.count + 1
      s.camps.longestSeconds = math.max(s.camps.longestSeconds, it.campEnd - it.campStart)
      s.camps.lastAt = it.campEnd
    else
      local ev = it.ev
      local s = get(it.enemy, ev.name)
      local victim = key(ev.reportedBy or "")

      if ev.kind ~= "revenge" then
        touch(s, it.t)
        local w = rules.kill.base + Engine.pounceBonus(ev.hp, rules)
        if Engine.hasFlag(ev.flags, rules.flags.sabotage) then w = w + rules.sabotageBonus end
        s.base = s.base + w
        s.theirs = s.theirs + 1
        theirs = theirs + 1
        if it.t > s.lastKillAt then s.lastKillAt = it.t end
        local v = s.victims[victim] or { acc = 0, last = it.t }
        v.acc = math.min(rules.hated.perVictimCap, decay(v.acc, it.t - v.last, rules.hated.halfLifeDays) + rules.hated.perKill)
        v.last = it.t
        s.victims[victim] = v
      else
        -- Revenge: collect the bounty if they are on the board, else the flat amount.
        local onBoard = contains(boardAt(it.t), it.enemy) ~= nil
        local points = rules.claim.flatPoints
        if onBoard then
          points = math.max(rules.claim.minBountyPoints, round(threatAt(s, it.t)))
          touch(s, it.t)
          s.base = s.base * rules.claim.threatFactor
          s.camp = s.camp * rules.claim.threatFactor
        end
        -- A hunt finished on purpose pays a bonus on top (the avenger tagged it).
        if Engine.hasFlag(ev.flags, rules.flags.hunted) then points = points + rules.claim.huntBonus end
        s.ours = s.ours + 1
        ours = ours + 1
        local v = s.victims[victim]
        if v then v.acc = 0; v.last = it.t end

        local by = trim(ev.reportedBy or "")
        local a = avengers[victim]
        if not a then
          a = { name = by, kills = 0, points = 0, lastAt = 0 }
          avengers[victim] = a
          avengerList[#avengerList + 1] = a
        end
        a.kills = a.kills + 1
        a.points = a.points + points
        a.lastAt = it.t
        feed[#feed + 1] = { target = s.name, by = by, at = it.t, points = points, bountied = onBoard, ours = s.ours, theirs = s.theirs }
      end
    end
  end

  -- The picture at asOf.
  local boardKeys = boardAt(asOf)
  local enemies, byKey = {}, {}
  for k, s in pairs(states) do
    local threat = threatAt(s, asOf)
    local hated = 0
    for _, v in pairs(s.victims) do hated = hated + decay(v.acc, asOf - v.last, rules.hated.halfLifeDays) end
    local rank = contains(boardKeys, k)
    local e = {
      key = k, name = s.name, ours = s.ours, theirs = s.theirs,
      threat = threat, hated = hated,
      threatTier = Engine.tierName(threat, rules.threatTiers),
      hatedTier = Engine.tierName(hated, rules.hatedTiers),
      onBoard = rank ~= nil, boardRank = rank,
      bounty = rank and math.max(rules.claim.minBountyPoints, round(threat)) or rules.claim.flatPoints,
      lastKillAt = s.lastKillAt,
      camps = { count = s.camps.count, longestSeconds = s.camps.longestSeconds, lastAt = s.camps.lastAt },
    }
    enemies[#enemies + 1] = e
    byKey[k] = e
  end
  table.sort(enemies, function(a, b)
    local ra, rb = a.boardRank or 1e9, b.boardRank or 1e9
    if ra ~= rb then return ra < rb end
    if a.threat ~= b.threat then return a.threat > b.threat end
    return a.key < b.key
  end)

  local board = {}
  for i, k in ipairs(boardKeys) do board[i] = byKey[k] end

  table.sort(avengerList, function(a, b)
    if a.points ~= b.points then return a.points > b.points end
    if a.kills ~= b.kills then return a.kills > b.kills end
    if a.lastAt ~= b.lastAt then return a.lastAt > b.lastAt end
    return key(a.name) < key(b.name)
  end)

  local newestFirst = {}
  for i = #feed, 1, -1 do newestFirst[#newestFirst + 1] = feed[i] end

  return {
    asOf = asOf, enemies = enemies, byKey = byKey, board = board,
    avengers = avengerList, feed = newestFirst, ours = ours, theirs = theirs,
  }
end
