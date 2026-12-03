local ADDON_NAME, KOS = ...

-- The main window: Hit List, Bounties, Leaderboard and Settings in one place.
-- Opens from /kos open, the minimap button, or a key binding. It only reads
-- the data the rest of the addon already keeps (KOS:Roster, KOS:Leaderboard in
-- Rivalry.lua), so when the scoring rules change this window follows.
--
-- Our own frames only. Nothing here touches Blizzard's frames, except
-- parenting the minimap button to the Minimap, like every minimap button.

local UI = KOS.UI
local C, HEX = UI.C, UI.HEX

local W, H = 620, 480
local BODY_X, BODY_Y = 12, -78
local BODY_W, BODY_H = W - 24, H - 78 - 12

local win, current, chrome, hotCount, todoCount, huntOn
local tabs, order = {}, { "list", "bounties", "hunt", "ledger", "board", "settings" }
local TITLES = { list = "Hit List", bounties = "Bounties", hunt = "Hunt", ledger = "Ledger", board = "Leaderboard", settings = "Settings" }

local function fs(parent, font, justify)
  local t = parent:CreateFontString(nil, "OVERLAY", font or "GameFontHighlight")
  t:SetJustifyH(justify or "LEFT")
  t:SetWordWrap(false)
  return t
end

local function dim(t) t:SetTextColor(C.dim[1], C.dim[2], C.dim[3]) end

local function say(text) KOS.Say(text) end

--- "0/3" with the us/them colouring used everywhere.
local function score(ours, theirs) return HEX.title .. KOS.ScoreText(ours, theirs) .. "|r" end

-- The bounty accent is the site's pink; every payout number (points or gold) is green.
local PINK_RGB = { C.pink[1], C.pink[2], C.pink[3] }

--- Fill a texture with a wash of the accent (a = how strong, 0 to 1).
local function tintTex(tex, a)
  -- Blend from the window's own field colour towards the accent, so it reads as
  -- a glow on the navy panel (purple), not as a muddy dark maroon.
  local f = C.field
  tex:SetColorTexture(f[1] + (PINK_RGB[1] - f[1]) * a, f[2] + (PINK_RGB[2] - f[2]) * a, f[3] + (PINK_RGB[3] - f[3]) * a, 1)
end

--- "+4" in green, pink when it is a fat one.
local function bountyText(n)
  return (n >= 10 and HEX.pink or HEX.green) .. "+" .. n .. "|r"
end

local Engine = KOS.Engine

-- Gold pledged right now, by lower name. Rebuilt every time the window redraws.
local pools = {}
local function poolOf(name) return pools[Engine.key(name)] end

--- "17g 5s from 3, 38m left" for a row.
local function pledgeLine(pool)
  return KOS.Ledger.Money(pool.total) .. " from " .. pool.count .. ", "
    .. (pool.standing and "until killed" or (KOS.Ledger.Left(pool.left) .. " left"))
end

--- How many enemies carry a bounty, and what they add up to.
local function boardStats()
  local n, pool = 0, 0
  for _, p in ipairs(KOS:Roster()) do
    if p.onBoard then n, pool = n + 1, pool + (p.bounty or 0) end
  end
  return n, pool
end

-- One meaning per colour: pink = bounties and things to press, green = money and
-- points, white = neutral numbers (us/them), and the two tier ladders below.
-- Threat is a heat ramp (grey, amber, orange, red); Hated is a cool ramp (steel,
-- teal, cyan, bright cyan). Mildest to worst.
local THREAT_HEX = { Pest = "|cff9d9d9d", Menace = "|cffe6c84a", Terror = "|cffff7a18", Scourge = "|cffff3b5c" }
local HATED_HEX = { Disliked = "|cff8fa3b8", Despised = "|cff4fb7d6", Loathed = "|cff2de2ff", Archenemy = "|cffb8f6ff" }

--- "14 Terror" in the tier's colour, or a dash when they have faded away.
local function tiered(value, tier, colours)
  if not tier then return HEX.grey .. "-|r" end
  return (colours[tier] or "") .. KOS.Num(value) .. " " .. tier .. "|r"
end

--- "camped us 3 times, longest 38m" or nil.
local function campText(camps)
  if not camps or camps.count == 0 then return nil end
  local mins = math.floor(camps.longestSeconds / 60)
  return "camped us " .. camps.count .. (camps.count == 1 and " time" or " times")
    .. (mins > 0 and (", longest " .. mins .. "m") or "")
end

