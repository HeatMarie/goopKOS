local ADDON_NAME, KOS = ...

-- Profiles: a page for everyone. Enemies get their record, why they matter, who
-- they hurt and who got them. Players (the good guys) get their rank, their best
-- payback, their hunts and who keeps killing them. Everything is replayed from the
-- incidents we already hold; nothing is stored.
--
-- Two halves: the data (EnemyProfile, PlayerProfile, Status, Movement, Pot), which
-- the Hit List, the Bounties tab and the profile window all read, and the window.

local P = {}
KOS.Profile = P

local Engine = KOS.Engine
local UI = KOS.UI
local C, HEX = UI.C, UI.HEX
local DAY = 86400

local function key(name) return Engine.key(name or "") end

local function topOf(counts, n)
  local list = {}
  for k, v in pairs(counts) do list[#list + 1] = { name = v.name, count = v.count, key = k } end
  table.sort(list, function(a, b)
    if a.count ~= b.count then return a.count > b.count end
    return a.key < b.key
  end)
  while #list > (n or 3) do table.remove(list) end
  return list
end

local function bump(counts, name)
  if not name or name == "" then return end
  local k = key(name)
  local c = counts[k]
  if not c then c = { name = name, count = 0 }; counts[k] = c end
  c.count = c.count + 1
end

local function joined(list, n)
  local out = {}
  for i = 1, math.min(#list, n or 3) do
    out[#out + 1] = list[i].name .. (list[i].count > 1 and (" x" .. list[i].count) or "")
  end
  return table.concat(out, ", ")
end

-- ===================================================================
-- Board movement and the pot
-- ===================================================================

--- Where everyone on the board stood a day ago: key -> rank, or nil when they were
--- not on it. Cached with the data, since it only moves when incidents do.
function P.Yesterday()
  local c = KOS.yesterdayCache
  if c and c.version == (KOS.dataVersion or 0) and c.count == #GoopKOSDB.incidents and time() - c.at < 300 then
    return c.map
  end
  local map = {}
  for _, e in ipairs(KOS:Analysis(time() - DAY).board) do map[e.key] = e.boardRank end
  KOS.yesterdayCache = { version = KOS.dataVersion or 0, count = #GoopKOSDB.incidents, at = time(), map = map }
  return map
end

--- "NEW", "up 2", "down 1", "same" or nil (not on the board).
--- Second value: the word with colour.
function P.Movement(info)
  if not info or not info.onBoard then return nil end
  local before = P.Yesterday()[info.key or key(info.name)]
  if not before then return "NEW", HEX.green .. "NEW|r" end
  local d = before - info.boardRank
  if d > 0 then return "up " .. d, HEX.green .. "up " .. d .. "|r" end
  if d < 0 then return "down " .. -d, HEX.orange .. "down " .. -d .. "|r" end
  return "same", HEX.grey .. "same|r"
end

--- What getting them is worth: points (bounty plus the hunt bonus) and the gold
--- pledged on them. { points, bounty, bonus, gold }
function P.Pot(name)
  local info = KOS:EnemyInfo(name)
  local bounty = info and info.bounty or KOS.RULES.claim.flatPoints
  local pool = KOS.Ledger and KOS.Ledger.PoolFor(name)
  return { points = bounty + KOS.RULES.claim.huntBonus, bounty = bounty,
           bonus = KOS.RULES.claim.huntBonus, gold = pool and pool.total or 0 }
end

-- ===================================================================
-- Enemies
-- ===================================================================

--- One enemy's page, or nil when they are not on the list.
function P.Enemy(name)
  local info = KOS:EnemyInfo(name)
  if not info or info.theirs == 0 then return nil end
  local k = info.key
  local now = time()

  local p = {
    key = k, name = info.name, ours = info.ours, theirs = info.theirs,
    threat = info.threat, threatTier = info.threatTier, hated = info.hated, hatedTier = info.hatedTier,
    onBoard = info.onBoard, boardRank = info.boardRank, camps = info.camps,
    kills7 = 0, kills30 = 0, pounces = 0, sabotage = 0, tagged = 0,
    streak = 0, lastKillAt = info.lastKillAt,
  }
  local victims, avengers, victimCount = {}, {}, {}
  local lastRevenge = 0
  local kills = {}
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.name and key(e.name) == k then
      p.class = e.class or p.class
      p.level = e.level or p.level
      if not p.firstAt or (e.occurredAt or 0) < p.firstAt then p.firstAt = e.occurredAt end
      if e.kind == "revenge" then
        bump(avengers, e.reportedBy)
        if (e.occurredAt or 0) > lastRevenge then lastRevenge = e.occurredAt or 0 end
      else
        local at = e.occurredAt or 0
        kills[#kills + 1] = at
        bump(victims, e.reportedBy)
        victimCount[key(e.reportedBy)] = true
        if now - at <= 7 * DAY then p.kills7 = p.kills7 + 1 end
        if now - at <= 30 * DAY then p.kills30 = p.kills30 + 1 end
        if type(e.hp) == "number" and e.hp < KOS.RULES.pounce[#KOS.RULES.pounce].hpBelow then p.pounces = p.pounces + 1 end
        if Engine.hasFlag(e.flags, KOS.RULES.flags.sabotage) then p.sabotage = p.sabotage + 1 end
        if at > (p.lastAt or 0) then p.lastAt, p.zone, p.by = at, e.zone, e.reportedBy end
      end
    end
  end
  -- A streak: kills on us since anyone last got them back (within two weeks).
  for _, at in ipairs(kills) do
    if at > lastRevenge and now - at <= 14 * DAY then p.streak = p.streak + 1 end
  end
  p.victims, p.avengers = topOf(victims, 3), topOf(avengers, 3)
  p.victimTotal = 0
  for _ in pairs(victimCount) do p.victimTotal = p.victimTotal + 1 end
  p.with = KOS:Crew(info.name)
  p.pot = P.Pot(info.name)
  p.move, p.moveHex = P.Movement(info)
  local hunt = KOS.Hunt and KOS.Hunt.HuntedBy(info.name)
  p.hunt = hunt
  p.status = P.Status(p)
  p.why = P.Why(p)
  return p
end

--- The badges for an enemy, most important first:
--- { { text, hex } ... } and the shortest tag for a list row.
function P.Status(p)
  local out = {}
  local function add(text, hex, short) out[#out + 1] = { text = text, hex = hex, short = short } end
  if p.hunt then
    add(p.hunt.mine and "HUNTED BY YOU" or ("HUNTED BY " .. p.hunt.hunter:upper()), HEX.green, "HUNT")
  end
  if p.streak >= 3 then add("ON A STREAK x" .. p.streak, HEX.orange, "x" .. p.streak) end
  if p.camps and p.camps.count > 0 then add("CAMPER x" .. p.camps.count, "|cffff3b5c", "CAMP") end
  if p.ours > p.theirs then add("WE LEAD " .. p.ours .. "-" .. p.theirs, HEX.green, "LEAD")
  elseif p.ours == p.theirs and p.ours > 0 then add("EVEN " .. p.ours .. "-" .. p.theirs, HEX.cyan, "EVEN") end
  if not p.onBoard and p.lastKillAt and p.lastKillAt > 0 and time() - p.lastKillAt > 14 * DAY then
    add("COOLING OFF", HEX.grey, "COOL")
  end
  return out
end

--- Why they are where they are, in words: what is feeding their Threat.
function P.Why(p)
  local bits = {}
  if p.kills7 > 0 then
    bits[#bits + 1] = p.kills7 .. (p.kills7 == 1 and " kill" or " kills") .. " this week"
  elseif p.kills30 > 0 then
    bits[#bits + 1] = p.kills30 .. (p.kills30 == 1 and " kill" or " kills") .. " this month"
  end
  if p.camps and p.camps.count > 0 then
    bits[#bits + 1] = p.camps.count .. (p.camps.count == 1 and " camp" or " camps")
  end
  if p.pounces > 0 then bits[#bits + 1] = p.pounces .. " on the weak" end
  if p.sabotage > 0 then bits[#bits + 1] = p.sabotage .. " quest " .. (p.sabotage == 1 and "ruin" or "ruins") end
  if p.victimTotal > 1 then bits[#bits + 1] = p.victimTotal .. " victims" end
  if #bits == 0 then
    return p.theirs == 1 and "got one of us once" or ("got us " .. p.theirs .. " times, a while ago")
  end
  return table.concat(bits, ", ")
end

-- ===================================================================
-- Players (the good guys)
-- ===================================================================

--- A death is one time somebody died, however many killers it had: incidents that
--- share a deathId are one death.
local function deathKey(e)
  return e.deathId and ("d:" .. e.deathId) or ("i:" .. tostring(e.clientId or e.occurredAt))
end

--- Everyone who has ever logged anything, as one row per player (characters of one
--- BattleTag together), with kills and deaths. Best fighters first.
--- Row: { rank, name, account, chars, kills, deaths, kd, points, last, me, tier }.
function P.People()
  local map = KOS:AccountMap()
  local mine = key(KOS.FullName and KOS.FullName("player") or "")
  local groups, order = {}, {}
  for _, e in ipairs(GoopKOSDB.incidents) do
    local who = e.reportedBy
    if who and who ~= "" then
      local acct = map[key(who)]
      local gk = acct and ("a:" .. acct:lower()) or ("c:" .. key(who))
      local g = groups[gk]
      if not g then
        g = { name = acct or who, account = acct, chars = {}, charSet = {}, kills = 0, deathSet = {}, deaths = 0, points = 0, last = nil, me = false }
        groups[gk] = g
        order[#order + 1] = g
      end
      if not g.charSet[key(who)] then g.charSet[key(who)] = true; g.chars[#g.chars + 1] = who end
      if key(who) == mine then g.me = true end
      if e.kind == "revenge" then
        g.kills = g.kills + 1
      else
        local dk = deathKey(e)
        if not g.deathSet[dk] then g.deathSet[dk] = true; g.deaths = g.deaths + 1 end
      end
      if not g.last or (e.occurredAt or 0) > g.last then g.last = e.occurredAt end
    end
  end

  -- Points and season rank come from the payback board.
  local function pointsBy(scope)
    local out = {}
    for _, r in ipairs(KOS:Leaderboard("players", scope).rows) do
      out[r.account and ("a:" .. r.account:lower()) or ("c:" .. key(r.name))] = r.points
    end
    return out
  end
  local allPts, seasonPts = pointsBy("all"), pointsBy("season")
  for gk, g in pairs(groups) do
    g.points = allPts[gk] or 0
    g.tier = KOS.Season.Rank(seasonPts[gk] or 0)
    g.kd = g.deaths > 0 and (g.kills / g.deaths) or g.kills
    g.kdText = (g.deaths == 0 and g.kills == 0) and "-" or (g.deaths == 0 and "perfect" or string.format("%.1f", g.kd))
  end
  table.sort(order, function(a, b)
    if a.kills ~= b.kills then return a.kills > b.kills end
    if a.deaths ~= b.deaths then return a.deaths < b.deaths end
    return a.name:lower() < b.name:lower()
  end)
  for i, g in ipairs(order) do g.rank = i end
  return order
end

--- A player's page from a Leaderboard row (name, account, chars, points, kills).
function P.Player(row)
  if not row then return nil end
  local mine = {}
  for _, ch in ipairs(row.chars or { row.name }) do mine[key(ch)] = true end
  local p = {
    name = row.name, account = row.account, chars = row.chars or { row.name }, me = row.me,
    points = row.points or 0, last = row.last, tier = row.tier,
    hunts = 0, timesHit = 0, best = nil,
  }
  local a = KOS:Analysis()
  for _, f in ipairs(a.feed) do
    if mine[key(f.by)] and (not p.best or f.points > p.best.points) then
      p.best = { target = f.target, points = f.points, at = f.at }
    end
  end
  local targets, nemeses = {}, {}
  local now = time()
  p.kills, p.deaths = 0, 0
  p.kills7, p.deaths7, p.kills30, p.deaths30 = 0, 0, 0, 0
  local seenDeath, events = {}, {}
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.reportedBy and mine[key(e.reportedBy)] then
      local at = e.occurredAt or 0
      if e.kind == "revenge" then
        p.kills = p.kills + 1
        if now - at <= 7 * DAY then p.kills7 = p.kills7 + 1 end
        if now - at <= 30 * DAY then p.kills30 = p.kills30 + 1 end
        bump(targets, e.name)
        if Engine.hasFlag(e.flags, KOS.RULES.flags.hunted) then p.hunts = p.hunts + 1 end
        events[#events + 1] = { at = at, kill = true }
      else
        bump(nemeses, e.name)
        local dk = deathKey(e)
        if not seenDeath[dk] then
          seenDeath[dk] = true
          p.deaths = p.deaths + 1
          if now - at <= 7 * DAY then p.deaths7 = p.deaths7 + 1 end
          if now - at <= 30 * DAY then p.deaths30 = p.deaths30 + 1 end
          events[#events + 1] = { at = at, kill = false }
        end
      end
      if not p.first or at < p.first then p.first = at end
      if not p.lastAt or at > p.lastAt then p.lastAt = at end
    end
  end
  p.timesHit = p.deaths
  p.kd = p.deaths > 0 and (p.kills / p.deaths) or p.kills
  -- Kill streak: kills in a row without dying. Current and best.
  table.sort(events, function(a, b) if a.at ~= b.at then return a.at < b.at end return a.kill and not b.kill end)
  p.streak, p.bestStreak = 0, 0
  for _, ev in ipairs(events) do
    if ev.kill then
      p.streak = p.streak + 1
      if p.streak > p.bestStreak then p.bestStreak = p.streak end
    else
      p.streak = 0
    end
  end
  p.topTarget = topOf(targets, 1)[1]
  p.nemesis = topOf(nemeses, 1)[1]

  -- Season standing, whichever view the board is on.
  local season = KOS:Leaderboard("players", "season")
  for _, r in ipairs(season.rows) do
    local same = (row.account and r.account == row.account) or key(r.name) == key(row.name)
    if same then p.season = r; break end
  end
  p.seasonInfo = season.season
  return p
end

-- ===================================================================
-- The window
-- ===================================================================

local win
local ROWS = 11

local function build()
  win = UI.Panel("GoopKOSProfileWindow", 400, 470, "")
  win:SetFrameStrata("FULLSCREEN_DIALOG")

  win.name = win:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
  win.name:SetPoint("TOPLEFT", 14, -34)
  win.name:SetWidth(370)
  win.name:SetJustifyH("LEFT")
  win.name:SetWordWrap(false)
  win.sub = win:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  win.sub:SetPoint("TOPLEFT", 14, -62)
  win.sub:SetWidth(370)
  win.sub:SetJustifyH("LEFT")
  win.sub:SetWordWrap(false)
  win.badges = win:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  win.badges:SetPoint("TOPLEFT", 14, -84)
  win.badges:SetWidth(370)
  win.badges:SetJustifyH("LEFT")
  win.badges:SetWordWrap(false)

  win.rows = {}
  for i = 1, ROWS do
    local r = {}
    r.bg = win:CreateTexture(nil, "BACKGROUND")
    r.bg:SetPoint("TOPLEFT", 10, -110 - (i - 1) * 24)
    r.bg:SetSize(380, 22)
    r.bg:SetColorTexture(C.field[1], C.field[2], C.field[3], 1)
    r.label = win:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
    r.label:SetPoint("TOPLEFT", 18, -115 - (i - 1) * 24)
    r.label:SetWidth(110)
    r.label:SetJustifyH("LEFT")
    r.label:SetTextColor(C.dim[1], C.dim[2], C.dim[3])
    r.value = win:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    r.value:SetPoint("TOPLEFT", 130, -114 - (i - 1) * 24)
    r.value:SetWidth(252)
    r.value:SetJustifyH("LEFT")
    r.value:SetWordWrap(false)
    win.rows[i] = r
  end

  win.story = win:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  win.story:SetPoint("TOPLEFT", 14, -380)
  win.story:SetWidth(372)
  win.story:SetHeight(34)
  win.story:SetJustifyH("LEFT")
  win.story:SetJustifyV("TOP")
  win.story:SetWordWrap(true)

  local function button(text, r, g, b, x)
    local btn = UI.Button(win, text, r, g, b)
    btn:SetSize(116, 26)
    btn:SetPoint("BOTTOMLEFT", x, 12)
    return btn
  end
  win.hunt = button("Hunt", C.green[1], C.green[2], C.green[3], 12)
  win.pledge = button("Pledge gold", C.pink[1], C.pink[2], C.pink[3], 140)
  win.revenge = button("Got revenge", C.cyan[1], C.cyan[2], C.cyan[3], 268)
  win.hunt:SetScript("OnClick", function()
    local e = win.enemy
    if not e then return end
    if e.hunt and e.hunt.mine then KOS.Hunt.Stop() else
      local ok, why = KOS.Hunt.Commit(e.name)
      if not ok then KOS.Say(e.name .. ": " .. why .. ".") end
    end
    P.ShowEnemy(e.name)
  end)
  win.pledge:SetScript("OnClick", function()
    if win.enemy and KOS.PledgeOn then KOS.PledgeOn({ name = win.enemy.name, class = win.enemy.class, level = win.enemy.level }) end
  end)
  win.revenge:SetScript("OnClick", function()
    local e = win.enemy
    if e then KOS:Record(e.name, "revenge", nil, nil, nil, e); P.ShowEnemy(e.name) end
  end)
  win:Hide()
end

--- Sit beside the main window (to its right) instead of covering it. If the
--- profile is already up, leave it where the player put it.
local function place()
  if win:IsShown() then return end
  win:ClearAllPoints()
  local main = GoopKOSMainWindow
  if main and main:IsShown() then
    win:SetPoint("TOPLEFT", main, "TOPRIGHT", 6, 0)
  else
    win:SetPoint("CENTER", 0, 0)
  end
end

local function set(i, label, value)
  local r = win.rows[i]
  r.label:SetText(label or "")
  r.value:SetText(value or "")
  r.bg:SetShown(label ~= nil)
  r.label:SetShown(label ~= nil)
  r.value:SetShown(label ~= nil)
end

local function tierText(value, tier)
  if not tier then return HEX.grey .. "faded away|r" end
  return HEX.title .. KOS.Num(value) .. "|r  " .. tier
end

local function moneyText(pot)
  return HEX.green .. "+" .. pot.points .. " pts|r" .. HEX.grey .. "  (bounty " .. pot.bounty .. " + hunt " .. pot.bonus .. ")|r"
    .. (pot.gold > 0 and ("  " .. "+ " .. KOS.Ledger.MoneyC(pot.gold) .. HEX.grey .. " pledged|r") or "")
end

--- Open an enemy's page. Returns true when they are on the list.
function P.ShowEnemy(name)
  local e = P.Enemy(name)
  if not e then return false end
  if not win then build() end
  win.enemy = e
  win.title:SetText("")
  local r, g, b = UI.ClassRGB(e.class)
  win.name:SetText(e.name)
  win.name:SetTextColor(r, g, b)
  win.sub:SetText(HEX.grey .. "ENEMY   |r" .. (e.level and ("level " .. e.level .. "  ") or "") .. (e.zone and (HEX.grey .. "last in " .. e.zone .. "|r") or ""))
  local badges = {}
  if e.onBoard then badges[#badges + 1] = HEX.pink .. "MOST WANTED #" .. e.boardRank .. "|r" end
  for _, s in ipairs(e.status) do badges[#badges + 1] = s.hex .. s.text .. "|r" end
  win.badges:SetText(table.concat(badges, HEX.grey .. "  .  |r"))

  local mv
  if e.move == "NEW" then mv = HEX.green .. "new on the board|r"
  elseif e.move == "same" then mv = HEX.grey .. "same as yesterday|r"
  elseif e.move then mv = (e.moveHex or e.move) .. HEX.grey .. " since yesterday|r" end
  set(1, "WORTH", moneyText(e.pot))
  set(2, "BOARD", e.onBoard and ("#" .. e.boardRank .. (mv and ("   " .. mv) or "")) or (HEX.grey .. "not on the board|r"))
  set(3, "US / THEM", HEX.title .. KOS.ScoreText(e.ours, e.theirs) .. "|r" .. HEX.grey .. (e.ours > e.theirs and "   we are ahead" or (e.ours == e.theirs and "   even" or "   they are ahead")) .. "|r")
  set(4, "THREAT", tierText(e.threat, e.threatTier))
  set(5, "HATED", tierText(e.hated, e.hatedTier))
  set(6, "KILLS ON US", e.kills7 .. " this week   " .. e.kills30 .. " this month   " .. e.theirs .. " total")
  set(7, "CAMPS", (e.camps and e.camps.count > 0) and (e.camps.count .. ", longest " .. math.floor(e.camps.longestSeconds / 60) .. "m") or (HEX.grey .. "none|r"))
  set(8, "HURTS MOST", #e.victims > 0 and joined(e.victims, 3) or "-")
  set(9, "GOT BY", #e.avengers > 0 and (HEX.green .. joined(e.avengers, 3) .. "|r") or (HEX.grey .. "nobody yet|r"))
  set(10, "RUNS WITH", #e.with > 0 and table.concat(e.with, ", ", 1, math.min(#e.with, 3)) or (HEX.grey .. "alone|r"))
  set(11, "FIRST REPORTED", e.firstAt and KOS.Ago(e.firstAt) or "-")
  win.story:SetText(HEX.orange .. "Why they matter: |r" .. e.why .. ".")

  local mine = e.hunt and e.hunt.mine
  win.hunt.label:SetText(mine and "Give up hunt" or "Hunt")
  win.hunt:Show(); win.pledge:Show(); win.revenge:Show()
  place()
  win:Show()
  return true
end

--- Open a player's page from a Leaderboard row.
function P.ShowPlayer(row)
  local p = P.Player(row)
  if not p then return false end
  if not win then build() end
  win.enemy = nil
  win.name:SetText(p.name)
  if p.me then win.name:SetTextColor(C.cyan[1], C.cyan[2], C.cyan[3]) else win.name:SetTextColor(C.text[1], C.text[2], C.text[3]) end
  win.sub:SetText(HEX.grey .. "PLAYER   |r" .. (p.account and (#p.chars .. (#p.chars == 1 and " character" or " characters")) or "one character, no BattleTag on record"))
  local badges = {}
  local season = p.season
  local tier = KOS.Season.Rank(season and season.points or 0)
  badges[#badges + 1] = tier.hex .. string.upper(tier.name) .. "|r"
  if season then badges[#badges + 1] = HEX.green .. "#" .. season.rank .. " this month|r" end
  if p.me then badges[#badges + 1] = HEX.cyan .. "YOU|r" end
  win.badges:SetText(table.concat(badges, HEX.grey .. "  .  |r"))

  local function kd(k, d) return k .. (k == 1 and " kill" or " kills") .. "  /  " .. d .. (d == 1 and " death" or " deaths") end
  set(1, "THIS MONTH", season and (HEX.green .. KOS.Num(season.points) .. " pts|r  " .. season.kills .. (season.kills == 1 and " kill" or " kills")
    .. HEX.grey .. "   " .. p.seasonInfo.label .. "|r") or (HEX.grey .. "nothing scored this month yet|r"))
  set(2, "ALL TIME", HEX.green .. KOS.Num(p.points) .. " pts|r" .. HEX.grey .. "   " .. kd(p.kills, p.deaths) .. "|r")
  set(3, "KILL / DEATH", (p.kills == 0 and p.deaths == 0) and "-" or
    ((p.deaths == 0 and HEX.green .. "never died|r") or (HEX.title .. string.format("%.1f", p.kd) .. "|r"))
    .. HEX.grey .. "   " .. kd(p.kills, p.deaths) .. "|r")
  set(4, "THIS WEEK", kd(p.kills7, p.deaths7))
  set(5, "LAST 30 DAYS", kd(p.kills30, p.deaths30))
  set(6, "KILL STREAK", HEX.title .. p.streak .. "|r" .. HEX.grey .. " now   best |r" .. HEX.title .. p.bestStreak .. "|r")
  set(7, "HUNTS FINISHED", tostring(p.hunts))
  set(8, "BEST PAYBACK", p.best and (HEX.green .. "+" .. p.best.points .. "|r  " .. p.best.target .. HEX.grey .. "  " .. KOS.Ago(p.best.at) .. "|r") or (HEX.grey .. "none yet|r"))
  set(9, "FAVORITE TARGET", p.topTarget and (p.topTarget.name .. HEX.grey .. "  got them " .. p.topTarget.count .. "x|r") or (HEX.grey .. "none yet|r"))
  set(10, "KILLED MOST BY", p.nemesis and (p.nemesis.name .. HEX.grey .. "  " .. p.nemesis.count .. "x|r") or (HEX.grey .. "nobody|r"))
  set(11, "CHARACTERS", (#p.chars > 0 and table.concat(p.chars, ", ", 1, math.min(#p.chars, 3)) .. (#p.chars > 3 and (" +" .. (#p.chars - 3)) or "") or "-")
    .. (p.lastAt and (HEX.grey .. "   last " .. KOS.Ago(p.lastAt) .. "|r") or ""))
  win.story:SetText(p.account and "" or (HEX.grey .. "No BattleTag on record: this is one character. It joins its owner's page once their addon updates.|r"))
  win.hunt:Hide(); win.pledge:Hide(); win.revenge:Hide()
  place()
  win:Show()
  return true
end

--- /kos profile [Name]: an enemy if the name is on the list, else a player.
function P.Slash(msg)
  local arg = msg == "profile" and "" or msg:match("^profile%s+(.*)$")
  if not arg then return false end
  local name = arg:gsub('^"(.-)"$', "%1")
  if name == "" and UnitExists("target") and UnitIsPlayer("target") then name = KOS.FullName("target") end
  if not name or name == "" then
    KOS.Say("whose profile? /kos profile Name, or target someone.")
    return true
  end
  if P.ShowEnemy(name) then return true end
  local lb = KOS:Leaderboard("players", "all")
  local k = key(name)
  for _, r in ipairs(lb.rows) do
    local hit = key(r.name) == k
    for _, ch in ipairs(r.chars or {}) do if key(ch) == k then hit = true end end
    if hit then P.ShowPlayer(r); return true end
  end
  KOS.Say(name .. " is not on the list and has no paybacks yet.")
  return true
end
