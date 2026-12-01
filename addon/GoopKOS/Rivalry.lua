local ADDON_NAME, KOS = ...

-- The game inside the game. Same rules as packages/core/src/rivalry.ts, so the
-- site and the addon show the same numbers.
--
-- Every enemy on the list is a rivalry with a score, ours/theirs:
--   ours   = times one of us got them back  (kind "revenge")
--   theirs = times they got us              (anything that is not "revenge")
-- A new enemy who just killed someone is 0/1. Get them back and it is 1/1.
--
-- A kill on someone who owes us is worth more than farming someone we already
-- beat. Bounty = 1 + theirs - ours, never below 1: 0/5 pays 6, 1/1 pays 1,
-- 10/2 pays 1.
--
-- Nothing extra is stored or synced. Points are replayed from the incidents in
-- time order, and incidents already sync between everyone's clients.

local GREEN  = "|cff7dff3a"
local ORANGE = "|cffff7a18"
local GREY   = "|cff9d9d9d"

function KOS.Bounty(ours, theirs)
  return math.max(1, 1 + (theirs or 0) - (ours or 0))
end

--- lower name -> { name, ours, theirs }, for everyone we hold incidents on.
function KOS:Records()
  local out = {}
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.name then
      local key = e.name:lower()
      local r = out[key]
      if not r then
        r = { name = e.name, ours = 0, theirs = 0 }
        out[key] = r
      end
      if e.kind == "revenge" then r.ours = r.ours + 1 else r.theirs = r.theirs + 1 end
    end
  end
  return out
end

--- ours, theirs, bounty for one name. All zero (bounty 1) if we know nothing.
function KOS:Standing(name)
  local r = type(name) == "string" and self:Records()[name:lower()]
  if not r then return 0, 0, 1 end
  return r.ours, r.theirs, KOS.Bounty(r.ours, r.theirs)
end

--- "1/3" for display, us first.
function KOS.ScoreText(ours, theirs)
  return ours .. "/" .. theirs
end

--- Replay the incidents oldest-first and hand each revenge its bounty.
--- Returns { avengers = {{name, kills, points}...} most points first,
---           ours, theirs, feed = {{target, by, points}...} newest first }.
function KOS:Scoreboard()
  local list = {}
  for _, e in ipairs(GoopKOSDB.incidents) do
    if e.name then list[#list + 1] = e end
  end
  table.sort(list, function(a, b) return (a.occurredAt or 0) < (b.occurredAt or 0) end)

  local score, who, avengers, feed = {}, {}, {}, {}
  local ours, theirs = 0, 0
  for _, e in ipairs(list) do
    local key = e.name:lower()
    local s = score[key]
    if not s then s = { ours = 0, theirs = 0 }; score[key] = s end
    if e.kind ~= "revenge" then
      s.theirs, theirs = s.theirs + 1, theirs + 1
    else
      local points = KOS.Bounty(s.ours, s.theirs)
      s.ours, ours = s.ours + 1, ours + 1
      local by = e.reportedBy or "?"
      local a = who[by:lower()]
      if not a then
        a = { name = by, kills = 0, points = 0, last = 0 }
        who[by:lower()] = a
        avengers[#avengers + 1] = a
      end
      a.kills, a.points, a.last = a.kills + 1, a.points + points, e.occurredAt or 0
      table.insert(feed, 1, { target = e.name, by = by, points = points })
    end
  end

  table.sort(avengers, function(a, b)
    if a.points ~= b.points then return a.points > b.points end
    if a.kills ~= b.kills then return a.kills > b.kills end
    return a.last > b.last
  end)
  return { avengers = avengers, feed = feed, ours = ours, theirs = theirs }
end

--- /kos score: the leaderboard, the crew record and who is worth the most.
function KOS:PrintScore()
  local sb = KOS:Scoreboard()
  KOS.Say("payback board  " .. GREY .. "(crew " .. KOS.ScoreText(sb.ours, sb.theirs) .. ", us/them)|r")

  if #sb.avengers == 0 then
    print("  " .. GREY .. "Nobody has gotten anyone back yet. Kill someone on the list, then /kos revenge.|r")
  else
    for i = 1, math.min(#sb.avengers, 5) do
      local a = sb.avengers[i]
      print("  " .. i .. ". " .. a.name .. "  " .. GREEN .. a.points .. (a.points == 1 and " pt" or " pts") .. "|r  "
        .. GREY .. a.kills .. (a.kills == 1 and " kill" or " kills") .. "|r")
    end
  end

  -- Who is worth the most right now.
  local owed = {}
  for _, r in pairs(KOS:Records()) do
    if r.theirs > 0 then owed[#owed + 1] = { name = r.name, ours = r.ours, theirs = r.theirs } end
  end
  table.sort(owed, function(a, b)
    local ba, bb = KOS.Bounty(a.ours, a.theirs), KOS.Bounty(b.ours, b.theirs)
    if ba ~= bb then return ba > bb end
    return a.name < b.name
  end)
  if #owed > 0 then
    print("  " .. ORANGE .. "Worth the most:|r")
    for i = 1, math.min(#owed, 3) do
      local o = owed[i]
      print("    " .. o.name .. "  " .. KOS.ScoreText(o.ours, o.theirs)
        .. "  " .. ORANGE .. "+" .. KOS.Bounty(o.ours, o.theirs) .. "|r")
    end
  end
end

--- /kos help
function KOS:PrintHelp()
  KOS.Say("GoopKOS " .. (KOS.VERSION or "?") .. "  " .. GREY .. "/kos <command>|r")
  local rows = {
    { "/kos [note]", "log your target (they got us)" },
    { "/kos add Name [note]", "log someone by name" },
    { "/kos recent", "pick from enemies you just saw" },
    { "/kos revenge [Name]", "you got them back (target the body)" },
    { "/kos list", "everyone on the list, biggest bounty first" },
    { "/kos score", "payback leaderboard and who is worth the most" },
    { "/kos check [Name]", "is someone on the list? (uses your target)" },
    { "/kos recap", "who killed you, from the death recap" },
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
  print("  Getting them back pays " .. ORANGE .. "1 + their kills - ours|r points,"
    .. " so 0/5 pays 6 and 10/2 pays 1.")
  print("  " .. GREY .. "Dying opens the \"who gooped you\" box. Killing someone on the list opens a Revenge? box.|r")
end
