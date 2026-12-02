local ADDON_NAME, KOS = ...

-- The competition layer: monthly seasons and a rank ladder.
--
-- A season is one calendar month (UTC). Season points are the points you earned
-- from bounties and revenge during it; they start again at zero each month. The
-- rank you hold is set by your season points. It is derived from the incidents
-- we already keep (the scoring engine's payback feed), so nothing is stored
-- except which rank you were last told about, and nothing can drift between
-- players: the same history gives the same table.
--
-- Placeholder numbers: the thresholds below are a first guess, to be tuned after
-- a season of play. They live in one table.

local S = {}
KOS.Season = S

-- Colours climb the same way the ranks do: grey, steel, teal, cyan, bright, pink.
S.RANKS = {
  { name = "Recruit",       min = 0,   hex = "|cff9d9d9d", rgb = { 0.62, 0.62, 0.62 } },
  { name = "Scrapper",      min = 10,  hex = "|cff8fa3b8", rgb = { 0.56, 0.64, 0.72 } },
  { name = "Hunter",        min = 30,  hex = "|cff4fb7d6", rgb = { 0.31, 0.72, 0.84 } },
  { name = "Bounty Hunter", min = 75,  hex = "|cff2de2ff", rgb = { 0.18, 0.89, 1 } },
  { name = "Nemesis",       min = 150, hex = "|cffb8f6ff", rgb = { 0.72, 0.96, 1 } },
  { name = "Legend",        min = 300, hex = "|cffff2fb4", rgb = { 1, 0.18, 0.71 } },
}

local MONTHS = { "January", "February", "March", "April", "May", "June", "July",
                 "August", "September", "October", "November", "December" }

-- Days since 1970-01-01 for a calendar date, and back (proleptic Gregorian; the
-- standard integer algorithm, so no time zone or os.date is involved).
local function daysFromCivil(y, m, d)
  if m <= 2 then y = y - 1 end
  local era = math.floor(y / 400)
  local yoe = y - era * 400
  local mp = (m + 9) % 12
  local doy = math.floor((153 * mp + 2) / 5) + d - 1
  local doe = yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
end

local function civilFromDays(z)
  z = z + 719468
  local era = math.floor(z / 146097)
  local doe = z - era * 146097
  local yoe = math.floor((doe - math.floor(doe / 1460) + math.floor(doe / 36524) - math.floor(doe / 146096)) / 365)
  local y = yoe + era * 400
  local doy = doe - (365 * yoe + math.floor(yoe / 4) - math.floor(yoe / 100))
  local mp = math.floor((5 * doy + 2) / 153)
  local d = doy - math.floor((153 * mp + 2) / 5) + 1
  local m = mp < 10 and mp + 3 or mp - 9
  if m <= 2 then y = y + 1 end
  return y, m, d
end

--- The month that contains this time (UTC). Players call it "the month"; the code
--- still says season. The first one is December 2026. { id "2026-12", number, label "December 2026", month "December",
--- startsAt, endsAt (epoch seconds; endsAt is the first second of the next one) }.
function S.Current(now)
  local y, m = civilFromDays(math.floor(now / 86400))
  local ny, nm = y, m + 1
  if nm == 13 then ny, nm = y + 1, 1 end
  local number = math.max(1, (y - 2026) * 12 + m - 11)
  return {
    id = y .. "-" .. string.format("%02d", m), number = number, label = MONTHS[m] .. " " .. y,
    month = MONTHS[m], startsAt = daysFromCivil(y, m, 1) * 86400, endsAt = daysFromCivil(ny, nm, 1) * 86400,
  }
end

--- "9d 4h left", "5h 12m left", "38m left".
function S.TimeLeft(season, now)
  local left = math.max(0, season.endsAt - now)
  local d, h, m = math.floor(left / 86400), math.floor(left % 86400 / 3600), math.floor(left % 3600 / 60)
  if d > 0 then return d .. "d " .. h .. "h left" end
  if h > 0 then return h .. "h " .. m .. "m left" end
  return m .. "m left"
end

--- The rank for a number of season points: the tier, its index, the next tier
--- (nil at the top), progress 0..1 towards it, and the points still needed.
function S.Rank(points)
  points = math.max(0, tonumber(points) or 0)
  local idx = 1
  for i, r in ipairs(S.RANKS) do
    if points >= r.min then idx = i end
  end
  local tier, nextTier = S.RANKS[idx], S.RANKS[idx + 1]
  if not nextTier then return tier, idx, nil, 1, 0 end
  local span = nextTier.min - tier.min
  return tier, idx, nextTier, math.min(1, (points - tier.min) / span), nextTier.min - points
end

--- Tell the player when they climb a rank this season. The first look in a
--- season only records where they stand, so old points never fire a banner.
--- Returns true when a banner was raised.
function S.CheckRankUp()
  local lb = KOS:Leaderboard("players", "season")
  local points = lb.me and lb.me.points or 0
  local tier, idx = S.Rank(points)
  local cur = S.Current(time())
  local seen = GoopKOSDB.rankSeen
  if type(seen) ~= "table" or seen.season ~= cur.id then
    GoopKOSDB.rankSeen = { season = cur.id, rank = idx }
    return false
  end
  if idx > seen.rank then
    seen.rank = idx
    if KOS.Toast then
      KOS.Toast("RANK UP: " .. string.upper(tier.name), tier.hex .. tier.name .. "|r   " .. KOS.Num(points) .. " pts this month", "win")
    end
    KOS.Say("rank up! You are now a " .. tier.hex .. tier.name .. "|r (" .. KOS.Num(points) .. " pts this month).")
    return true
  end
  return false
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_ENTERING_WORLD")
f:SetScript("OnEvent", function()
  -- a few seconds in, so the saved history and our BattleTag are both there
  C_Timer.After(8, function() if GoopKOSDB then S.CheckRankUp() end end)
end)
