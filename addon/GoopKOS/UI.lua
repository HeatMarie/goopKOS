local ADDON_NAME, KOS = ...

-- Small UI kit shared by the windows (Recent.lua, Window.lua): the flat dark
-- look from the website, and the few widgets we need. Only our own frames
-- here. Nothing touches Blizzard's frames, so nothing here can taint them.

local UI = {}
KOS.UI = UI

UI.FLAT = "Interface\\Buttons\\WHITE8x8"

-- Site palette as 0-1 floats: --bg, --field, --line, --accent (pink),
-- --accent-2 (cyan), --text-3 (dim), plus the game greens and oranges.
UI.C = {
  bg     = { 0.04, 0.035, 0.12 },
  field  = { 0.086, 0.075, 0.216 },
  line   = { 0.165, 0.141, 0.322 },
  pink   = { 1, 0.184, 0.706 },
  cyan   = { 0.176, 0.886, 1 },
  dim    = { 0.635, 0.612, 0.769 },
  green  = { 0.49, 1, 0.23 },
  orange = { 1, 0.48, 0.09 },
  text   = { 0.95, 0.94, 1 },
  danger = { 1, 0.3, 0.43 },
}

-- The same colours as chat escapes.
UI.HEX = {
  orange = "|cffff8a3d", title = "|cfff3f0ff", cyan = "|cff2de2ff",
  green = "|cff7dff3a", grey = "|cff9d9d9d", dim = "|cffa29cc4", pink = "|cffff2fb4", danger = "|cffff3b5c",
}

local C, FLAT = UI.C, UI.FLAT

--- Class colour as r, g, b (white when unknown).
function UI.ClassRGB(class)
  local c = class and RAID_CLASS_COLORS and RAID_CLASS_COLORS[class]
  if c then return c.r, c.g, c.b end
  return 1, 1, 1
end

--- A draggable dark panel with a pink top line, a title and a close X.
--- Registered for Esc when it has a global name.
function UI.Panel(globalName, width, height, title)
  local p = CreateFrame("Frame", globalName, UIParent, "BackdropTemplate")
  p:SetSize(width, height)
  p:SetFrameStrata("DIALOG")
  p:SetClampedToScreen(true)
  p:SetMovable(true)
  p:EnableMouse(true)
  p:RegisterForDrag("LeftButton")
  p:SetScript("OnDragStart", p.StartMoving)
  p:SetScript("OnDragStop", p.StopMovingOrSizing)
  p:SetBackdrop({ bgFile = FLAT, edgeFile = FLAT, edgeSize = 1 })
  p:SetBackdropColor(C.bg[1], C.bg[2], C.bg[3], 0.96)
  p:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1)

  local line = p:CreateTexture(nil, "ARTWORK")
  line:SetColorTexture(C.pink[1], C.pink[2], C.pink[3], 1)
  line:SetPoint("TOPLEFT", 1, -1)
  line:SetPoint("TOPRIGHT", -1, -1)
  line:SetHeight(2)

  p.title = p:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
  p.title:SetPoint("TOPLEFT", 12, -11)
  p.title:SetText(title or "")

  local x = CreateFrame("Button", nil, p)
  x:SetSize(22, 22)
  x:SetPoint("TOPRIGHT", -5, -6)
  x.label = x:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  x.label:SetPoint("CENTER")
  x.label:SetText("x")
  x.label:SetTextColor(C.dim[1], C.dim[2], C.dim[3])
  x:SetScript("OnEnter", function(self) self.label:SetTextColor(C.danger[1], C.danger[2], C.danger[3]) end)
  x:SetScript("OnLeave", function(self) self.label:SetTextColor(C.dim[1], C.dim[2], C.dim[3]) end)
  x:SetScript("OnClick", function() p:Hide() end)

  if globalName then tinsert(UISpecialFrames, globalName) end  -- Esc closes it
  return p
end