local function withText(list, max)
  if not list or #list == 0 then return "" end
  return table.concat(list, ", ", 1, math.min(#list, max or 3))
end

-- ===================================================================
-- Settings: stored as GoopKOSDB.<key>Off flags, so the default is "on"
-- and an old saved file with none of them behaves as before.
-- ===================================================================

local function updateMinimap() if KOS.UpdateMinimapButton then KOS:UpdateMinimapButton() end end

local OPTIONS = {
  -- The game's own switch first: without it, nothing nearby is seen unless targeted.
  { key = "enemyPlates", label = "Show the game's enemy nameplates (needed to spot enemies who are just close by)",
    get = function() return KOS.Alerts and KOS.Alerts.EnemyPlatesOn() == true end,
    set = function(on)
      if not (KOS.Alerts and KOS.Alerts.SetEnemyPlates(on)) then
        KOS.Say("could not change the nameplate setting (are you in combat?). Press V, or try again.")
      end
    end },
  { key = "farPlates", label = "See enemies from farther away (nameplates out to 60 yards, not about 40)",
    get = function() local d = KOS.Alerts and KOS.Alerts.PlateDistance(); return d ~= nil and d >= 60 end,
    set = function(on)
      if not (KOS.Alerts and KOS.Alerts.SetFarPlates(on)) then
        KOS.Say("could not change the nameplate distance (are you in combat?). Try again out of combat.")
      end
    end },
  { key = "platesOff", label = "Put a [KOS] tag on the nameplates of people on the list (nameplates must be on)",
    apply = function() if KOS.RefreshNameplates then KOS:RefreshNameplates() end end },
  { key = "deathWindowOff", label = "Open \"Who killed you?\" when I die" },
  { key = "alertsOff", label = "Pop-up banners: Most Wanted nearby, bounty claimed, gold" },
  { key = "huntOff", label = "Show the Hunt tracker while a hunt is on",
    apply = function() if KOS.Hunt then KOS.Hunt.Refresh() end end },
  { key = "alertsKosOff", label = "Banner when anyone on the KOS list is nearby (not only Most Wanted)" },
  { key = "alertSoundOff", label = "Sound with the banners" },
  { key = "revengeOff", label = "Ask \"Revenge?\" when someone on the list dies near me" },
  { key = "friendChatOff", label = "Chat lines when a friend logs someone" },
  { key = "syncOff", label = "Share my list with other GoopKOS users (needs /reload)" },
  { key = "minimapHidden", label = "Show the minimap button", apply = updateMinimap },
}

--- Is this setting on? Settings are saved as "<name>Off" flags, so the answer is
--- true unless the flag is set: KOS.Option("huntOff") means "the tracker is ON".
--- (The name reads backwards, but renaming it would touch every caller.)
function KOS.Option(key) return not (GoopKOSDB and GoopKOSDB[key]) end

local function setOption(o, on)
  GoopKOSDB[o.key] = (not on) or nil
  if o.apply then o.apply() end
end

-- ===================================================================
-- Hit List
-- ===================================================================

local LIST_COLS = { name = 14, badge = 140, lvl = 192, score = 222, threat = 298, hated = 380, bounty = 458, seen = 512 }

local function buildList(f)
  local t = { frame = f }

  -- One quiet row: a search box, the filters as plain text tabs, the count.
  t.filter = UI.Input(f, 168, "search enemies...")
  t.filter:SetPoint("TOPLEFT", 0, 0)

  t.summary = fs(f, "GameFontHighlightSmall", "RIGHT")
  t.summary:SetPoint("TOPRIGHT", -8, -6)
  t.summary:SetWidth(96)

  -- Filters: plain text tabs, the chosen one pink with a line under it. One tap
  -- narrows the list; remembered between sessions.
  local FILTERS = {
    { key = "all", label = "All", w = 26 },
    { key = "wanted", label = "Wanted", w = 50 },
    { key = "hunted", label = "Hunted", w = 48 },
    { key = "hated", label = "Hated", w = 40 },
    { key = "week", label = "This week", w = 64 },
  }
  t.chips = {}
  local cx = 190
  for _, fdef in ipairs(FILTERS) do
    local b = CreateFrame("Button", nil, f)
    b:SetSize(fdef.w, 24)
    b:SetPoint("TOPLEFT", cx, 0)
    cx = cx + fdef.w + 14
    b.label = fs(b, "GameFontNormalSmall", "CENTER")
    b.label:SetPoint("CENTER", 0, 1)
    b.label:SetText(fdef.label)
    b.under = b:CreateTexture(nil, "OVERLAY")
    b.under:SetColorTexture(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3], 1)
    b.under:SetPoint("BOTTOMLEFT", 0, 0)
    b.under:SetPoint("BOTTOMRIGHT", 0, 0)
    b.under:SetHeight(2)
    b.hl = b:CreateTexture(nil, "HIGHLIGHT")
    b.hl:SetAllPoints()
    b.hl:SetColorTexture(C.cyan[1], C.cyan[2], C.cyan[3], 0.1)
    b:SetScript("OnClick", function()
      GoopKOSDB.listFilter = fdef.key
      t:Refresh()
    end)
    t.chips[fdef.key] = b
  end

  --- Does this enemy pass the chosen chip?
  local function passes(p, mode, now)
    if mode == "wanted" then return p.onBoard end
    if mode == "hunted" then return KOS.Hunt and KOS.Hunt.HuntedBy(p.name) ~= nil end
    if mode == "hated" then return (p.hated or 0) >= 4 end
    if mode == "week" then return (p.last or 0) >= now - 7 * 86400 end
    return true
  end

  -- Sortable headers: click to sort, click again to flip, a third time to go back
  -- to the default order (Most Wanted first, then Threat).
  local SORTKEYS = {
    name   = function(p) return p.name:lower() end,
    threat = function(p) return p.threat or 0 end,
    hated  = function(p) return p.hated or 0 end,
    bounty = function(p) return p.bounty or 0 end,
    seen   = function(p) return p.last or 0 end,
  }
  local heads = {
    { "ENEMY", LIST_COLS.name, "name", true }, { "LV", LIST_COLS.lvl }, { "US/THEM", LIST_COLS.score },
    { "THREAT", LIST_COLS.threat, "threat" }, { "HATED", LIST_COLS.hated, "hated" },
    { "BOUNTY", LIST_COLS.bounty, "bounty" }, { "LAST SEEN", LIST_COLS.seen, "seen" },
  }
  t.heads = {}
  for _, h in ipairs(heads) do
    if h[3] then
      local b = CreateFrame("Button", nil, f)
      b:SetSize(66, 16)
      b:SetPoint("TOPLEFT", h[2] - 2, -30)
      b.label = fs(b, "GameFontNormalSmall")
      b.label:SetPoint("LEFT", 2, 0)
      b.hl = b:CreateTexture(nil, "HIGHLIGHT")
      b.hl:SetAllPoints()
      b.hl:SetColorTexture(C.cyan[1], C.cyan[2], C.cyan[3], 0.12)
      b:SetScript("OnClick", function()
        local s = GoopKOSDB.listSort
        if not s or s.key ~= h[3] then
          GoopKOSDB.listSort = { key = h[3], asc = h[4] and true or false }
        elseif s.asc == (h[4] and true or false) then
          GoopKOSDB.listSort = { key = h[3], asc = not s.asc }
        else
          GoopKOSDB.listSort = nil
        end
        t:Refresh()
      end)
      b.text, b.sortKey = h[1], h[3]
      t.heads[#t.heads + 1] = b
    else
      local x = fs(f, "GameFontNormalSmall")
      x:SetPoint("TOPLEFT", h[2], -32)
      x:SetText(h[1])
      dim(x)
    end
  end

  t.list = UI.List(f, {
    rowH = 22, rows = 9, width = BODY_W,
    make = function(row)
      row.stripe = row:CreateTexture(nil, "ARTWORK")
      row.stripe:SetPoint("TOPLEFT")
      row.stripe:SetPoint("BOTTOMLEFT")
      row.stripe:SetWidth(3)
      row.name = fs(row); row.name:SetPoint("LEFT", LIST_COLS.name, 0); row.name:SetWidth(120)
      row.badge = fs(row, "GameFontNormalSmall"); row.badge:SetPoint("LEFT", LIST_COLS.badge, 0); row.badge:SetWidth(46)
      row.lvl = fs(row, "GameFontHighlightSmall"); row.lvl:SetPoint("LEFT", LIST_COLS.lvl, 0); row.lvl:SetWidth(26)
      row.score = fs(row, "GameFontHighlightSmall"); row.score:SetPoint("LEFT", LIST_COLS.score, 0); row.score:SetWidth(60)
      row.threat = fs(row, "GameFontHighlightSmall"); row.threat:SetPoint("LEFT", LIST_COLS.threat, 0); row.threat:SetWidth(76)
      row.hated = fs(row, "GameFontHighlightSmall"); row.hated:SetPoint("LEFT", LIST_COLS.hated, 0); row.hated:SetWidth(72)
      row.bounty = fs(row, "GameFontNormal"); row.bounty:SetPoint("LEFT", LIST_COLS.bounty, 0); row.bounty:SetWidth(48)
      row.seen = fs(row, "GameFontHighlightSmall"); row.seen:SetPoint("LEFT", LIST_COLS.seen, 0); row.seen:SetWidth(72)
    end,
    fill = function(row, p)
      local r, g, b = UI.ClassRGB(p.class)
      row.stripe:SetColorTexture(r, g, b, 1)
      row.name:SetTextColor(r, g, b)
      row.name:SetText(p.name)
      local prof = KOS.Profile and KOS.Profile.Enemy(p.name)
      local st = prof and prof.status[1]
      row.badge:SetText(st and (st.hex .. st.short .. "|r") or "")
      row.lvl:SetText(p.level and tostring(p.level) or "?")
      row.score:SetText(score(p.ours, p.theirs))
      row.threat:SetText(tiered(p.threat, p.threatTier, THREAT_HEX))
      row.hated:SetText(tiered(p.hated, p.hatedTier, HATED_HEX))
      local pool = poolOf(p.name)
      row.bounty:SetText(p.onBoard and bountyText(p.bounty)
        or (pool and KOS.Ledger.MoneyC(pool.total) or (HEX.grey .. "-|r")))
      -- Most Wanted rows (and anyone with gold on them) get a gold wash and stripe so they jump out of the list.
      if p.onBoard or pool then
        tintTex(row.bg, 0.24)
        row.stripe:SetColorTexture(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3], 1)
      else
        row.bg:SetColorTexture(C.field[1], C.field[2], C.field[3], 1)
      end
      row.seen:SetText(KOS.Ago(p.last))
      dim(row.lvl); dim(row.seen)
    end,
    onSelect = function() t:RefreshDetail() end,
    onActivate = function(p) if KOS.Profile then KOS.Profile.ShowEnemy(p.name) end end,
  })
  t.list.frame:SetPoint("TOPLEFT", 0, -50)

  -- The selected enemy, and what you can do about them.
  t.detail = fs(f, "GameFontHighlight")
  t.detail:SetPoint("TOPLEFT", 4, -254)
  t.detail:SetWidth(BODY_W - 206)
  t.detail:SetHeight(66)   -- five lines: name, last seen, camps and crew, gold, the note
  t.detail:SetWordWrap(true)
  t.detail:SetJustifyV("TOP")

  t.revenge = UI.Button(f, "Got revenge", C.cyan[1], C.cyan[2], C.cyan[3])
  t.revenge:SetSize(96, 26)
  t.revenge:SetPoint("TOPRIGHT", -2, -258)
  t.revenge:SetScript("OnClick", function()
    local p = t.list:Selected()
    if p then KOS:Record(p.name, "revenge", nil, nil, nil, p) end
  end)

  t.hunt = UI.Button(f, "Hunt", C.green[1], C.green[2], C.green[3])
  t.hunt:SetSize(96, 26)
  t.hunt:SetPoint("TOPRIGHT", -102, -258)
  t.hunt:SetScript("OnClick", function()
    local p = t.list:Selected()
    if not (p and KOS.Hunt) then return end
    local mine = KOS.Hunt.Mine()
    if mine and mine.target:lower() == p.name:lower() then
      KOS.Hunt.Stop()
    else
      local ok, why = KOS.Hunt.Commit(p.name)
      if not ok then say(p.name .. ": " .. why .. ".") end
    end
  end)

  t.pledge = UI.Button(f, "Pledge gold", PINK_RGB[1], PINK_RGB[2], PINK_RGB[3])
  t.pledge:SetSize(96, 26)
  t.pledge:SetPoint("TOPRIGHT", -2, -290)
  t.pledge:SetScript("OnClick", function()
    local p = t.list:Selected()
    if p and KOS.PledgeOn then KOS.PledgeOn(p) end
  end)

  t.profile = UI.Button(f, "Profile", C.text[1], C.text[2], C.text[3])
  t.profile:SetSize(96, 26)
  t.profile:SetPoint("TOPRIGHT", -102, -290)
  t.profile:SetScript("OnClick", function()
    local p = t.list:Selected()
    if p and KOS.Profile then KOS.Profile.ShowEnemy(p.name) end
  end)

  -- Add someone by name, same as /kos add.
  local addLabel = fs(f, "GameFontNormalSmall")
  addLabel:SetPoint("TOPLEFT", 2, -330)
  addLabel:SetText("ADD")
  dim(addLabel)
  t.addName = UI.Input(f, 190, "name (First Last)")
  t.addName:SetPoint("TOPLEFT", 36, -324)
  t.addNote = UI.Input(f, 270, "why? (optional)")
  t.addNote:SetPoint("LEFT", t.addName, "RIGHT", 8, 0)
  t.addBtn = UI.Button(f, "Add", C.pink[1], C.pink[2], C.pink[3])
  t.addBtn:SetSize(70, 24)
  t.addBtn:SetPoint("LEFT", t.addNote, "RIGHT", 8, 0)
  local function doAdd()
    local name = (t.addName:GetText() or ""):gsub("^%s+", ""):gsub("%s+$", "")
    if name == "" then say("type who to add first.") return end
    local note = (t.addNote:GetText() or ""):gsub("^%s+", ""):gsub("%s+$", "")
    KOS:Record(name, "ganked", note ~= "" and note or nil)
    t.addName:SetText(""); t.addNote:SetText("")
    t.addName:ClearFocus(); t.addNote:ClearFocus()
  end
  t.addBtn:SetScript("OnClick", doAdd)
  t.addName:SetScript("OnEnterPressed", doAdd)
  t.addNote:SetScript("OnEnterPressed", doAdd)
  t.addName:SetScript("OnTabPressed", function() t.addNote:SetFocus() end)

  t.filter:HookScript("OnTextChanged", function() t:Refresh() end)

  function t:RefreshDetail()
    local p = self.list:Selected()
    if not p then
      self.detail:SetText(HEX.grey .. "Click someone to see where they were last and who reported them. Double-click for their full profile.|r")
      self.revenge:SetEnabledLook(false)
      self.profile:SetEnabledLook(false)
      self.pledge:SetEnabledLook(false)
      self.hunt:SetEnabledLook(false)
      self.hunt.label:SetText("Hunt")
      return
    end
    local pool = poolOf(p.name)
    local lines = {
      p.name .. "   " .. score(p.ours, p.theirs) .. "   " .. (p.onBoard and (HEX.pink .. "Most Wanted #" .. p.boardRank .. "|r  " .. bountyText(p.bounty) .. HEX.green .. " pts bounty|r")
        or (HEX.grey .. "no bounty, pays " .. p.bounty .. "|r")),
      HEX.grey .. (p.zone and ("last in " .. p.zone .. ", ") or "last ") .. KOS.Ago(p.last)
        .. (p.by and (", reported by " .. p.by) or "") .. "|r",
    }
    local extra = {}
    local camp = campText(p.camps)
    if camp then extra[#extra + 1] = camp end
    if #p.with > 0 then extra[#extra + 1] = "runs with " .. withText(p.with, 4) end
    if #extra > 0 then lines[#lines + 1] = HEX.orange .. table.concat(extra, ", ") .. "|r" end
    if pool then lines[#lines + 1] = HEX.green .. "Gold pledged: " .. pledgeLine(pool) .. "|r" end
    if p.note and p.note ~= "" then lines[#lines + 1] = HEX.dim .. "\"" .. p.note .. "\"|r" end
    self.detail:SetText(table.concat(lines, "\n"))
    self.revenge:SetEnabledLook(true)
    self.pledge:SetEnabledLook(true)
    self.profile:SetEnabledLook(true)
    local mine = KOS.Hunt and KOS.Hunt.Mine()
    self.hunt:SetEnabledLook(true)
    self.hunt.label:SetText((mine and mine.target:lower() == p.name:lower()) and "Give up" or "Hunt")
  end

  function t:Refresh()
    local all = KOS:Roster()
    local q = (self.filter:GetText() or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
    local mode = GoopKOSDB.listFilter or "all"
    local now = time()
    local shown = {}
    for _, p in ipairs(all) do
      if (q == "" or p.name:lower():find(q, 1, true)) and passes(p, mode, now) then shown[#shown + 1] = p end
    end

    local s = GoopKOSDB.listSort
    local get = s and SORTKEYS[s.key]
    if get then
      -- table.sort needs a strict order, so ties fall back to the name.
      table.sort(shown, function(a, b)
        local x, y = get(a), get(b)
        if x ~= y then
          if s.asc then return x < y end
          return x > y
        end
        return a.name:lower() < b.name:lower()
      end)
    end
    self.list:SetItems(shown)

    for key, b in pairs(self.chips) do
      local on = (key == mode)
      b.label:SetTextColor(on and C.text[1] or C.dim[1], on and C.text[2] or C.dim[2], on and C.text[3] or C.dim[3])
      b.under:SetShown(on)
    end
    for _, b in ipairs(self.heads) do
      local on = s and s.key == b.sortKey
      b.label:SetText(b.text .. (on and (s.asc and " ^" or " v") or ""))
      b.label:SetTextColor(on and PINK_RGB[1] or C.dim[1], on and PINK_RGB[2] or C.dim[2], on and PINK_RGB[3] or C.dim[3])
    end
    self.summary:SetText(HEX.grey .. #shown .. (#shown == #all and " enemies" or (" of " .. #all)) .. "|r")
    self:RefreshDetail()
  end

  return t
end

-- ===================================================================
-- Bounties
-- ===================================================================

local function buildBounties(f)
  local t = { frame = f }

  -- Banner: what is on offer right now, big and gold.
  t.banner = f:CreateTexture(nil, "BACKGROUND")
  t.banner:SetPoint("TOPLEFT", 0, 0)
  t.banner:SetSize(BODY_W - 8, 32)
  tintTex(t.banner, 0.28)
  t.bannerLine = f:CreateTexture(nil, "ARTWORK")
  t.bannerLine:SetPoint("TOPLEFT", 0, 0)
  t.bannerLine:SetSize(BODY_W - 8, 2)
  t.bannerLine:SetColorTexture(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3], 1)
  t.head = fs(f, "GameFontNormalLarge")
  t.head:SetPoint("LEFT", t.banner, "LEFT", 12, -1)
  t.pool = fs(f, "GameFontNormalLarge", "RIGHT")
  t.pool:SetPoint("RIGHT", t.banner, "RIGHT", -14, -1)
  t.pool:SetWidth(440)

  t.rules = fs(f, "GameFontHighlightSmall")
  t.rules:SetPoint("BOTTOMLEFT", 4, 0)
  t.rules:SetWidth(BODY_W - 220)
  t.rules:SetHeight(26)
  t.rules:SetWordWrap(true)
  t.rules:SetJustifyV("TOP")
  dim(t.rules)

  t.list = UI.List(f, {
    rowH = 40, rows = 5, width = BODY_W,
    make = function(row)
      row.stripe = row:CreateTexture(nil, "ARTWORK")
      row.stripe:SetPoint("TOPLEFT")
      row.stripe:SetPoint("BOTTOMLEFT")
      row.stripe:SetWidth(3)
      -- The payout block on the right: gold slab, big number, small label.
      row.slab = row:CreateTexture(nil, "ARTWORK")
      row.slab:SetPoint("TOPRIGHT", -8, 0)
      row.slab:SetPoint("BOTTOMRIGHT", -8, 0)
      row.slab:SetWidth(92)
      tintTex(row.slab, 0.3)
      row.payLabel = fs(row, "GameFontNormalSmall", "CENTER")
      row.payLabel:SetPoint("BOTTOM", row.slab, "BOTTOM", 0, 3)
      row.payLabel:SetWidth(92)
      row.payLabel:SetText(HEX.pink .. "BOUNTY|r")
      row.rank = fs(row, "GameFontNormal"); row.rank:SetPoint("LEFT", 12, 0); row.rank:SetWidth(26)
      -- The "photo": the class icon, framed in gold.
      row.frameGold = row:CreateTexture(nil, "ARTWORK")
      row.frameGold:SetSize(34, 34)
      row.frameGold:SetPoint("LEFT", 40, 0)
      row.frameGold:SetColorTexture(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3], 1)
      row.icon = row:CreateTexture(nil, "OVERLAY")
      row.icon:SetSize(30, 30)
      row.icon:SetPoint("CENTER", row.frameGold, "CENTER", 0, 0)
      row.icon:SetTexture("Interface\\GLUES\\CHARACTERCREATE\\UI-CHARACTERCREATE-CLASSES")
      row.name = fs(row, "GameFontNormalLarge"); row.name:SetPoint("TOPLEFT", 82, -5); row.name:SetWidth(300)
      row.sub = fs(row, "GameFontHighlightSmall"); row.sub:SetPoint("BOTTOMLEFT", 82, 5); row.sub:SetWidth(400)
      row.pay = fs(row, "GameFontNormalLarge", "CENTER"); row.pay:SetPoint("TOP", row.slab, "TOP", 0, -4); row.pay:SetWidth(92)
    end,
    fill = function(row, p)
      local r, g, b = UI.ClassRGB(p.class)
      row.stripe:SetColorTexture(r, g, b, 1)
      row.rank:SetText(p.boardRank and ("#" .. p.boardRank) or "")
      row.rank:SetTextColor(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3])
      row.name:SetTextColor(r, g, b)
      row.name:SetText(p.name .. (p.level and ("  " .. HEX.dim .. p.level .. "|r") or ""))
      local pool = poolOf(p.name)
      local prof = p.onBoard and KOS.Profile and KOS.Profile.Enemy(p.name) or nil
      if prof then
        -- Why they are here, and which way they are moving.
        row.sub:SetText((pool and (KOS.Ledger.MoneyC(pool.total) .. HEX.grey .. " pledged|r   ") or "")
          .. (prof.moveHex and (prof.moveHex .. "   ") or "")
          .. HEX.orange .. prof.why .. "|r"
          .. HEX.grey .. "   " .. (p.zone or "unknown") .. (p.last and (", " .. KOS.Ago(p.last)) or "") .. "|r")
      else
        row.sub:SetText((pool and (HEX.green .. pledgeLine(pool) .. "|r   ") or "")
          .. tiered(p.threat, p.threatTier, THREAT_HEX) .. HEX.grey .. "   us/them |r" .. score(p.ours, p.theirs)
          .. HEX.grey .. "   " .. (p.zone or "unknown") .. (p.last and (", " .. KOS.Ago(p.last)) or "")
          .. (#p.with > 0 and ("   with " .. withText(p.with, 2)) or "") .. "|r")
      end
      -- The slab: points bounty big with the gold pledged under it; or, for
      -- someone nobody has scored yet, the gold on its own.
      if p.onBoard then
        -- The whole pot if you hunt them and win: bounty plus the hunt bonus.
        local pot = KOS.Profile.Pot(p.name)
        row.pay:SetText(bountyText(pot.points))
        row.payLabel:SetText(HEX.pink .. pot.bounty .. " + " .. pot.bonus .. " hunt|r")
      else
        row.pay:SetText(pool and KOS.Ledger.MoneyC(pool.total) or (HEX.grey .. "-|r"))
        row.payLabel:SetText(HEX.pink .. "PLEDGED|r")
      end
      local tc = CLASS_ICON_TCOORDS and p.class and CLASS_ICON_TCOORDS[p.class]
      row.icon:SetShown(tc ~= nil)
      row.frameGold:SetShown(tc ~= nil)
      if tc then row.icon:SetTexCoord(tc[1], tc[2], tc[3], tc[4]) end
      if p.boardRank == 1 then
        tintTex(row.bg, 0.16)
      else
        row.bg:SetColorTexture(C.field[1], C.field[2], C.field[3], 1)
      end
    end,
    onSelect = function() t:RefreshBar() end,
    onActivate = function(p) if KOS.Profile then KOS.Profile.ShowEnemy(p.name) end end,
  })
  t.list.frame:SetPoint("TOPLEFT", 0, -40)

  -- ---- Put gold on the selected enemy: presets, a custom box, a time, one button.
  local pick = GoopKOSDB.pledgePick or {}
  GoopKOSDB.pledgePick = pick
  if pick.amount == nil then pick.amount = KOS.Ledger.PRESETS[2] end
  if pick.duration == nil then pick.duration = 3600 end   -- 0 = until killed

  -- The chosen amount and time light up green: it is money.
  local function choice(btn, on)
    if on then
      btn.label:SetTextColor(C.green[1], C.green[2], C.green[3])
      btn:SetBackdropBorderColor(C.green[1], C.green[2], C.green[3], 1)
    else
      btn.label:SetTextColor(C.dim[1], C.dim[2], C.dim[3])
      btn:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1)
    end
  end

  -- The pledge controls are not a box: a thin divider under the list, then the
  -- same plain text and buttons as everywhere else. Who, how much, for how long.
  t.bar = f:CreateTexture(nil, "ARTWORK")
  t.bar:SetPoint("TOPLEFT", 0, -246)
  t.bar:SetSize(BODY_W - 8, 1)
  t.bar:SetColorTexture(C.line[1], C.line[2], C.line[3], 1)

  t.barTitle = fs(f, "GameFontNormal")
  t.barTitle:SetPoint("TOPLEFT", 4, -250)
  t.barTitle:SetWidth(330)
  t.addNotice = fs(f, "GameFontHighlightSmall")
  t.addNotice:SetPoint("TOPLEFT", 4, -266)
  t.addNotice:SetWidth(BODY_W - 20)
  t.barPool = fs(f, "GameFontHighlightSmall", "RIGHT")
  t.barPool:SetPoint("TOPRIGHT", -8, -253)
  t.barPool:SetWidth(230)

  t.presets = {}
  for i, copper in ipairs(KOS.Ledger.PRESETS) do
    local b = UI.Button(f, KOS.Ledger.Money(copper), C.dim[1], C.dim[2], C.dim[3])
    b:SetSize(50, 22)
    b:SetPoint("TOPLEFT", 4 + (i - 1) * 54, -286)
    b:SetScript("OnClick", function()
      pick.amount = copper
      t.custom:SetText("")
      t:RefreshBar()
    end)
    t.presets[i] = { button = b, copper = copper }
  end
  -- Any amount you like: "20s", "1g", "3g 50s", "20 silver". Beats the presets while it has text.
  t.custom = UI.Input(f, 100, "other amount")
  t.custom:SetPoint("TOPLEFT", 4 + 5 * 54 + 2, -285)
  t.custom:HookScript("OnTextChanged", function() t:RefreshBar() end)
  t.customNote = fs(f, "GameFontHighlightSmall")
  t.customNote:SetPoint("LEFT", t.custom, "RIGHT", 10, 0)
  t.customNote:SetWidth(190)

  t.durations = {}
  local dx = 4
  for i, d in ipairs(KOS.Ledger.DURATIONS) do
    local w = i == 4 and 96 or 50
    local b = UI.Button(f, d.label, C.dim[1], C.dim[2], C.dim[3])
    b:SetSize(w, 22)
    b:SetPoint("TOPLEFT", dx, -318)
    dx = dx + w + 4
    b:SetScript("OnClick", function()
      pick.duration = d.seconds or 0
      t:RefreshBar()
    end)
    t.durations[i] = { button = b, seconds = d.seconds or 0 }
  end

  t.post = UI.Button(f, "Pledge gold", PINK_RGB[1], PINK_RGB[2], PINK_RGB[3])
  t.post:SetSize(112, 26)
  t.post:SetPoint("TOPRIGHT", -8, -316)
  t.withdraw = UI.Button(f, "Withdraw mine", C.dim[1], C.dim[2], C.dim[3])
  t.withdraw:SetSize(106, 26)
  t.withdraw:SetPoint("RIGHT", t.post, "LEFT", -8, 0)

  --- The amount that will be pledged: the typed box if it has something, else the preset.
  local function amountNow()
    local typed = (t.custom:GetText() or ""):match("^%s*(.-)%s*$")
    if typed ~= "" then return KOS.Ledger.ParseAmount(typed), true end
    return pick.amount, false
  end

  local function doPost()
    local p = t.list:Selected()
    if not p then say("pick someone from the list first.") return end
    local copper = amountNow()
    if not copper then say("type an amount like 10g, 5s or 1g50s.") return end
    local seconds = pick.duration ~= 0 and pick.duration or nil
    local made, before = KOS.Ledger.Post(p.name, copper, seconds)
    local why = before
    if made then
      say("pledged " .. KOS.Ledger.Money(copper) .. " on " .. p.name .. " ("
        .. (seconds and (KOS.Ledger.Left(seconds)) or "until killed") .. ")"
        .. (before > 0 and (", added to your " .. KOS.Ledger.Money(before) .. ": now " .. KOS.Ledger.Money(made.amount)) or "")
        .. ". Everyone with GoopKOS can see it.")
      t.custom:SetText("")
      t.custom:ClearFocus()
    else
      say(why)
    end
  end
  t.post:SetScript("OnClick", doPost)
  t.custom:SetScript("OnEnterPressed", doPost)   -- type an amount, press Enter
  t.withdraw:SetScript("OnClick", function()
    local p = t.list:Selected()
    local mine = p and KOS.Ledger.MineOn(p.name)
    if not mine then return end
    local ok, why = KOS.Ledger.Cancel(mine.id)
    if ok then say("pledge on " .. p.name .. " withdrawn.") else say(why) end
  end)

  function t:RefreshBar()
    local p = self.list:Selected()
    local pool = p and poolOf(p.name)
    self.barTitle:SetText(p and (HEX.pink .. "Put gold on " .. p.name .. "|r") or (HEX.grey .. "Pick someone above to put gold on them|r"))
    if pool then
      self.barPool:SetText(KOS.Ledger.MoneyC(pool.total) .. HEX.grey .. " from " .. pool.count
        .. (pool.count == 1 and " person" or " people") .. ", "
        .. (pool.standing and "until killed" or (KOS.Ledger.Left(pool.left) .. " left")) .. "|r")
    else
      self.barPool:SetText(p and (HEX.grey .. "no gold pledged on them yet|r") or "")
    end
    local copper, typed = amountNow()
    for _, e in ipairs(self.presets) do choice(e.button, (not typed) and e.copper == pick.amount) end
    for _, e in ipairs(self.durations) do choice(e.button, e.seconds == pick.duration) end
    if typed then
      -- Each coin in its own colour, so 1g 1s 1c reads at a glance.
      self.customNote:SetText(copper and (HEX.grey .. "= |r" .. KOS.Ledger.MoneyC(copper))
        or (HEX.danger .. "NOT AN AMOUNT|r" .. HEX.grey .. "  try 10g, 5s or 1g 50s|r"))
    else
      self.customNote:SetText("")
    end
    -- A typo lights the box up red, like a warning, until it reads as money.
    local bad = typed and not copper
    local line = bad and C.danger or C.line
    self.custom:SetBackdropBorderColor(line[1], line[2], line[3], 1)
    self.custom.bad = bad and true or false
    -- Only when you already have gold on them: say that more is ADDED, and the sum.
    local mine = p and KOS.Ledger.MineOn(p.name)
    if mine then
      self.addNotice:SetText(HEX.grey .. "You already have |r" .. KOS.Ledger.MoneyC(mine.amount) .. HEX.grey .. " on them. "
        .. HEX.pink .. "ADDED|r" .. HEX.grey .. " to it: |r"
        .. (copper and (KOS.Ledger.MoneyC(mine.amount) .. HEX.grey .. " + |r" .. KOS.Ledger.MoneyC(copper)
          .. HEX.grey .. " = |r" .. KOS.Ledger.MoneyC(mine.amount + copper)) or HEX.grey .. "pick an amount|r"))
    else
      self.addNotice:SetText("")
    end
    local ready = p ~= nil and copper ~= nil
    self.post:SetEnabledLook(ready)
    self.withdraw:SetEnabledLook(p ~= nil and KOS.Ledger.MineOn(p.name) ~= nil)
    self:RefreshButton()
  end

  t.feedHead = fs(f, "GameFontNormalSmall")
  t.feedHead:SetPoint("TOPLEFT", 4, -352)
  t.feedHead:SetText("RECENTLY PAID")
  dim(t.feedHead)
  t.feed = {}
  t.feed[1] = fs(f, "GameFontHighlightSmall")
  t.feed[1]:SetPoint("TOPLEFT", 100, -352)
  t.feed[1]:SetWidth(BODY_W - 320)

  t.revenge = UI.Button(f, "Log revenge on selected", C.cyan[1], C.cyan[2], C.cyan[3])
  t.revenge:SetSize(190, 26)
  t.revenge:SetPoint("BOTTOMRIGHT", -2, 2)
  t.revenge:SetScript("OnClick", function()
    local p = t.list:Selected()
    if p then KOS:Record(p.name, "revenge", nil, nil, nil, p) end
  end)

  function t:RefreshButton() self.revenge:SetEnabledLook(self.list:Selected() ~= nil) end

  --- Jump here from the Hit List with someone chosen, so you can put gold on anyone.
  function t:Focus(p)
    self.extra = p
    self:Refresh()
    for i, item in ipairs(self.list.items) do
      if item.name == p.name then
        self.list.offset = math.max(0, i - 1)
        self.list:Select(item)
        return
      end
    end
  end

  function t:Refresh()
    self.rules:SetText(KOS.RulesShort())
    local items, board, seen = {}, 0, {}
    local extraKey = self.extra and Engine.key(self.extra.name)
    for _, p in ipairs(KOS:Roster()) do
      local k = Engine.key(p.name)
      if p.onBoard or poolOf(p.name) or k == extraKey then
        items[#items + 1] = p
        seen[k] = true
        if p.onBoard then board = board + 1 end
      end
    end
    -- Gold on someone nobody has scored (or you picked from elsewhere): show them too.
    local rest = {}
    for k, pool in pairs(pools) do
      if not seen[k] then rest[#rest + 1] = { key = k, pool = pool } end
    end
    if extraKey and not seen[extraKey] then rest[#rest + 1] = { key = extraKey, extra = self.extra } end
    table.sort(rest, function(a, b)
      local ta, tb = a.pool and a.pool.total or 0, b.pool and b.pool.total or 0
      if ta ~= tb then return ta > tb end
      return a.key < b.key
    end)
    for _, r in ipairs(rest) do
      local src = r.extra or { name = r.pool.target }
      items[#items + 1] = {
        name = src.name, class = src.class, level = src.level, ours = src.ours or 0, theirs = src.theirs or 0,
        threat = 0, hated = 0, bounty = KOS.RULES.claim.flatPoints, with = {}, onBoard = false,
      }
    end
    self.list:SetItems(items)

    self.head:SetText(HEX.pink .. "MOST WANTED|r")
    local _, points = boardStats()
    local gold = 0
    for _, pool in pairs(pools) do gold = gold + pool.total end
    local parts = {}
    if gold > 0 then parts[#parts + 1] = KOS.Ledger.MoneyC(gold) .. HEX.green .. " in gold|r" end
    if board > 0 then
      parts[#parts + 1] = HEX.pink .. board .. (board == 1 and " head" or " heads") .. "|r " .. HEX.green .. "+" .. points .. " pts up for grabs|r"
    end
    self.pool:SetText(#parts == 0 and (HEX.grey .. "no bounties yet|r") or table.concat(parts, HEX.grey .. "   |   |r"))
    if #items == 0 then
      self.rules:SetText("Nobody has a bounty yet. Press your KOS key on an enemy, or /kos add Name.")
    end

    local lb = KOS:Leaderboard()
    local e = lb.feed[1]
    self.feed[1]:SetText(e and (HEX.green .. "+" .. e.points .. "|r  " .. e.by .. " got " .. e.target)
      or (HEX.grey .. "Nothing yet. Be the first.|r"))
    self:RefreshBar()
  end

  return t
end

-- ===================================================================
-- Leaderboard
-- ===================================================================

local function buildBoard(f)
  local t = { frame = f }
  local W = BODY_W - 8   -- usable width of a full-width strip

  -- ---- Season banner: two clean lines. Line 1: which season, how long is left, and
  -- which points count. Line 2: your rank, a real progress bar, what is left to climb.
  t.banner = f:CreateTexture(nil, "BACKGROUND")
  t.banner:SetPoint("TOPLEFT", 0, 0)
  t.banner:SetSize(W, 60)
  tintTex(t.banner, 0.17)
  t.bannerLine = f:CreateTexture(nil, "ARTWORK")
  t.bannerLine:SetPoint("TOPLEFT", 0, 0)
  t.bannerLine:SetSize(W, 2)
  t.bannerLine:SetColorTexture(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3], 1)

  t.season = fs(f, "GameFontNormalLarge")
  t.season:SetPoint("TOPLEFT", 14, -10)
  t.season:SetWidth(360)

  t.scopes = {}
  for i, s in ipairs({ { "season", "This month", 86 }, { "all", "All time", 72 } }) do
    local b = UI.Button(f, s[2], C.dim[1], C.dim[2], C.dim[3])
    b:SetSize(s[3], 22)
    b:SetPoint("TOPRIGHT", i == 1 and -100 or -14, -8)
    b:SetScript("OnClick", function()
      GoopKOSDB.boardScope = s[1]
      t:Refresh()
    end)
    t.scopes[s[1]] = b
  end

  t.rank = fs(f, "GameFontNormalLarge")
  t.rank:SetPoint("TOPLEFT", 14, -36)
  t.rank:SetWidth(140)
  t.trackBg = f:CreateTexture(nil, "ARTWORK")
  t.trackBg:SetPoint("TOPLEFT", 160, -39)
  t.trackBg:SetSize(280, 14)
  t.trackBg:SetColorTexture(C.bg[1], C.bg[2], C.bg[3], 1)
  t.trackFill = f:CreateTexture(nil, "OVERLAY")
  t.trackFill:SetPoint("TOPLEFT", 160, -39)
  t.trackFill:SetSize(1, 14)
  t.trackFill:SetColorTexture(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3], 1)
  t.barText = fs(f, "GameFontHighlightSmall", "CENTER")
  t.barText:SetPoint("CENTER", t.trackBg, "CENTER", 0, 0)
  t.barText:SetWidth(280)
  t.next = fs(f, "GameFontHighlightSmall", "RIGHT")
  t.next:SetPoint("TOPRIGHT", -14, -41)
  t.next:SetWidth(140)

  -- ---- Crew score, view switch, your line.
  t.crew = fs(f, "GameFontNormal")
  t.crew:SetPoint("TOPLEFT", 4, -70)
  t.crew:SetWidth(190)

  t.views = {}
  for i, v in ipairs({ { "characters", "Characters", 82 }, { "players", "Players", 66 }, { "crew", "Crew", 52 } }) do
    local b = UI.Button(f, v[2], C.dim[1], C.dim[2], C.dim[3])
    b:SetSize(v[3], 22)
    b:SetPoint("TOPLEFT", ({ 196, 282, 352 })[i], -67)
    b:SetScript("OnClick", function()
      GoopKOSDB.boardView = v[1]
      t:Refresh()
    end)
    t.views[v[1]] = b
  end

  t.me = fs(f, "GameFontNormal", "RIGHT")
  t.me:SetPoint("TOPRIGHT", -4, -71)
  t.me:SetWidth(180)

  local heads = { { "#", 10 }, { "AVENGER", 44 }, { "RANK", 270 }, { "POINTS", 362 }, { "KILLS", 450 }, { "LAST", 500 } }
  t.headText = {}
  for i, h in ipairs(heads) do
    local x = fs(f, "GameFontNormalSmall")
    x:SetPoint("TOPLEFT", h[2], -96)
    x:SetText(h[1])
    dim(x)
    t.headText[i] = x
    if i == 2 then t.nameHead = x end
  end

  -- ---- The table. Empty places are drawn as open slots, so the board always looks
  -- like a ladder with room on it, not a hole.
  local ROWS, TOP, ROW_H = 6, -110, 24
  t.ghosts = {}
  for i = 1, ROWS do
    local bg = f:CreateTexture(nil, "BACKGROUND")
    bg:SetPoint("TOPLEFT", 0, TOP - (i - 1) * ROW_H)
    bg:SetSize(W - 8, ROW_H - 2)
    bg:SetColorTexture(C.field[1], C.field[2], C.field[3], 0.45)
    local label = fs(f, "GameFontDisable")
    label:SetPoint("TOPLEFT", 10, TOP - (i - 1) * ROW_H - 5)
    label:SetWidth(W - 30)
    t.ghosts[i] = { bg = bg, label = label }
  end

  t.list = UI.List(f, {
    rowH = ROW_H, rows = ROWS, width = BODY_W,
    make = function(row)
      row.rank = fs(row, "GameFontNormal"); row.rank:SetPoint("LEFT", 10, 0); row.rank:SetWidth(30)
      row.name = fs(row); row.name:SetPoint("LEFT", 44, 0); row.name:SetWidth(222)
      row.tier = fs(row, "GameFontNormalSmall"); row.tier:SetPoint("LEFT", 270, 0); row.tier:SetWidth(90)
      row.points = fs(row, "GameFontNormalLarge"); row.points:SetPoint("LEFT", 362, 0); row.points:SetWidth(84)
      row.kills = fs(row, "GameFontHighlightSmall"); row.kills:SetPoint("LEFT", 450, 0); row.kills:SetWidth(44)
      row.last = fs(row, "GameFontHighlightSmall"); row.last:SetPoint("LEFT", 500, 0); row.last:SetWidth(76)
    end,
    fill = function(row, a)
      local medal = a.rank == 1 and PINK_RGB or (a.rank == 2 and { 0.78, 0.8, 0.88 } or (a.rank == 3 and { 0.8, 0.5, 0.25 } or C.dim))
      row.rank:SetText(tostring(a.rank))
      row.rank:SetTextColor(medal[1], medal[2], medal[3])
      if a.rank == 1 then tintTex(row.bg, 0.22)
      else row.bg:SetColorTexture(C.field[1], C.field[2], C.field[3], 1) end
      -- A player row lists the characters behind the BattleTag.
      local chars = ""
      if a.account and #a.chars > 0 then
        chars = "  " .. HEX.grey .. table.concat(a.chars, ", ", 1, math.min(#a.chars, 2))
          .. (#a.chars > 2 and (" +" .. (#a.chars - 2)) or "") .. "|r"
      end
      row.name:SetText(a.name .. (a.me and ("  " .. HEX.cyan .. "(you)|r") or "") .. (KOS.boardViewNow == "players" and chars or ""))
      if a.me then row.name:SetTextColor(C.cyan[1], C.cyan[2], C.cyan[3]) else row.name:SetTextColor(C.text[1], C.text[2], C.text[3]) end
      if KOS.boardViewNow == "crew" then
        -- Everyone on record: kills, how they are doing (kills per death), deaths.
        row.tier:SetText(HEX.green .. a.kills .. "|r")
        row.points:SetText((a.deaths == 0 and a.kills > 0 or a.kd >= 1) and (HEX.green .. a.kdText .. "|r") or (HEX.orange .. a.kdText .. "|r"))
        row.kills:SetText(tostring(a.deaths))
      else
        row.tier:SetText(a.tier.hex .. a.tier.name .. "|r")
        row.points:SetText(HEX.green .. KOS.Num(a.points) .. "|r" .. HEX.grey .. " pts|r")
        row.kills:SetText(tostring(a.kills))
      end
      row.last:SetText(KOS.Ago(a.last))
      dim(row.kills); dim(row.last)
    end,
    onActivate = function(a) if KOS.Profile then KOS.Profile.ShowPlayer(a) end end,
  })
  t.list.frame:SetPoint("TOPLEFT", 0, TOP)

  -- Shown on the first open slot when nobody is on the board at all.
  t.empty = fs(f, "GameFontNormal")
  t.empty:SetPoint("TOPLEFT", 12, TOP - 5)
  t.empty:SetWidth(W - 30)
  t.empty:SetHeight(40)
  t.empty:SetWordWrap(true)
  t.empty:SetJustifyV("TOP")

  t.hint = fs(f, "GameFontDisable")
  t.hint:SetPoint("TOPLEFT", 6, TOP - ROWS * ROW_H - 2)
  t.hint:SetWidth(BODY_W - 20)

  local lowY = TOP - ROWS * ROW_H - 24
  local wantedHead = fs(f, "GameFontNormalSmall")
  wantedHead:SetPoint("TOPLEFT", 4, lowY)
  wantedHead:SetText("MOST HATED")
  dim(wantedHead)
  t.wanted = {}
  for i = 1, 3 do
    t.wanted[i] = fs(f, "GameFontHighlightSmall")
    t.wanted[i]:SetPoint("TOPLEFT", 4, lowY - i * 16)
    t.wanted[i]:SetWidth(BODY_W / 2 - 12)
  end

  local feedHead = fs(f, "GameFontNormalSmall")
  feedHead:SetPoint("TOPLEFT", BODY_W / 2 + 6, lowY)
  feedHead:SetText("LATEST PAYBACKS")
  dim(feedHead)
  t.feed = {}
  for i = 1, 3 do
    t.feed[i] = fs(f, "GameFontHighlightSmall")
    t.feed[i]:SetPoint("TOPLEFT", BODY_W / 2 + 6, lowY - i * 16)
    t.feed[i]:SetWidth(BODY_W / 2 - 12)
  end

  local function choose(btn, on)
    btn.label:SetTextColor(on and PINK_RGB[1] or C.dim[1], on and PINK_RGB[2] or C.dim[2], on and PINK_RGB[3] or C.dim[3])
    btn:SetBackdropBorderColor(on and PINK_RGB[1] or C.line[1], on and PINK_RGB[2] or C.line[2], on and PINK_RGB[3] or C.line[3], 1)
  end

  function t:Refresh()
    local view = GoopKOSDB.boardView
    if view ~= "players" and view ~= "crew" then view = "characters" end
    local scope = (GoopKOSDB.boardScope == "all") and "all" or "season"   -- the season is the default: that is the game
    KOS.boardViewNow = view
    local lb = KOS:Leaderboard(view == "crew" and "players" or view, scope)
    local rows = view == "crew" and KOS.Profile.People() or lb.rows
    local heads = view == "crew" and { "#", "PLAYER", "KILLS", "K/D", "DEATHS", "LAST" }
      or { "#", view == "players" and "PLAYER (BATTLETAG)" or "AVENGER", "RANK", "POINTS", "KILLS", "LAST" }
    for i, label in ipairs(heads) do self.headText[i]:SetText(label) end
    for key, b in pairs(self.views) do choose(b, key == view) end
    for key, b in pairs(self.scopes) do choose(b, key == scope) end

    local now = time()
    self.season:SetText(HEX.pink .. string.upper(lb.season.label) .. "|r" .. HEX.grey
      .. "   " .. (scope == "season" and KOS.Season.TimeLeft(lb.season, now) or "all kills held, 90 days") .. "|r")

    -- Your rank, and how far to the next.
    local mine = KOS:Leaderboard("players", "season").me
    local pts = mine and mine.points or 0
    local tier, _, nextTier, progress, toNext = KOS.Season.Rank(pts)
    self.rank:SetText(tier.hex .. tier.name .. "|r")
    self.trackFill:SetWidth(math.max(1, math.floor(280 * progress)))
    self.trackFill:SetColorTexture(tier.rgb[1], tier.rgb[2], tier.rgb[3], 1)
    self.barText:SetText(KOS.Num(pts) .. " pts" .. (nextTier and (" / " .. nextTier.min) or ""))
    self.next:SetText(nextTier and (HEX.grey .. KOS.Num(toNext) .. " to |r" .. nextTier.hex .. nextTier.name .. "|r") or (HEX.pink .. "top rank|r"))

    self.crew:SetText("Crew  " .. score(lb.ours, lb.theirs) .. HEX.grey .. "  us/them|r")
    if lb.me then
      self.me:SetText("You  " .. HEX.green .. KOS.Num(lb.me.points) .. " pts|r" .. HEX.grey .. "  " .. lb.me.kills
        .. (lb.me.kills == 1 and " kill" or " kills") .. "  #" .. lb.me.rank .. "|r")
    else
      self.me:SetText(HEX.grey .. (scope == "season" and "You: nothing this month yet|r" or "You: no revenge logged yet|r"))
    end
    self.list:SetItems(rows)

    -- Open slots under the real rows.
    for i, g in ipairs(self.ghosts) do
      local open = i > #rows and view ~= "crew"
      g.bg:SetShown(open)
      g.label:SetShown(open)
      g.label:SetText(open and (HEX.grey .. "#" .. i .. "   open spot|r") or "")
    end
    self.empty:SetShown(#rows == 0)
    if #rows == 0 then
      self.ghosts[1].label:SetText("")
      self.empty:SetText(view == "crew" and "Nobody on record yet. Log a kill or a revenge and you are on the crew list."
        or scope == "season"
        and "Nobody has scored this month yet. Get revenge on someone on the list and you are on the board."
        or "Nobody has gotten anyone back yet. Kill someone on the list, then log revenge.")
    end

    local untagged = false
    for _, r in ipairs(lb.rows) do if not r.account then untagged = true end end
    self.hint:SetText((view == "players" and untagged)
      and "Players with no BattleTag on record show by character until they update." or "")

    local roster = KOS:Roster()
    table.sort(roster, function(a, b)
      if a.hated ~= b.hated then return a.hated > b.hated end
      return a.name < b.name
    end)
    for i = 1, 3 do
      local p = roster[i]
      self.wanted[i]:SetText((p and p.hatedTier) and (tiered(p.hated, p.hatedTier, HATED_HEX) .. "  " .. p.name .. HEX.grey .. "  " .. score(p.ours, p.theirs) .. "|r") or "")
      local e = lb.feed[i]
      self.feed[i]:SetText(e and (HEX.green .. "+" .. e.points .. "|r  " .. e.by .. " got " .. e.target) or "")
    end
  end

  return t
end

-- ===================================================================
-- Settings
-- ===================================================================

local function buildSettings(f)
  local t = { frame = f, checks = {} }

  local head = fs(f, "GameFontNormalSmall")
  head:SetPoint("TOPLEFT", 4, -2)
  head:SetText("OPTIONS")
  dim(head)

  -- Everything on this tab has to fit above the buttons at the bottom: the rows
  -- share the space, so adding an option tightens them instead of pushing the
  -- status text out of the window.
  local OPTIONS_TOP, STATUS_H, BUTTONS_H = 20, 62, 34
  local rowH = math.min(26, math.floor((BODY_H - OPTIONS_TOP - STATUS_H - BUTTONS_H) / #OPTIONS))
  for i, o in ipairs(OPTIONS) do
    local cb = UI.Check(f, o.label,
      function() if o.get then return o.get() end return KOS.Option(o.key) end,
      function(on) if o.set then o.set(on) else setOption(o, on) end end)
    cb:SetWidth(BODY_W - 8)
    cb:SetHeight(math.min(22, rowH))
    cb:SetPoint("TOPLEFT", 4, -OPTIONS_TOP - (i - 1) * rowH)
    t.checks[i] = cb
  end

  local statusTop = OPTIONS_TOP + #OPTIONS * rowH + 6
  local infoHead = fs(f, "GameFontNormalSmall")
  infoHead:SetPoint("TOPLEFT", 4, -statusTop)
  infoHead:SetText("STATUS")
  dim(infoHead)
  t.info = fs(f, "GameFontHighlightSmall")
  t.info:SetPoint("TOPLEFT", 4, -statusTop - 14)
  t.info:SetWidth(BODY_W - 8)
  t.info:SetHeight(STATUS_H - 20)
  t.info:SetWordWrap(true)
  t.info:SetJustifyV("TOP")

  local try = UI.Button(f, "Try the death window", C.pink[1], C.pink[2], C.pink[3])
  try:SetSize(170, 26)
  try:SetPoint("BOTTOMLEFT", 2, 2)
  try:SetScript("OnClick", function()
    if KOS:ShowRecent("killed_me") == 0 then
      say("no enemies seen yet. Target or mouse over a few Horde players first.")
    end
  end)

  local help = UI.Button(f, "Commands in chat", C.cyan[1], C.cyan[2], C.cyan[3])
  help:SetSize(150, 26)
  help:SetPoint("LEFT", try, "RIGHT", 8, 0)
  help:SetScript("OnClick", function() KOS:PrintHelp() end)

  local testAlert = UI.Button(f, "Test banner", C.pink[1], C.pink[2], C.pink[3])
  testAlert:SetSize(110, 26)
  testAlert:SetPoint("LEFT", help, "RIGHT", 8, 0)
  testAlert:SetScript("OnClick", function()
    if KOS.Toast then
      KOS.Toast("MOST WANTED  #1", "Example Enemy    +12 pts    25g in gold", "alert")
      KOS.Toast("BOUNTY CLAIMED", "Example Enemy    +12 pts", "win")
    end
  end)

  local reload = UI.Button(f, "Reload UI", C.orange[1], C.orange[2], C.orange[3])
  reload:SetSize(110, 26)
  reload:SetPoint("BOTTOMRIGHT", -2, 2)
  reload:SetScript("OnClick", function() ReloadUI() end)

  function t:Refresh()
    for _, cb in ipairs(self.checks) do cb:Refresh() end
    local channel = KOS.SyncChannel and KOS:SyncChannel()
    local people = #KOS:Roster()
    self.info:SetText(table.concat({
      "GoopKOS " .. (KOS.VERSION or "?") .. "   " .. HEX.grey .. #GoopKOSDB.incidents .. " incidents logged, " .. people .. " on the list|r",
      "Sharing: " .. (GoopKOSDB.syncOff and (HEX.grey .. "off|r")
        or (channel and (HEX.green .. "connected (channel #" .. channel .. ")|r")
        or (HEX.orange .. "not connected yet. It joins a few seconds after login.|r"))),
      HEX.grey .. "Anything you log reaches the website and Discord through the helper or watcher program.|r",
    }, "\n"))
  end

  return t
end

-- ===================================================================
-- Hunt
-- ===================================================================

local function buildHunt(f)
  local t = { frame = f }
  local Hn = KOS.Hunt

  -- The card: what you are hunting right now.
  t.card = CreateFrame("Frame", nil, f, "BackdropTemplate")
  t.card:SetSize(BODY_W, 92)
  t.card:SetPoint("TOPLEFT", 0, 0)
  t.card:SetBackdrop({ bgFile = UI.FLAT, edgeFile = UI.FLAT, edgeSize = 1 })
  t.card:SetBackdropColor(C.field[1], C.field[2], C.field[3], 1)
  t.card:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1)
  t.stripe = t.card:CreateTexture(nil, "ARTWORK")
  t.stripe:SetPoint("TOPLEFT", 1, -1)
  t.stripe:SetPoint("BOTTOMLEFT", 1, 1)
  t.stripe:SetWidth(5)
  t.title = fs(t.card, "GameFontNormalLarge")
  t.title:SetPoint("TOPLEFT", 16, -10)
  t.title:SetWidth(BODY_W - 180)
  t.status = fs(t.card, "GameFontHighlightSmall")
  t.status:SetPoint("TOPLEFT", 16, -34)
  t.status:SetWidth(BODY_W - 180)
  t.status:SetHeight(24)
  t.status:SetWordWrap(true)
  t.status:SetJustifyV("TOP")
  t.crew = fs(t.card, "GameFontNormalSmall")
  t.crew:SetPoint("TOPLEFT", 16, -62)
  t.crew:SetWidth(BODY_W - 180)

  t.stop = UI.Button(t.card, "Give up", C.danger[1], C.danger[2], C.danger[3])
  t.stop:SetSize(120, 26)
  t.stop:SetPoint("RIGHT", -12, 0)
  t.stop:SetScript("OnClick", function() Hn.Stop() end)

  local head = fs(f, "GameFontNormalSmall")
  head:SetPoint("TOPLEFT", 4, -104)
  head:SetText("PICK YOUR TARGET  (Most Wanted first, double-click for a profile)")
  dim(head)

  t.list = UI.List(f, {
    rowH = 28, rows = 7, width = BODY_W,
    make = function(row)
      row.name = fs(row, "GameFontNormal"); row.name:SetPoint("LEFT", 10, 0); row.name:SetWidth(180)
      row.tier = fs(row, "GameFontNormalSmall"); row.tier:SetPoint("LEFT", 198, 0); row.tier:SetWidth(110)
      row.bounty = fs(row, "GameFontNormal"); row.bounty:SetPoint("LEFT", 316, 0); row.bounty:SetWidth(70)
      row.who = fs(row, "GameFontNormalSmall", "RIGHT"); row.who:SetPoint("RIGHT", -12, 0); row.who:SetWidth(190)
    end,
    fill = function(row, p)
      row.name:SetText((p.onBoard and (HEX.pink .. "#" .. p.boardRank .. "|r  ") or "") .. KOS.ClassColored(p.name, p.class))
      row.tier:SetText(HEX.grey .. (p.threatTier or "") .. "|r")
      row.bounty:SetText(bountyText(p.bounty) .. HEX.green .. "+" .. Hn.Bonus() .. "|r")
      local h = Hn.HuntedBy(p.name)
      row.who:SetText(h and (h.mine and (HEX.green .. "you are on it|r") or (HEX.cyan .. h.hunter .. " is on it|r")) or "")
    end,
    onSelect = function() t:RefreshButtons() end,
    onActivate = function(p) if KOS.Profile then KOS.Profile.ShowEnemy(p.name) end end,
  })
  t.list.frame:SetPoint("TOPLEFT", 0, -122)

  t.go = UI.Button(f, "Hunt selected", C.green[1], C.green[2], C.green[3])
  t.go:SetSize(170, 26)
  t.go:SetPoint("BOTTOMLEFT", 0, 2)
  t.go:SetScript("OnClick", function()
    local p = t.list:Selected()
    if not p then return end
    local ok, why = Hn.Commit(p.name)
    if not ok then say(p.name .. ": " .. why .. ".") end
  end)

  local hint = fs(f, "GameFontNormalSmall")
  hint:SetPoint("LEFT", t.go, "RIGHT", 12, 0)
  hint:SetWidth(BODY_W - 170 - 16)
  hint:SetHeight(24)
  hint:SetWordWrap(true)
  hint:SetText("A hunt lasts 2 hours and ends when anyone in the crew gets them. Also: /kos hunt")
  dim(hint)

  function t:RefreshButtons() self.go:SetEnabledLook(self.list:Selected() ~= nil) end

  --- The card only; runs every second while the tab is open so the clock moves.
  function t:RefreshCard()
    local rows = Hn.Rows()
    local mine = rows[1] and rows[1].mine and rows[1] or nil
    local now = time()
    if mine then
      local live = mine.live
      local c = live and C.green or C.pink
      self.stripe:SetColorTexture(c[1], c[2], c[3], 1)
      self.title:SetText(HEX.pink .. "HUNTING|r   " .. KOS.ClassColored(mine.target, mine.class)
        .. "   " .. HEX.green .. "+" .. (mine.bounty + Hn.Bonus()) .. " pts|r" .. HEX.grey .. "  (" .. mine.bounty .. " + " .. Hn.Bonus() .. " hunt)|r")
      if live then
        self.status:SetText(HEX.green .. "SPOTTED " .. Hn.Duration(now - live.t) .. " ago|r  in " .. (live.zone or "somewhere")
          .. (mine.where and ("   " .. HEX.cyan .. mine.where .. "|r") or ""))
      else
        self.status:SetText(HEX.grey .. "No sign of them yet. Hunting for " .. Hn.Duration(now - mine.since)
          .. ", " .. Hn.Duration(mine.exp - now) .. " left.|r")
      end
      self.stop:Show()
    else
      self.stripe:SetColorTexture(C.line[1], C.line[2], C.line[3], 1)
      self.title:SetText(HEX.dim .. "You are not hunting anyone.|r")
      self.status:SetText(HEX.grey .. "Pick someone below and press Hunt. Finish it for the bounty plus "
        .. HEX.green .. "+" .. Hn.Bonus() .. " hunt bonus|r" .. HEX.grey .. ". Just passing by pays the bounty only.|r")
      self.stop:Hide()
    end
    local others = {}
    for _, r in ipairs(Hn.Active()) do
      if not r.mine then others[#others + 1] = HEX.cyan .. r.hunter .. "|r > " .. r.target end
    end
    self.crew:SetText(#others > 0 and (HEX.grey .. "Crew hunts:  |r" .. table.concat(others, HEX.grey .. "   |r", 1, math.min(#others, 3))) or "")
  end

  local acc = 0
  f:SetScript("OnUpdate", function(_, dt)
    acc = acc + dt
    if acc < 1 then return end
    acc = 0
    t:RefreshCard()
  end)

  function t:Refresh()
    self.list:SetItems(KOS:Roster())
    self:RefreshCard()
    self:RefreshButtons()
  end

  return t
end

-- ===================================================================
-- Ledger: gold people owe you, and gold you owe. Honor system: gold moves by
-- mail (addons cannot send it), so you mark it sent, and the one who got the
-- kill marks it paid.
-- ===================================================================

local function buildLedger(f)
  local t = { frame = f }
  local L = KOS.Ledger
  local HALF = math.floor(BODY_W / 2) - 6

  t.owedHead = fs(f, "GameFontNormalLarge")
  t.owedHead:SetPoint("TOPLEFT", 4, -2)
  t.owedHead:SetWidth(HALF)
  t.oweHead = fs(f, "GameFontNormalLarge")
  t.oweHead:SetPoint("TOPLEFT", HALF + 14, -2)
  t.oweHead:SetWidth(HALF)

  local function side(x, title, whoField)
    local head = fs(f, "GameFontNormalSmall")
    head:SetPoint("TOPLEFT", x + 4, -34)
    head:SetText(title)
    dim(head)
    local list = UI.List(f, {
      rowH = 28, rows = 7, width = HALF,
      make = function(row)
        row.who = fs(row, "GameFontNormal"); row.who:SetPoint("TOPLEFT", 8, -3); row.who:SetWidth(150)
        row.what = fs(row, "GameFontHighlightSmall"); row.what:SetPoint("BOTTOMLEFT", 8, 3); row.what:SetWidth(170)
        row.money = fs(row, "GameFontNormal", "RIGHT"); row.money:SetPoint("TOPRIGHT", -8, -3); row.money:SetWidth(90)
        row.state = fs(row, "GameFontNormalSmall", "RIGHT"); row.state:SetPoint("BOTTOMRIGHT", -8, 3); row.state:SetWidth(90)
      end,
      fill = function(row, o)
        row.who:SetText(o[whoField])
        row.what:SetText(HEX.grey .. "for " .. o.target .. ", " .. KOS.Ago(o.at) .. "|r")
        row.money:SetText(L.MoneyC(o.amount))
        if o.paid then row.state:SetText(HEX.green .. "paid|r")
        elseif o.overdue then row.state:SetText(HEX.orange .. "overdue|r")
        elseif o.sent then row.state:SetText(HEX.cyan .. "sent|r")
        else row.state:SetText(HEX.grey .. "unpaid|r") end
        if o.paid then row.who:SetTextColor(C.dim[1], C.dim[2], C.dim[3])
        else row.who:SetTextColor(C.text[1], C.text[2], C.text[3]) end
      end,
      onSelect = function() t:RefreshButtons() end,
    })
    list.frame:SetPoint("TOPLEFT", x, -50)
    return list
  end

  t.owedList = side(0, "OWED TO YOU. They pledged, you got the kill.", "from")
  t.oweList = side(HALF + 10, "YOU OWE. Somebody else got the kill.", "to")

  t.paid = UI.Button(f, "Got it. Mark paid", PINK_RGB[1], PINK_RGB[2], PINK_RGB[3])
  t.paid:SetSize(170, 26)
  t.paid:SetPoint("TOPLEFT", 0, -254)
  t.paid:SetScript("OnClick", function()
    local o = t.owedList:Selected()
    if not o then return end
    local ok, why = L.MarkPaid(o.id)
    if ok then say(o.from .. " paid you " .. L.Money(o.amount) .. ". Thanks for keeping the ledger honest.") else say(why) end
  end)

  t.sent = UI.Button(f, "I sent it", PINK_RGB[1], PINK_RGB[2], PINK_RGB[3])
  t.sent:SetSize(170, 26)
  t.sent:SetPoint("TOPLEFT", HALF + 10, -254)
  t.sent:SetScript("OnClick", function()
    local o = t.oweList:Selected()
    if not o then return end
    local ok, why = L.MarkSent(o.id)
    if ok then say("marked " .. L.Money(o.amount) .. " to " .. o.to .. " as sent. They will mark it paid when it arrives.") else say(why) end
  end)

  t.note = fs(f, "GameFontHighlightSmall")
  t.note:SetPoint("TOPLEFT", 4, -292)
  t.note:SetWidth(BODY_W - 12)
  t.note:SetHeight(44)
  t.note:SetWordWrap(true)
  t.note:SetJustifyV("TOP")
  dim(t.note)
  t.note:SetText("Gold moves by in-game mail: addons cannot send gold. The one who owes mails it and presses \"I sent it\". "
    .. "The one who got the kill presses \"Got it\" when it arrives, and that is the one that counts. "
    .. "Anything unpaid after 7 days shows as overdue. Everyone in GoopKOS can see who pays.")

  t.empty = fs(f, "GameFontDisable")
  t.empty:SetPoint("TOPLEFT", 12, -340)
  t.empty:SetWidth(BODY_W - 24)
  t.empty:SetHeight(28)
  t.empty:SetWordWrap(true)
  t.empty:SetJustifyV("TOP")

  function t:RefreshButtons()
    self.paid:SetEnabledLook(self.owedList:Selected() ~= nil and not self.owedList:Selected().paid)
    local o = self.oweList:Selected()
    self.sent:SetEnabledLook(o ~= nil and not o.sent and not o.paid)
  end

  function t:Refresh()
    local owed, owe = L.Owed("me"), L.Owed("owe")
    for _, o in ipairs(owed) do o.key = o.id end
    for _, o in ipairs(owe) do o.key = o.id end
    self.owedList:SetItems(owed)
    self.oweList:SetItems(owe)
    local toMe, iOwe = L.Totals()
    self.owedHead:SetText(toMe > 0 and (L.MoneyC(toMe) .. HEX.grey .. " owed to you|r") or (HEX.grey .. "nobody owes you gold|r"))
    self.oweHead:SetText(iOwe > 0 and (L.MoneyC(iOwe) .. HEX.grey .. " you owe|r") or (HEX.grey .. "you owe nobody|r"))
    if #owed == 0 and #owe == 0 then
      self.empty:SetText("Nothing here yet. Put gold on someone from the Bounties tab. When anybody gets revenge on them, it lands here.")
    else
      self.empty:SetText("")
    end
    self:RefreshButtons()
  end

  return t
end

-- ===================================================================
-- The window
-- ===================================================================

--- The strip at the top of every tab: what is on the board and your own
--- points, so the money is visible wherever you are. Also puts the live
--- count on the Bounties tab.
local function refreshChrome()
  pools = KOS.Ledger.Pools()
  local n, pool = boardStats()
  hotCount = n
  -- Your standing this season: rank title, points, place.
  local lb = KOS:Leaderboard("players", "season")
  local pts = lb.me and lb.me.points or 0
  local tier = KOS.Season.Rank(pts)
  local mine = tier.hex .. tier.name .. "|r  " .. HEX.green .. KOS.Num(pts) .. " pts|r"
    .. (lb.me and (HEX.grey .. "  #" .. lb.me.rank .. "|r") or "")
  chrome:SetText((n > 0 and (HEX.pink .. "Most Wanted " .. n .. "|r" .. HEX.green .. "  +" .. pool .. "|r" .. HEX.grey .. "   |r") or "")
    .. mine)
  tabs.bounties.button.label:SetText(TITLES.bounties .. (n > 0 and (" (" .. n .. ")") or ""))
  huntOn = KOS.Hunt and KOS.Hunt.Mine() ~= nil
  tabs.hunt.button.label:SetText(TITLES.hunt .. (huntOn and " (on)" or ""))
  -- The Ledger tab says how many lines need you to do something.
  local todo = KOS.Ledger.Todo()
  tabs.ledger.button.label:SetText(TITLES.ledger .. (todo > 0 and (" (" .. todo .. ")") or ""))
  todoCount = todo
end

local function setTab(key)
  current = key
  refreshChrome()
  for _, k in ipairs(order) do
    local tab = tabs[k]
    local on = (k == key)
    tab.frame:SetShown(on)
    tab.button.under:SetShown(on)
    if on then tab.button.label:SetTextColor(C.text[1], C.text[2], C.text[3])
    elseif k == "bounties" and hotCount > 0 then tab.button.label:SetTextColor(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3])
    elseif k == "hunt" and huntOn then tab.button.label:SetTextColor(C.green[1], C.green[2], C.green[3])
    elseif k == "ledger" and todoCount > 0 then tab.button.label:SetTextColor(PINK_RGB[1], PINK_RGB[2], PINK_RGB[3])
    else tab.button.label:SetTextColor(C.dim[1], C.dim[2], C.dim[3]) end
  end
  tabs[key]:Refresh()
end

local function build()
  win = UI.Panel("GoopKOSMainWindow", W, H, HEX.title .. "GoopKOS|r")
  local pos = GoopKOSDB and GoopKOSDB.windowPos
  if type(pos) == "table" and pos[1] then
    win:SetPoint(pos[1], UIParent, pos[2] or pos[1], pos[3] or 0, pos[4] or 0)
  else
    win:SetPoint("CENTER", 0, 20)
  end
  win:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local point, _, relPoint, x, y = self:GetPoint()
    if point and GoopKOSDB then GoopKOSDB.windowPos = { point, relPoint, x, y } end
  end)

  local version = fs(win, "GameFontNormalSmall", "RIGHT")
  version:SetPoint("TOPRIGHT", -34, -15)
  version:SetText("v" .. (KOS.VERSION or "?"))
  dim(version)

  chrome = fs(win, "GameFontNormal", "RIGHT")
  chrome:SetPoint("TOPRIGHT", -80, -14)
  chrome:SetWidth(380)

  local builders = { list = buildList, bounties = buildBounties, hunt = buildHunt, ledger = buildLedger, board = buildBoard, settings = buildSettings }
  local x = BODY_X
  local tabW = BODY_W / #order
  for _, key in ipairs(order) do
    local b = CreateFrame("Button", nil, win)
    b:SetSize(tabW - 3, 28)
    b:SetPoint("TOPLEFT", x, -42)
    x = x + tabW

    b.bg = b:CreateTexture(nil, "BACKGROUND")
    b.bg:SetAllPoints()
    b.bg:SetColorTexture(C.field[1], C.field[2], C.field[3], 1)
    b.hl = b:CreateTexture(nil, "HIGHLIGHT")
    b.hl:SetAllPoints()
    b.hl:SetColorTexture(C.cyan[1], C.cyan[2], C.cyan[3], 0.12)
    b.under = b:CreateTexture(nil, "OVERLAY")
    b.under:SetColorTexture(C.pink[1], C.pink[2], C.pink[3], 1)
    b.under:SetPoint("BOTTOMLEFT")
    b.under:SetPoint("BOTTOMRIGHT")
    b.under:SetHeight(2)
    b.label = b:CreateFontString(nil, "OVERLAY", "GameFontNormal")
    b.label:SetPoint("CENTER")
    b.label:SetText(TITLES[key])
    b:SetScript("OnClick", function() setTab(key) end)

    local body = CreateFrame("Frame", nil, win)
    body:SetSize(BODY_W, BODY_H)
    body:SetPoint("TOPLEFT", BODY_X, BODY_Y)
    body:Hide()
    local tab = builders[key](body)
    tab.button = b
    tabs[key] = tab
  end

  win:SetScript("OnShow", function() if current then refreshChrome(); tabs[current]:Refresh() end end)
  win:Hide()
end

--- The game hides Lua errors unless the player turned them on, so a window that
--- fails would just "not show up". Say what went wrong in chat instead.
local function report(what, err)
  say("|cffff4d6d" .. what .. ":|r " .. tostring(err) .. "  (please send this line to Heat)")
end

--- Build the window if it is not built yet. Returns false (after saying why) when
--- that failed; the half-made window is thrown away so the next try starts clean.
local function ensureBuilt()
  if win then return true end
  local ok, err = pcall(build)
  if ok then return true end
  if win then pcall(win.Hide, win) end
  win, current, tabs = nil, nil, {}
  report("the GoopKOS window could not be built", err)
  return false
end

--- Open the window, on a tab if one is named. Asking for the tab that is
--- already showing closes it, so the same key opens and closes it.
function KOS:ToggleWindow(tab)
  if not ensureBuilt() then return end
  if tab and not tabs[tab] then tab = nil end
  if win:IsShown() and (not tab or tab == current) then
    win:Hide()
    return
  end
  local ok, err = pcall(function()
    setTab(tab or current or "list")
    win:Show()
  end)
  if not ok then report("the GoopKOS window could not open", err) end
end

--- Open the Bounties tab with this enemy chosen, ready for gold.
function KOS.PledgeOn(p)
  if not ensureBuilt() then return end
  setTab("bounties")
  win:Show()
  tabs.bounties:Focus(p)
end

--- Redraw the open window after the data changes. Cheap when it is closed.
function KOS:RefreshWindow()
  if win and win:IsShown() and current then
    refreshChrome()
    tabs[current]:Refresh()
  end
end

-- ===================================================================
-- Minimap button
-- ===================================================================

local mini

local function placeMinimap()
  local a = math.rad(GoopKOSDB.minimapAngle or 215)
  mini:ClearAllPoints()
  mini:SetPoint("CENTER", Minimap, "CENTER", math.cos(a) * 80, math.sin(a) * 80)
end

function KOS:UpdateMinimapButton()
  if not mini then return end
  mini:SetShown(KOS.Option("minimapHidden"))
end

local function buildMinimap()
  mini = CreateFrame("Button", "GoopKOSMinimapButton", Minimap)
  mini:SetSize(31, 31)
  mini:SetFrameStrata("MEDIUM")
  mini:SetFrameLevel(8)
  mini:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  mini:RegisterForDrag("LeftButton")

  local icon = mini:CreateTexture(nil, "BACKGROUND")
  icon:SetTexture("Interface\\Icons\\INV_Misc_Bone_HumanSkull_01")
  icon:SetSize(20, 20)
  icon:SetPoint("CENTER", 0, 1)
  local border = mini:CreateTexture(nil, "OVERLAY")
  border:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
  border:SetSize(54, 54)
  border:SetPoint("TOPLEFT")
  mini:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")

  mini:SetScript("OnClick", function(_, button)
    if button == "RightButton" then KOS:ToggleWindow("settings") else KOS:ToggleWindow() end
  end)
  mini:SetScript("OnDragStart", function(self)
    self:SetScript("OnUpdate", function()
      local mx, my = Minimap:GetCenter()
      local cx, cy = GetCursorPosition()
      local scale = Minimap:GetEffectiveScale()
      local atan = math.atan2 or math.atan
      GoopKOSDB.minimapAngle = math.deg(atan(cy / scale - my, cx / scale - mx))
      placeMinimap()
    end)
  end)
  mini:SetScript("OnDragStop", function(self) self:SetScript("OnUpdate", nil) end)
  mini:SetScript("OnEnter", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_LEFT")
    GameTooltip:AddLine("GoopKOS")
    GameTooltip:AddLine("Click: open the window", 1, 1, 1)
    GameTooltip:AddLine("Right-click: settings", 1, 1, 1)
    GameTooltip:AddLine("Drag: move this button", 0.6, 0.6, 0.6)
    GameTooltip:Show()
  end)
  mini:SetScript("OnLeave", function() GameTooltip:Hide() end)

  placeMinimap()
  KOS:UpdateMinimapButton()
end

function KOS.InitMinimap()
  if not mini and Minimap then buildMinimap() end
end

local f = CreateFrame("Frame")
f:RegisterEvent("PLAYER_LOGIN")
f:SetScript("OnEvent", KOS.InitMinimap)

KOS.WindowTabs = tabs   -- read by the tests
