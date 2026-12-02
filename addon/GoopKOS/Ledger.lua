local ADDON_NAME, KOS = ...

-- Gold pledges on bounties. See docs/pledges.md.
--
-- A pledge is "I'll pay 10g to whoever kills X". Many people can pledge on the
-- same enemy; together they are the gold on that bounty. Whoever gets revenge
-- on X while a pledge is active is owed that pledge, unless the killer is the
-- one who pledged (then it is void). The killer is paid by mail; the pledger
-- taps "I sent it", the killer taps "Got it" (the one that counts).
--
-- Pledges are NOT incidents: incidents change scores, and a pledge must never
-- make an enemy look more dangerous. They live in GoopKOSDB.ledger, travel as
-- their own message types, and whether a pledge is active, expired, settled or
-- void is never stored: it is worked out from the pledges, the cancels and the
-- revenge incidents by L.Settle, so every client reaches the same answer.
--
-- Honest limits: addons cannot move gold or read mail sent to someone else, so
-- payment is an honor system with a public record. Identity is the character
-- name until players are keyed by account (roadmap slice 2); an alt of the
-- pledger can therefore collect the pledge.

local L = {}
KOS.Ledger = L

local Engine = KOS.Engine

local START_GRACE  = 30                  -- a kill this far BEFORE the pledge still counts (clock skew only)
local END_GRACE    = 120                 -- a kill this far after a timed pledge ended still counts
local MAX_COPPER   = 10000 * 10000       -- 10,000g, a sanity cap
local MIN_DURATION = 600                 -- shortest timed pledge: 10 minutes
local MAX_DURATION = 30 * 86400
local KEEP_DAYS    = 90                  -- same retention as incidents; also ends standing pledges
local OVERDUE_DAYS = 7

L.version = 0   -- bumped on every change, so cached answers are rebuilt

L.DURATIONS = {
  { label = "1h",           seconds = 3600 },
  { label = "6h",           seconds = 6 * 3600 },
  { label = "24h",          seconds = 24 * 3600 },
  { label = "Until killed", seconds = nil },
}
-- Preset amounts in copper: 5g, 10g, 25g, 50g, 100g.
L.PRESETS = { 5 * 10000, 10 * 10000, 25 * 10000, 50 * 10000, 100 * 10000 }

local function store()
  GoopKOSDB.ledger = GoopKOSDB.ledger or {}
  local s = GoopKOSDB.ledger
  s.pledges = s.pledges or {}   -- immutable once created
  s.cancels = s.cancels or {}   -- pledge id -> time withdrawn
  s.pays    = s.pays or {}      -- pledge id -> { sentAt, sentBy, paidAt, paidBy }
  return s
end

local function me() return KOS.FullName("player") end
local function key(name) return Engine.key(name or "") end
local function bump() L.version = L.version + 1; L.cache = nil end

local function find(id)
  for _, p in ipairs(store().pledges) do
    if p.id == id then return p end
  end
  return nil
end

-- ===================================================================
-- Amounts and times
-- ===================================================================

--- "10g", "5s", "1g50s", "2g 5s 3c" or a bare "25" (gold) -> whole copper,
--- or nil when it is not a sane amount.
function L.ParseAmount(text)
  if type(text) ~= "string" then return nil end
  local s = text:lower():gsub("%s+", "")
  -- "20 silver", "1 gold", "3 gold 50 silver": the words mean the letters
  s = s:gsub("gold", "g"):gsub("silver", "s"):gsub("copper", "c")
  if s == "" then return nil end
  if s:match("^%d+$") then s = s .. "g" end
  local total, seen, pos = 0, {}, 1
  while pos <= #s do
    local num, unit, nextPos = s:match("^(%d+)([gsc])()", pos)
    if not num or #num > 7 or seen[unit] then return nil end
    seen[unit] = true
    total = total + tonumber(num) * (unit == "g" and 10000 or (unit == "s" and 100 or 1))
    pos = nextPos
  end
  if total < 1 or total > MAX_COPPER then return nil end
  return total
end