--- A flat button: dark fill, coloured text, lights up under the mouse.
--- btn:SetEnabledLook(false) greys it out and stops clicks.
function UI.Button(parent, text, r, g, b)
  local btn = CreateFrame("Button", nil, parent, "BackdropTemplate")
  btn:SetBackdrop({ bgFile = FLAT, edgeFile = FLAT, edgeSize = 1 })
  btn:SetBackdropColor(C.field[1], C.field[2], C.field[3], 1)
  btn:SetBackdropBorderColor(r * 0.7, g * 0.7, b * 0.7, 1)
  btn.label = btn:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  btn.label:SetPoint("CENTER")
  btn.label:SetText(text)
  btn.label:SetTextColor(r, g, b)
  btn:SetScript("OnEnter", function(self)
    if self.off then return end
    self:SetBackdropColor(r * 0.25, g * 0.25, b * 0.25, 1)
  end)
  btn:SetScript("OnLeave", function(self) self:SetBackdropColor(C.field[1], C.field[2], C.field[3], 1) end)
  function btn:SetEnabledLook(on)
    self.off = not on
    if on then
      self.label:SetTextColor(r, g, b)
      self:SetBackdropBorderColor(r * 0.7, g * 0.7, b * 0.7, 1)
    else
      self.label:SetTextColor(C.dim[1] * 0.6, C.dim[2] * 0.6, C.dim[3] * 0.6)
      self:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1)
    end
    self:EnableMouse(on)
  end
  return btn
end

--- A checkbox with a label. get() says whether it is ticked; set(value) is
--- called when clicked. cb:Refresh() redraws it from get().
function UI.Check(parent, text, get, set)
  local cb = CreateFrame("Button", nil, parent)
  cb:SetHeight(22)

  local box = CreateFrame("Frame", nil, cb, "BackdropTemplate")
  box:SetSize(16, 16)
  box:SetPoint("LEFT", 0, 0)
  box:SetBackdrop({ bgFile = FLAT, edgeFile = FLAT, edgeSize = 1 })
  box:SetBackdropColor(C.field[1], C.field[2], C.field[3], 1)
  box:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1)

  cb.tick = box:CreateTexture(nil, "OVERLAY")
  cb.tick:SetColorTexture(C.green[1], C.green[2], C.green[3], 1)
  cb.tick:SetPoint("TOPLEFT", 3, -3)
  cb.tick:SetPoint("BOTTOMRIGHT", -3, 3)

  cb.label = cb:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  cb.label:SetPoint("LEFT", box, "RIGHT", 8, 0)
  cb.label:SetJustifyH("LEFT")
  cb.label:SetText(text)

  cb.hl = cb:CreateTexture(nil, "HIGHLIGHT")
  cb.hl:SetAllPoints()
  cb.hl:SetColorTexture(C.cyan[1], C.cyan[2], C.cyan[3], 0.08)

  function cb:Refresh() self.tick:SetShown(get() and true or false) end
  cb:SetScript("OnClick", function(self)
    set(not get())
    self:Refresh()
  end)
  cb:Refresh()
  return cb
end

--- A one-line text box in the flat style. box:SetText / GetText as usual.
function UI.Input(parent, width, placeholder)
  local box = CreateFrame("EditBox", nil, parent, "BackdropTemplate")
  box:SetSize(width, 24)
  box:SetAutoFocus(false)
  box:SetFontObject("GameFontHighlight")
  box:SetTextInsets(8, 8, 0, 0)
  box:SetMaxLetters(120)
  box:SetBackdrop({ bgFile = FLAT, edgeFile = FLAT, edgeSize = 1 })
  box:SetBackdropColor(C.field[1], C.field[2], C.field[3], 1)
  box:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1)

  box.hint = box:CreateFontString(nil, "OVERLAY", "GameFontDisable")
  box.hint:SetPoint("LEFT", 8, 0)
  box.hint:SetText(placeholder or "")

  local function sync(self) self.hint:SetShown((self:GetText() or "") == "" and not self:HasFocus()) end
  box:SetScript("OnEditFocusGained", function(self) self:SetBackdropBorderColor(C.cyan[1], C.cyan[2], C.cyan[3], 1); sync(self) end)
  box:SetScript("OnEditFocusLost", function(self) self:SetBackdropBorderColor(C.line[1], C.line[2], C.line[3], 1); sync(self) end)
  box:SetScript("OnTextChanged", sync)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  box.Sync = sync
  return box
end

