local ADDON_NAME, KOS = ...

-- Peer sync. Everyone's addon joins one password-protected channel and
-- reconciles on login: you announce your whole list, everyone merges what
-- they are missing. That way an incident logged while nobody else was
-- online still propagates at the next overlap with ANYONE, not just Heat.

local PREFIX       = "GOOPKOS"
local CHANNEL      = "goopkos"
local PASSWORD     = "gank-club-5922"   -- same for everyone; ships in the download zip
local JOIN_DELAY   = 5            -- seconds after login; lets General/Trade take their numbers first
local SEND_EVERY   = 0.25         -- throttle, or the server disconnects you
local FIELDS = { "clientId", "name", "class", "level", "kind", "note", "zone", "occurredAt", "reportedBy", "deathId", "flags", "hp", "dead", "account" }

local queue, sending = {}, false

local function esc(s)
  if s == nil then return "" end
  s = tostring(s)
  s = s:gsub("\\", "\\\\")
  s = s:gsub("\t", "\\t")
  s = s:gsub("\n", "\\n")
  return s
end

local function unesc(s)
  if s == "" then return nil end
  s = s:gsub("\\\\", "\1")
  s = s:gsub("\\t", "\t")
  s = s:gsub("\\n", "\n")
  s = s:gsub("\1", "\\")
  return s
end

local function serialize(entry, drop)
  local parts = {}
  for i, key in ipairs(FIELDS) do
    parts[i] = (drop and drop[key]) and "" or esc(entry[key])
  end
  -- Empty fields at the end say nothing, so they are not sent (readers treat a
  -- missing field as empty). Saves bytes for the optional extras.
  return (table.concat(parts, "\t"):gsub("\t+$", ""))
end

-- Addon messages are capped. The extras are optional, so when an entry is too
-- long they are dropped in this order (least useful first) before the whole
-- entry would be lost. The tags are last: they carry the offense information.
local DROP_ORDER = {
  { deathId = true },
  { deathId = true, hp = true, dead = true },
  { deathId = true, hp = true, dead = true, flags = true },
  { deathId = true, hp = true, dead = true, flags = true, account = true },
}

--- The wire message for one entry.
local function wire(kind, entry)
  local head = "v1\t" .. kind .. "\t"
  local msg = head .. serialize(entry)
  for _, drop in ipairs(DROP_ORDER) do
    if #msg <= 240 then break end
    msg = head .. serialize(entry, drop)
  end
  return msg
end

KOS.WireMessage = wire

local function deserialize(body)
  local values, i = {}, 1
  for chunk in (body .. "\t"):gmatch("(.-)\t") do
    values[FIELDS[i]] = chunk
    i = i + 1
    if i > #FIELDS then break end
  end

  local entry = {
    clientId   = unesc(values.clientId or ""),
    name       = unesc(values.name or ""),
    class      = unesc(values.class or ""),
    kind       = unesc(values.kind or ""),
    note       = unesc(values.note or ""),
    zone       = unesc(values.zone or ""),
    reportedBy = unesc(values.reportedBy or ""),
    deathId    = unesc(values.deathId or ""),
    flags      = tonumber(values.flags or ""),
    hp         = tonumber(values.hp or ""),
    dead       = tonumber(values.dead or ""),
    account    = unesc(values.account or ""),
    level      = tonumber(values.level or ""),
    occurredAt = tonumber(values.occurredAt or ""),
  }

  if not entry.clientId or not entry.name or not entry.kind or not entry.occurredAt then
    return nil
  end
  return entry
end

KOS.Deserialize = deserialize

local VALID_KINDS = { killed_me = true, ganked = true, revenge = true }
local MAX_FUTURE = 86400   -- a friend's clock may be off, but not by more than a day

--- Make an entry from a friend safe to merge, or return nil to drop it. The channel
--- password ships in the public download, so anyone can send anything. This follows
--- validateIncident on the website (packages/core/src/types.ts): an entry that is
--- not a real kill or revenge, or has an impossible time, is dropped; an optional
--- number outside its range (flags, hp, dead, level) is cleared and the rest is kept.
--- Only for peers: our own entries are built here.
local function sanitize(entry)
  if not VALID_KINDS[entry.kind] then return nil end
  if #entry.name > 64 or #entry.clientId > 128 then return nil end
  if entry.occurredAt <= 0 or entry.occurredAt > time() + MAX_FUTURE then return nil end
  local function within(v, lo, hi) return v and v >= lo and v <= hi and v or nil end
  entry.level = within(entry.level, 1, 100)
  entry.flags = within(entry.flags, 0, 255)
  entry.hp    = within(entry.hp, 0, 100)
  entry.dead  = within(entry.dead, 0, 86400)
  return entry