--- 105000 -> "10g 50s". Zero parts are left out.
function L.Money(copper)
  copper = math.floor(tonumber(copper) or 0)
  local g, s, c = math.floor(copper / 10000), math.floor(copper % 10000 / 100), copper % 100
  local parts = {}
  if g > 0 then parts[#parts + 1] = g .. "g" end
  if s > 0 then parts[#parts + 1] = s .. "s" end
  if c > 0 then parts[#parts + 1] = c .. "c" end
  if #parts == 0 then return "0c" end
  return table.concat(parts, " ")
end

--- The same, with each coin in its own colour: gold, silver, copper. For the
--- window (chat and banners keep the plain text).
local COIN = { g = "|cffffd100", s = "|cffd4d6e0", c = "|cffe08a4f" }
function L.MoneyC(copper)
  copper = math.floor(tonumber(copper) or 0)
  local g, s, c = math.floor(copper / 10000), math.floor(copper % 10000 / 100), copper % 100
  local parts = {}
  if g > 0 then parts[#parts + 1] = COIN.g .. g .. "g|r" end
  if s > 0 then parts[#parts + 1] = COIN.s .. s .. "s|r" end
  if c > 0 then parts[#parts + 1] = COIN.c .. c .. "c|r" end
  if #parts == 0 then return COIN.c .. "0c|r" end
  return table.concat(parts, " ")
end

--- 2280 -> "38m", 7500 -> "2h 5m", under a minute -> "<1m".
function L.Left(seconds)
  if seconds < 60 then return "<1m" end
  local h, m = math.floor(seconds / 3600), math.floor(seconds % 3600 / 60)
  if h >= 24 then return math.floor(h / 24) .. "d " .. (h % 24) .. "h" end
  if h > 0 then return h .. "h " .. m .. "m" end
  return m .. "m"
end

-- ===================================================================
-- Settlement: pure. Same inputs always give the same answer.
-- ===================================================================

--- For every pledge: what became of it.
---   state "active"    still on offer
---         "expired"   ran out unclaimed
---         "withdrawn" the pledger took it back
---         "settled"   somebody got revenge in time: pledger owes killer
---         "void"      the pledger got the revenge themselves
---   killer, killId, at   who got revenge, which incident, when (settled/void)
--- Timing uses the time things HAPPENED, not when they reached us, so lag in
--- the sync cannot change who is owed. A kill is in time when it falls inside
--- [createdAt - 30s, expiresAt + 2min] and before any withdrawal.
--- A pledge is spent by the first kill that qualifies.
function L.Settle(pledges, cancels, incidents, now)
  local kills = {}
  for _, e in ipairs(incidents) do
    if e.kind == "revenge" and type(e.occurredAt) == "number" then kills[#kills + 1] = e end
  end
  table.sort(kills, function(a, b)
    if a.occurredAt ~= b.occurredAt then return a.occurredAt < b.occurredAt end
    return (a.clientId or "") < (b.clientId or "")
  end)

  local out = {}
  for _, p in ipairs(pledges) do
    local st = { state = "active" }
    local cancelAt = cancels[p.id]
    local target = key(p.target)
    for _, k in ipairs(kills) do
      if key(k.name) == target
        and k.occurredAt >= p.createdAt - START_GRACE
        and (not p.expiresAt or k.occurredAt <= p.expiresAt + END_GRACE)
        and (not cancelAt or k.occurredAt < cancelAt) then
        st.killId, st.killer, st.at = k.clientId, k.reportedBy, k.occurredAt
        st.state = (key(k.reportedBy) == key(p.by)) and "void" or "settled"
        break
      end
    end
    if st.state == "active" then
      if cancelAt then st.state = "withdrawn"
      elseif p.expiresAt and now > p.expiresAt then st.state = "expired" end
    end
    out[p.id] = st
  end
  return out
end

--- The settlement for what we hold, cached until something changes.
local function settled(now)
  now = now or time()
  local stamp = L.version .. ":" .. (KOS.dataVersion or 0) .. ":" .. #GoopKOSDB.incidents
  local c = L.cache
  if c and c.stamp == stamp and now >= c.now and now - c.now < 5 then return c.by end
  local s = store()
  local by = L.Settle(s.pledges, s.cancels, GoopKOSDB.incidents, now)
  L.cache = { stamp = stamp, now = now, by = by }
  return by
end

-- ===================================================================
-- Reading: pools on targets, and who owes whom
-- ===================================================================

--- Active pledges grouped by target: lower name -> { target, total (copper),
--- count, people (names), standing (any "until killed"), left (seconds for the
--- longest timed one), mine (copper pledged by me) }.
function L.Pools(now)
  now = now or time()
  local by, pools, who = settled(now), {}, me()
  for _, p in ipairs(store().pledges) do
    if by[p.id].state == "active" then
      local k = key(p.target)
      local pool = pools[k]
      if not pool then
        pool = { target = p.target, total = 0, count = 0, people = {}, standing = false, left = 0, mine = 0 }
        pools[k] = pool
      end
      pool.total = pool.total + p.amount
      pool.count = pool.count + 1
      pool.people[#pool.people + 1] = p.by
      if p.expiresAt then pool.left = math.max(pool.left, p.expiresAt - now) else pool.standing = true end
      if p.by == who then pool.mine = pool.mine + p.amount end
    end
  end
  return pools
end

--- The pool on one enemy, or nil.
function L.PoolFor(name, now)
  return L.Pools(now)[key(name)]
end

--- My own open pledge on this enemy, or nil.
function L.MineOn(name, now)
  local by, who = settled(now), me()
  for _, p in ipairs(store().pledges) do
    if p.by == who and key(p.target) == key(name) and by[p.id].state == "active" then return p end
  end
  return nil
end

--- Money owed after a kill. which = "me" (others owe me) or "owe" (I owe others).
--- Each: { id, target, amount, from, to, at, sent, paid, overdue }.
function L.Owed(which, now)
  now = now or time()
  local by, s, who, out = settled(now), store(), me(), {}
  for _, p in ipairs(s.pledges) do
    local st = by[p.id]
    if st.state == "settled" then
      local mineToCollect = which == "me" and key(st.killer) == key(who)
      local mineToPay = which == "owe" and p.by == who
      if mineToCollect or mineToPay then
        local pay = s.pays[p.id] or {}
        -- a claim only counts from the right person
        local sent = pay.sentAt and pay.sentBy == p.by and pay.sentAt or nil
        local paid = pay.paidAt and key(pay.paidBy) == key(st.killer) and pay.paidAt or nil
        out[#out + 1] = {
          id = p.id, target = p.target, amount = p.amount, from = p.by, to = st.killer, at = st.at,
          sent = sent, paid = paid, overdue = (not paid) and (now - st.at) > OVERDUE_DAYS * 86400,
        }
      end
    end
  end
  table.sort(out, function(a, b)
    if (a.paid ~= nil) ~= (b.paid ~= nil) then return a.paid == nil end   -- unpaid first
    if a.at ~= b.at then return a.at > b.at end
    return a.id < b.id
  end)
  return out
end

--- How many ledger lines need me to do something: collect, or send.
function L.Todo(now)
  local n = 0
  for _, o in ipairs(L.Owed("me", now)) do if not o.paid then n = n + 1 end end
  for _, o in ipairs(L.Owed("owe", now)) do if not o.sent and not o.paid then n = n + 1 end end
  return n
end

--- Totals for the header of the Ledger tab: copper still owed to me, copper I owe.
function L.Totals(now)
  local toMe, iOwe = 0, 0
  for _, o in ipairs(L.Owed("me", now)) do if not o.paid then toMe = toMe + o.amount end end
  for _, o in ipairs(L.Owed("owe", now)) do if not o.paid then iOwe = iOwe + o.amount end end
  return toMe, iOwe
end

-- ===================================================================
-- Wire: PLEDGE, PLEDGE_X, PAY. Older addons ignore kinds they do not know.
-- ===================================================================

local function clean(v) return (tostring(v == nil and "" or v):gsub("[\t\n\\]", " ")) end

local function wire(kind, ...)
  local parts = { "v1", kind }
  for i = 1, select("#", ...) do parts[#parts + 1] = clean((select(i, ...))) end
  return table.concat(parts, "\t")
end

local function send(msg)
  if KOS.SendRaw then KOS:SendRaw(msg) end
end

local function sendPledge(p) send(wire("PLEDGE", p.id, p.target, p.amount, p.by, p.createdAt, p.expiresAt)) end
local function sendCancel(id, by, at) send(wire("PLEDGE_X", id, by, at)) end
local function sendPay(id, which, by, at) send(wire("PAY", id, which, by, at)) end
L.Wire = wire

local function refresh()
  if KOS.RefreshWindow then KOS:RefreshWindow() end
  if KOS.RefreshNameplates then KOS:RefreshNameplates() end
end

-- ===================================================================
-- Doing things
-- ===================================================================

--- Put gold on an enemy. durationSec nil = until killed. Returns the pledge,
--- or nil and why not. A new pledge replaces your own open one on that enemy
--- (one active pledge per person per enemy).
function L.Post(target, copper, durationSec)
  if type(target) ~= "string" or target:match("^%s*$") or #target > 60 then return nil, "who is it for?" end
  target = target:match("^%s*(.-)%s*$")
  if type(copper) ~= "number" or copper < 1 or copper > MAX_COPPER or copper ~= math.floor(copper) then
    return nil, "that amount is not allowed (1c to " .. L.Money(MAX_COPPER) .. ")"
  end
  if durationSec ~= nil and (durationSec < MIN_DURATION or durationSec > MAX_DURATION) then
    return nil, "a timed pledge lasts 10 minutes to 30 days"
  end

  local s, now, who = store(), time(), me()
  local by = settled(now)

  -- Pledging again on someone you already have gold on ADDS to it: one pledge per
  -- person per enemy, whose amount grows. It lasts as long as the longer of the two
  -- (until killed beats any timer).
  local before, standing, expires = 0, false, nil
  local old = {}
  for _, p in ipairs(s.pledges) do
    if p.by == who and key(p.target) == key(target) and by[p.id].state == "active" then
      old[#old + 1] = p
      before = before + p.amount
      if p.expiresAt == nil then standing = true elseif not expires or p.expiresAt > expires then expires = p.expiresAt end
    end
  end
  if before + copper > MAX_COPPER then
    return nil, "that would put " .. L.Money(before + copper) .. " on them; the limit is " .. L.Money(MAX_COPPER)
  end
  for _, p in ipairs(old) do
    s.cancels[p.id] = now
    sendCancel(p.id, who, now)
  end

  local newExpiry = durationSec and (now + durationSec) or nil
  if before > 0 then
    if standing or newExpiry == nil then newExpiry = nil
    elseif expires and expires > newExpiry then newExpiry = expires end
  end

  GoopKOSDB.counter = (GoopKOSDB.counter or 0) + 1
  local p = {
    id = who .. "-p-" .. now .. "-" .. GoopKOSDB.counter,
    target = target, amount = before + copper, by = who, createdAt = now,
    expiresAt = newExpiry,
  }
  table.insert(s.pledges, p)
  bump()
  sendPledge(p)
  refresh()
  return p, before
end

--- Take back one of my open pledges. Returns true, or false and why not.
function L.Cancel(id)
  local p = find(id)
  if not p then return false, "no such pledge" end
  if p.by ~= me() then return false, "that is not your pledge" end
  local st = settled()[id]
  if st.state ~= "active" then return false, "it is already " .. st.state end
  local at = time()
  store().cancels[id] = at
  bump()
  sendCancel(id, p.by, at)
  refresh()
  return true
end

--- The pledger says the gold is in the mail.
function L.MarkSent(id)
  local p = find(id)
  if not p or p.by ~= me() then return false, "that is not your pledge" end
  if settled()[id].state ~= "settled" then return false, "nobody has claimed it yet" end
  local s = store()
  s.pays[id] = s.pays[id] or {}
  if s.pays[id].sentAt then return true end
  local at = time()
  s.pays[id].sentAt, s.pays[id].sentBy = at, p.by
  bump()
  sendPay(id, "sent", p.by, at)
  refresh()
  return true
end

--- The killer says the gold arrived. This is the one that counts.
function L.MarkPaid(id)
  local p = find(id)
  local st = p and settled()[id]
  if not st or st.state ~= "settled" then return false, "nothing owed on that one" end
  if key(st.killer) ~= key(me()) then return false, "only the one who got the kill can mark it paid" end
  local s = store()
  s.pays[id] = s.pays[id] or {}
  if s.pays[id].paidAt then return true end
  local at = time()
  s.pays[id].paidAt, s.pays[id].paidBy = at, me()
  bump()
  sendPay(id, "paid", me(), at)
  refresh()
  return true
end

-- ===================================================================
-- Hearing from other players
-- ===================================================================

local function fields(body)
  local out = {}
  for chunk in (body .. "\t"):gmatch("(.-)\t") do out[#out + 1] = chunk end
  return out
end

local function ownedBy(id, by)   -- ids start with the pledger's name
  return type(id) == "string" and type(by) == "string" and by ~= "" and id:sub(1, #by + 3) == by .. "-p-"
end

--- A PLEDGE / PLEDGE_X / PAY message arrived. Returns true when it changed what
--- we hold. Anything malformed is dropped.
function L.Receive(kind, body)
  if type(body) ~= "string" then return false end
  local f = fields(body)
  local s = store()

  if kind == "PLEDGE" then
    local id, target, amount, by = f[1], f[2], tonumber(f[3]), f[4]
    local createdAt, expiresAt = tonumber(f[5]), tonumber(f[6])
    if not id or #id < 1 or #id > 120 or not target or #target < 1 or #target > 60 then return false end
    if not amount or amount < 1 or amount > MAX_COPPER or amount ~= math.floor(amount) then return false end
    if not createdAt or not ownedBy(id, by) then return false end
    if f[6] ~= "" and (not expiresAt or expiresAt <= createdAt) then return false end
    if find(id) then return false end
    local p = { id = id, target = target, amount = amount, by = by, createdAt = createdAt, expiresAt = expiresAt }
    table.insert(s.pledges, p)
    bump()
    if time() - createdAt < 120 and not GoopKOSDB.friendChatOff then
      KOS.Say(by .. " pledged " .. L.Money(amount) .. " on " .. target
        .. (expiresAt and (" for " .. L.Left(expiresAt - createdAt)) or " until killed") .. ".")
      if KOS.Toast then
        KOS.Toast("GOLD ON " .. string.upper(target), by .. " pledged " .. L.Money(amount)
          .. (expiresAt and (" for " .. L.Left(expiresAt - createdAt)) or ", until killed"), "info")
      end
    end
    refresh()
    return true

  elseif kind == "PLEDGE_X" then
    local id, by, at = f[1], f[2], tonumber(f[3])
    if not at or not ownedBy(id, by) then return false end
    if s.cancels[id] and s.cancels[id] <= at then return false end
    s.cancels[id] = at
    bump()
    refresh()
    return true

  elseif kind == "PAY" then
    local id, which, by, at = f[1], f[2], f[3], tonumber(f[4])
    if not id or #id > 120 or not by or by == "" or not at then return false end
    if which ~= "sent" and which ~= "paid" then return false end
    local pay = s.pays[id] or {}
    local field = which .. "At"
    if pay[field] then return false end
    pay[field], pay[which .. "By"] = at, by
    s.pays[id] = pay
    bump()
    refresh()
    return true
  end
  return false
end

--- Say everything we hold from the last 30 days, so a late joiner catches up.
function L.AnnounceAll()
  local s, cutoff, n = store(), time() - 30 * 86400, 0
  for _, p in ipairs(s.pledges) do
    if p.createdAt >= cutoff then
      sendPledge(p)
      n = n + 1
      if s.cancels[p.id] then sendCancel(p.id, p.by, s.cancels[p.id]) end
      local pay = s.pays[p.id]
      if pay then
        if pay.sentAt then sendPay(p.id, "sent", pay.sentBy, pay.sentAt) end
        if pay.paidAt then sendPay(p.id, "paid", pay.paidBy, pay.paidAt) end
      end
    end
  end
  return n
end

--- A revenge incident was just recorded or heard. Tell the people it concerns.
function L.AfterRevenge(entry)
  if type(entry) ~= "table" or entry.kind ~= "revenge" then return end
  local s, who, by = store(), me(), settled()
  local collected, owedCopper, pledgers = 0, 0, 0
  local owing = {}
  for _, p in ipairs(s.pledges) do
    local st = by[p.id]
    if st.killId == entry.clientId then
      if st.state == "settled" and key(st.killer) == key(who) then
        owedCopper, pledgers = owedCopper + p.amount, pledgers + 1
      elseif st.state == "settled" and p.by == who then
        owing[#owing + 1] = p
      elseif st.state == "void" and p.by == who then
        KOS.Say("you got " .. entry.name .. " yourself, so your " .. L.Money(p.amount) .. " pledge on them is void.")
      end
    end
  end
  if pledgers > 0 then
    KOS.Say("|cff7dff3a" .. L.Money(owedCopper) .. "|r in gold pledges on " .. entry.name .. " is yours: "
      .. pledgers .. (pledgers == 1 and " person owes" or " people owe") .. " you. Open /kos ledger to track it.")
    if KOS.Toast then
      KOS.Toast("GOLD PLEDGED TO YOU", L.Money(owedCopper) .. " on " .. entry.name .. "    "
        .. pledgers .. (pledgers == 1 and " person owes" or " people owe") .. " you", "win")
    end
  end
  for _, p in ipairs(owing) do
    KOS.Say("you owe " .. (entry.reportedBy or "the killer") .. " " .. L.Money(p.amount) .. " for getting " .. entry.name
      .. ". Mail it, then press \"I sent it\" in /kos ledger.")
    if KOS.Toast then
      KOS.Toast("YOU OWE " .. string.upper(entry.reportedBy or "THE KILLER"), L.Money(p.amount) .. " for " .. entry.name
        .. "    mail it, then press I sent it", "info")
    end
  end
end

-- ===================================================================
-- Chat: /kos pledge <name> <amount> [1h|6h|24h|until killed]
-- ===================================================================

local DURATION_WORDS = { ["1h"] = 3600, ["6h"] = 6 * 3600, ["24h"] = 24 * 3600, ["standing"] = false, ["killed"] = false }

--- Handles "/kos pledge ..." and "/kos pledges". Returns true when it was ours.
function L.Slash(msg)
  if msg == "pledges" or msg == "ledger" then
    if KOS.ToggleWindow then KOS:ToggleWindow(msg == "ledger" and "ledger" or "bounties") end
    return true
  end
  local rest = msg:match("^pledge%s+(.+)$")
  if not rest then
    if msg == "pledge" then
      KOS.Say("usage: /kos pledge First Last 10g [1h|6h|24h|standing]   (or use the Bounties tab)")
      return true
    end
    return false
  end

  -- Peel the optional duration off the end, then the amount, leaving the name.
  local duration, label = nil, "until killed"
  local head, word = rest:match("^(.-)%s+(%S+)$")
  if head and DURATION_WORDS[word:lower()] ~= nil then
    duration = DURATION_WORDS[word:lower()] or nil
    label = duration and word:lower() or "until killed"
    rest = head
  end
  local name, amountText = rest:match("^(.-)%s+(%S+)$")
  local copper = amountText and L.ParseAmount(amountText)
  if not name or not copper then
    KOS.Say("usage: /kos pledge First Last 10g [1h|6h|24h|standing]. Amounts look like 10g, 5s, 1g50s.")
    return true
  end
  local p, before = L.Post(name, copper, duration)
  if not p then
    KOS.Say(before)
  else
    KOS.Say("pledged " .. L.Money(copper) .. " on " .. p.target .. " (" .. label .. ")"
      .. (before > 0 and (", added to your " .. L.Money(before) .. ": now " .. L.Money(p.amount)) or "")
      .. ". Everyone with GoopKOS can see it.")
  end
  return true
end

-- ===================================================================
-- Load and tidy
-- ===================================================================

local f = CreateFrame("Frame")
f:RegisterEvent("ADDON_LOADED")
f:SetScript("OnEvent", function(_, event, arg1)
  if event == "ADDON_LOADED" and arg1 == ADDON_NAME then
    local s = store()
    local cutoff, kept = time() - KEEP_DAYS * 86400, {}
    for _, p in ipairs(s.pledges) do
      if p.createdAt >= cutoff then kept[#kept + 1] = p end
    end
    local live = {}
    for _, p in ipairs(kept) do live[p.id] = true end
    for id in pairs(s.cancels) do if not live[id] then s.cancels[id] = nil end end
    for id in pairs(s.pays) do if not live[id] then s.pays[id] = nil end end
    s.pledges = kept
    bump()
  end
end)