--- A scrolling list with a fixed number of row buttons that are reused as you
--- scroll (mouse wheel). opts:
---   rowH, rows, width
---   make(row, i)           build the row's own fontstrings, once
---   fill(row, item, index, selected)   show an item in a row
---   onSelect(item)         optional, called when a row is clicked
---   onActivate(item)       optional, called when a row is double-clicked
--- list:SetItems(items), list:Refresh(), list:Select(item), list.selected
function UI.List(parent, opts)
  local list = { items = {}, offset = 0, selected = nil, rows = {} }
  local rowH, nrows = opts.rowH, opts.rows

  local frame = CreateFrame("Frame", nil, parent)
  frame:SetSize(opts.width, nrows * rowH)
  frame:EnableMouseWheel(true)
  list.frame = frame

  -- Thin scroll bar on the right edge: a track and a thumb. Display only.
  local track = frame:CreateTexture(nil, "BACKGROUND")
  track:SetColorTexture(C.line[1], C.line[2], C.line[3], 0.5)
  track:SetPoint("TOPRIGHT", 0, 0)
  track:SetPoint("BOTTOMRIGHT", 0, 0)
  track:SetWidth(3)
  local thumb = frame:CreateTexture(nil, "ARTWORK")
  thumb:SetColorTexture(C.pink[1], C.pink[2], C.pink[3], 0.9)
  thumb:SetWidth(3)

  local function key(item) return item and (item.key or item.name) end

  for i = 1, nrows do
    local row = CreateFrame("Button", nil, frame)
    row:SetSize(opts.width - 8, rowH - 2)
    row:SetPoint("TOPLEFT", 0, -(i - 1) * rowH)

    row.bg = row:CreateTexture(nil, "BACKGROUND")
    row.bg:SetAllPoints()
    row.bg:SetColorTexture(C.field[1], C.field[2], C.field[3], 1)

    row.hl = row:CreateTexture(nil, "HIGHLIGHT")
    row.hl:SetAllPoints()
    row.hl:SetColorTexture(C.cyan[1], C.cyan[2], C.cyan[3], 0.14)

    row.sel = row:CreateTexture(nil, "BORDER")
    row.sel:SetAllPoints()
    row.sel:SetColorTexture(C.pink[1], C.pink[2], C.pink[3], 0.22)
    row.sel:Hide()

    opts.make(row, i)
    row:SetScript("OnClick", function(self)
      if self.item then list:Select(self.item) end
    end)
    if opts.onActivate then
      row:SetScript("OnDoubleClick", function(self)
        if self.item then list:Select(self.item); opts.onActivate(self.item) end
      end)
    end
    row:Hide()
    list.rows[i] = row
  end

  function list:Refresh()
    local total = #self.items
    local maxOffset = math.max(0, total - nrows)
    if self.offset > maxOffset then self.offset = maxOffset end
    if self.offset < 0 then self.offset = 0 end

    for i = 1, nrows do
      local row = self.rows[i]
      local item = self.items[self.offset + i]
      if item then
        row.item = item
        local chosen = self.selected ~= nil and key(item) == self.selected
        row.sel:SetShown(chosen)
        opts.fill(row, item, self.offset + i, chosen)
        row:Show()
      else
        row.item = nil
        row:Hide()
      end
    end

    if total > nrows then
      local h = nrows * rowH
      local size = math.max(14, h * nrows / total)
      thumb:ClearAllPoints()
      thumb:SetPoint("TOPRIGHT", 0, -((h - size) * self.offset / maxOffset))
      thumb:SetHeight(size)
      thumb:Show()
      track:Show()
    else
      thumb:Hide()
      track:Hide()
    end
  end

  function list:SetItems(items)
    self.items = items or {}
    self:Refresh()
  end

  function list:Select(item)
    self.selected = key(item)
    self:Refresh()
    if opts.onSelect then opts.onSelect(item) end
  end

  --- The currently selected item, if it is still in the list.
  function list:Selected()
    if not self.selected then return nil end
    for _, item in ipairs(self.items) do
      if key(item) == self.selected then return item end
    end
    return nil
  end

  frame:SetScript("OnMouseWheel", function(_, delta)
    list.offset = list.offset - delta * 2
    list:Refresh()
  end)

  return list
end