end

local function channelIndex()
  local id = GetChannelName(CHANNEL)
  if id and id > 0 then return id end
  return nil
end

local function pump()
  if sending or #queue == 0 then return end
  local id = channelIndex()
  if not id then
    -- Not in the channel yet; try again shortly rather than dropping.
    C_Timer.After(2, pump)
    return
  end

  sending = true
  local msg = table.remove(queue, 1)
  C_ChatInfo.SendAddonMessage(PREFIX, msg, "CHANNEL", tostring(id))
  C_Timer.After(SEND_EVERY, function()
    sending = false
    pump()
  end)
end

local function enqueue(msg)
  if #msg > 240 then return end  -- addon messages are capped; skip the outlier
  queue[#queue + 1] = msg
  pump()
end

--- Sync channel number, or nil if we never got in. For /kos status.
function KOS:SyncChannel()
  return channelIndex()
end

-- Update nudge. Everyone says their addon version on login; anyone who
-- hears a newer one gets told once where to download it, and anyone who
-- hears an older one says theirs back so the late joiner learns too.
-- Older addons ignore VER messages (they only accept NEW and FULL).
local SITE = "goop-kos.vercel.app"
local nudged, lastReply = false, 0

local function newer(a, b)   -- is version a newer than version b?
  local pa, pb = {}, {}
  for n in tostring(a):gmatch("%d+") do pa[#pa + 1] = tonumber(n) end
  for n in tostring(b):gmatch("%d+") do pb[#pb + 1] = tonumber(n) end
  for i = 1, math.max(#pa, #pb) do
    local x, y = pa[i] or 0, pb[i] or 0
    if x ~= y then return x > y end
  end
  return false
end

function KOS:AnnounceVersion()
  enqueue("v1\tVER\t" .. (KOS.VERSION or "0"))
end

function KOS:HeardVersion(theirs)
  if type(theirs) ~= "string" or #theirs > 20 then return end
  if newer(theirs, KOS.VERSION) then
    if not nudged then
      nudged = true
      KOS.Say("new version available! GoopKOS " .. theirs .. " is out (you have " .. (KOS.VERSION or "?")
        .. "). Get it at " .. SITE .. " and replace your GoopKOS folder. Your list stays.")
    end
  elseif newer(KOS.VERSION, theirs) and time() - lastReply > 60 then
    lastReply = time()
    KOS:AnnounceVersion()
  end
end

--- Say who we are: this character is this BattleTag. Everyone's board can then
--- group our older kills too, not only the ones logged on this version.
function KOS:AnnounceIdentity()
  local tag = KOS.MyAccount and KOS.MyAccount()
  if not tag then return end
  KOS:LearnAccount(KOS.FullName("player"), tag)
  enqueue("v1\tID\t" .. esc(KOS.FullName("player")) .. "\t" .. esc(tag))
end

--- The BattleTag is not always ready right at login, so keep asking for a little
--- while before giving up. Does nothing on a client that never has one.
local IDENTITY_TRIES, IDENTITY_EVERY = 6, 5

function KOS:AnnounceIdentityRetry(tries)
  tries = tries or 0
  if KOS.MyAccount and KOS.MyAccount() then
    KOS:AnnounceIdentity()
  elseif tries < IDENTITY_TRIES then
    C_Timer.After(IDENTITY_EVERY, function() KOS:AnnounceIdentityRetry(tries + 1) end)
  end
end

--- Queue any ready-made message (used by the ledger for pledges and payments).
function KOS:SendRaw(msg)
  if not (GoopKOSDB and GoopKOSDB.syncOff) then enqueue(msg) end
end

--- Send one new incident to everyone online.
function KOS:Broadcast(entry)
  enqueue(wire("NEW", entry))
end

--- Announce the whole list, so anyone missing entries catches up.
function KOS:AnnounceFull()
  -- Only the last 30 days: we keep 90 for the scoring, but sending all of it
  -- at every login would flood the channel, and older history reaches everyone
  -- through the website (WebData.lua).
  local cutoff, count = time() - 30 * 86400, 0
  for _, entry in ipairs(GoopKOSDB.incidents) do
    if (entry.occurredAt or 0) >= cutoff then
      enqueue(wire("FULL", entry))
      count = count + 1
    end
  end
  if count > 0 then
    KOS.Say("sharing " .. count .. (count == 1 and " KOS entry" or " KOS entries") .. " with other GoopKOS users")
  end
  if KOS.Ledger then KOS.Ledger.AnnounceAll() end
  -- Who is who, for everyone we know about (late joiners missed the logins).
  local sent = 0
  for _, v in pairs(GoopKOSDB.accounts or {}) do
    if sent >= 100 then break end
    if type(v) == "table" and v.name and v.account then
      enqueue("v1\tID\t" .. esc(v.name) .. "\t" .. esc(v.account))
      sent = sent + 1
    end
  end
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_ENTERING_WORLD")
f:RegisterEvent("CHAT_MSG_ADDON")

local joined = false

f:SetScript("OnEvent", function(_, event, ...)
  if event == "PLAYER_ENTERING_WORLD" then
    if joined then return end
    joined = true
    if GoopKOSDB and GoopKOSDB.syncOff then return end
    C_ChatInfo.RegisterAddonMessagePrefix(PREFIX)
    C_Timer.After(JOIN_DELAY, function()
      -- Don't touch the chat frames here (ChatFrame_RemoveChannel): Forever
      -- forbids it and shows the "blocked from an action" popup. Addon
      -- messages never print in chat, so the channel stays quiet anyway.
      JoinChannelByName(CHANNEL, PASSWORD)
      -- Queued now; pump() holds it until the join lands, then sends.
      KOS:AnnounceVersion()
      KOS:AnnounceIdentityRetry()
      KOS:AnnounceFull()
    end)

  elseif event == "CHAT_MSG_ADDON" then
    local prefix, text, _, sender = ...
    if prefix ~= PREFIX then return end
    if sender then
      local who = Ambiguate(sender, "none")
      if who == UnitName("player") or who == KOS.FullName("player") then return end
    end

    local version, kind, body = text:match("^(.-)\t(.-)\t(.*)$")
    if version ~= "v1" then return end
    if kind == "VER" then
      KOS:HeardVersion(body)
      return
    end
    if kind == "ID" then
      local name, tag = body:match("^(.-)\t(.*)$")
      if name and KOS:LearnAccount(unesc(name), unesc(tag)) then
        if KOS.RefreshWindow then KOS:RefreshWindow() end
      end
      return
    end
    if kind == "HUNT" then
      if KOS.Hunt then KOS.Hunt.ReceiveHunt(body, sender and Ambiguate(sender, "none")) end
      return
    end
    if kind == "SEEN" then
      if KOS.Hunt then KOS.Hunt.Receive(body, sender and Ambiguate(sender, "none")) end
      return
    end
    if kind == "PLEDGE" or kind == "PLEDGE_X" or kind == "PAY" then
      if KOS.Ledger then KOS.Ledger.Receive(kind, body) end
      return
    end
    if kind ~= "NEW" and kind ~= "FULL" then return end

    local entry = deserialize(body)
    entry = entry and sanitize(entry)
    if not entry then return end

    local isNew, upgraded = KOS:Merge(entry)
    if upgraded then
      -- A copy we held learned something (a camp tag, time dead): redraw, no chat line.
      if KOS.RefreshNameplates then KOS:RefreshNameplates() end
      if KOS.RefreshWindow then KOS:RefreshWindow() end
    end
    if isNew and entry.kind == "revenge" and kind == "NEW" and KOS.Ledger then
      KOS.Ledger.AfterRevenge(entry)   -- tells you if a pledge of yours was just claimed
    end
    if isNew and entry.kind == "revenge" and kind == "NEW" and KOS.Hunt then
      KOS.Hunt.AfterRevenge(entry)     -- a friend got someone: hunts on them are over
    end
    if isNew then
      if KOS.RefreshNameplates then KOS:RefreshNameplates() end
      if KOS.RefreshWindow then KOS:RefreshWindow() end
      if GoopKOSDB.friendChatOff then
        -- quiet: the list still updates, just no chat line
      elseif kind == "NEW" and entry.kind == "revenge" then
        KOS.Say((entry.reportedBy or "Someone") .. " got revenge on " .. entry.name .. ".")
      elseif kind == "NEW" then
        KOS.Say(entry.name .. " was added to the KOS list by " .. (entry.reportedBy or "another GoopKOS user"))
      end
    end
  end
end)
