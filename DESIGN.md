---
name: rc-web
description: River connectivity analysis in the browser, built like a field instrument.
colors:
  accent: "#1f6f8b"
  accent-ink: "#ffffff"
  bg: "#f6f8fa"
  panel: "#ffffff"
  ink: "#1d2a33"
  muted: "#62727e"
  line: "#d9e0e5"
  field-line: "#7a8a96"
  ok: "#1b7f5c"
  warn: "#b25e00"
  err: "#b3261e"
  accent-dark: "#4aa3c4"
  accent-ink-dark: "#0c1317"
  bg-dark: "#12181d"
  panel-dark: "#1a2229"
  ink-dark: "#e6edf2"
  muted-dark: "#90a1ad"
  line-dark: "#2d3943"
  field-line-dark: "#64778a"
  ok-dark: "#4cc08f"
  warn-dark: "#e8a24a"
  err-dark: "#ff8a80"
  map-bg: "#eef2f5"
  map-bg-dark: "#161d23"
  river: "#2a788e"
  river-dark: "#4fa6bf"
  river-muted: "#b8c4cc"
  river-muted-dark: "#455560"
  dam: "#e8710a"
  placed: "#1f6f8b"
  placed-dark: "#4aa3c4"
  natural: "#1d4ed8"
  natural-dark: "#7aa2ff"
  problem: "#d62d20"
  halo: "#ffffff"
typography:
  readout:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "36px"
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontFeature: "'tnum', 'lnum'"
  title:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    letterSpacing: "-0.01em"
  lead:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'tnum'"
  small:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.3
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  pill: "999px"
spacing:
  3xs: "2px"
  2xs: "4px"
  xs: "6px"
  sm: "8px"
  md: "10px"
  lg: "12px"
  xl: "16px"
  2xl: "24px"
components:
  button:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  button-link:
    textColor: "{colors.accent}"
    typography: "{typography.small}"
    padding: "4px 6px"
  chip-button:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
  chip-button-on:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.pill}"
  input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "6px 8px"
  step-item:
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.md}"
    padding: "8px 8px"
  card:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
    padding: "10px 12px"
  badge:
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
  tooltip:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "8px 10px"
---

# Design System: rc-web

## Overview

**Creative North Star: "The Field Instrument"**

rc-web is a calibrated tool taken to the river. It reads like a good piece of survey equipment: flat surfaces, thin rules, a single blue-teal accent and numbers set to be compared, not admired. Nothing decorates. Every colour that appears on screen either marks the one action to take now or carries a fixed meaning on the map, and that meaning never changes from step to step.

The surface is dense on purpose. Three columns (step list, working panel, map) stay on screen at once on desktop, so spacing is tight inside a group and opens up only between groups. Type is one family, IBM Plex Sans, with Plex Mono reserved for identifiers, column names and code. Figures are always tabular so a column of indices lines up digit for digit with the reference output.

Light and dark are equal citizens. Both schemes follow the system preference, both carry the full token set, and new UI is checked in both before it ships. The map has no basemap and takes its background from the page scheme.

**Key Characteristics:**
- Flat, bordered surfaces; depth only for floating things (map tooltips).
- One accent, used for the current step, the primary action and focus.
- Map colours with one meaning each: river teal, dam orange, natural barrier blue, problem red.
- Dense spacing on a 2 px based scale, 10 px as the house rhythm.
- Tabular numerals everywhere; the readout number is the largest type on screen.

## Colors

A cool, low-chroma neutral field with one deep teal accent and four semantic map hues that never share a meaning.

### Primary
- **River Instrument Teal** (accent): the current step, the primary action of a step, selected presets, focus rings, link text and the fill of result bars. Its dark-scheme value is lifted to stay above 3:1 on the dark panel.
- **Accent Ink** (accent-ink): text and glyphs sitting on a filled accent or status surface (primary buttons, the done tick in the step list).

### Neutral
- **Survey Paper** (bg): page background and the inside of inputs, a step cooler than the panel so fields read as wells.
- **Panel White** (panel): step list, working panel, cards, tooltips and the header.
- **Ink** (ink): body text and headings.
- **Graphite Muted** (muted): secondary text, descriptions, table headers, locked steps. Always on panel or bg, never on a tinted surface.
- **Hairline** (line): every divider and container border.
- **Field Rule** (field-line): the stroke of inputs, darker than hairline so a field is findable without colour (3:1 on bg).

### Status
- **Done Green** (ok): completed steps, passed checks, the parity badge.
- **Caution Amber** (warn): warnings that let the user continue.
- **Stop Red** (err): errors and invalid input. Notes tint their background from the same hue at 10 to 12 %.

### Map
- **Map Ground** (map-bg): the map canvas, close to bg so the map reads as part of the page.
- **River** (river): the network. Reaches coloured by a value use viridis instead (low to high, lighter start in dark mode).
- **River Muted** (river-muted): context network behind a result, and the fallback for an unknown category.
- **Dam Orange** (dam): removable barriers in the network and ranking steps, and nothing else.
- **Placed Teal** (placed): in the snapping step, a barrier that landed on the network. It is the UI accent, the colour of "this worked", so it never sits next to problem red as a second warning.
- **Natural Blue** (natural): waterfalls and other natural barriers, always drawn as an unfilled ring (2px stroke), on the map and in every legend. Shape, not only hue, separates them from placed teal and dam orange.
- **Problem Red** (problem): what could not be placed or went wrong (unsnapped barriers).
- **Dropped hues** (status map only): a barrier left out on purpose or by rule. Purple for the three structural reasons (headwater, outlet, confluence), brown for a duplicate, quiet grey for a stream the user pruned. None is a warning: each is named in the tally and the legend, and none is used outside that map.
- **Halo** (halo): the 1 px ring around point markers, on either scheme.

### Named Rules
**The One Meaning Rule.** A map colour means one thing in every step. Orange is a dam, blue is a natural barrier, red is a problem, teal is placed. A new layer that needs a colour gets a new one, never a borrowed one.

**The Status Map Rule.** Where a map shows outcome rather than type (the snapping step), success takes the accent and failure takes problem red; never colour success with a hue that reads as caution.

**The Accent Is a Pointer Rule.** The accent marks where to look or act next: the current step, the one primary button, focus. A screen with two filled accent buttons has a bug.

**The Viridis Gap Rule.** Dam, natural and problem stay off the viridis ramp, and orange and blue stay apart for the common colour-vision deficiencies.

## Typography

**Body Font:** IBM Plex Sans (with system-ui, Segoe UI, Roboto)
**Mono Font:** IBM Plex Mono (with ui-monospace, Consolas)

**Character:** One engineered grotesque for everything, self-hosted, with tabular figures turned on at the body. Mono is for things a user might copy into R or a GIS: identifiers, column names, code.

### Hierarchy
- **Readout** (500, 36px, 1.1): the index value in a result card. The only big number on screen.
- **Title** (600, 22px, 1.2): the step heading in the working panel.
- **Headline** (600, 18px): the product name in the header and the start card heading.
- **Lead** (400, 16px, 1.5): the opening sentence of step 1, empty-map heading, the unit next to a readout.
- **Body** (400, 15px, 1.5): default text, card headings at 600. Measure capped at 62ch for prose.
- **Small** (400, 13px): descriptions, field labels at 500, step list items, tables, disclosures.
- **Label** (500, 12px): table headers, badges, chips, legend, tooltips, step outputs at 400.
- **Mono** (400, 12px): identifiers, column lists, the engine status in the header, textarea content.

### Named Rules
**The Tabular Rule.** Every number is set with tabular figures. Right-align numeric table columns.

**The No Costume Rule.** Mono is never used for headings or to look technical. If a user would not copy it, it is not mono.

## Layout

Desktop is a three-column grid: step list (176px), working panel (320 to 440px) and the map filling the rest. The header is one row. The working panel scrolls on its own; a footer bar holds the step's actions and stays put.

Spacing runs on a dense scale: 2, 4, 6, 8, 10, 12, 16 and 24px (`--s-3xs` to `--s-2xl`). 10px is the house rhythm between blocks (cards, notes, disclosures); 4 to 6px separate items inside a group; 16px pads the panel edges. Values outside the scale are deliberate: 1px hairline nudges, the 20px list indent, the 40px scroll runway at the bottom of the panel and the 44px touch targets.

Below 900px the grid becomes one column: the step list turns into a horizontal strip that snaps to steps and fades its right edge, the panel takes the free height (at least 45vh) and the map shrinks to a strip of 200px to 40vh under it, and a note says the tool is best on desktop. The engine-loading line is a strip between the panel and its footer, so nothing moves when it goes away. On coarse pointers every control grows to a 44px target and inputs use 16px text.

## Elevation & Depth

Flat by default. Surfaces are separated by hairline borders and the small tonal step between bg and panel, not by shadows. The only resting shadow belongs to things that float above the map.

### Shadow Vocabulary
- **Tooltip lift** (`box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25)`): map tooltips, hover and pinned.
- **Popover lift** (`box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18)`): the header popovers (about, start over).
- **Selection ring** (`box-shadow: 0 0 0 2px var(--accent)`): an export card on hover or when it holds focus.

### Named Rules
**The Flat Panel Rule.** Nothing in the panel or step list casts a shadow. If a container needs to stand out, give it the accent border and a 6 % accent tint, as the start card does.

## Shapes

Gently rounded, never soft. Controls (buttons, inputs, step items, notes, tables) use 6px; containers (cards, disclosures, tooltips) use 8px; the legend bar uses 4px. Bars, chips, badges and preset buttons are pills. Step numbers, swatches and legend keys are circles. Map markers are filled dots with a 1px halo, except natural barriers, which are unfilled 2px rings; a legend key always repeats the shape of its marker. Borders are 1px everywhere except the 1.5px ring of step numbers, which goes dashed when a step is locked.

## Components

Form controls are Web Awesome components (`src/ui/wa.ts`, small size), built through the helpers in `src/ui/dom.ts` (`button`, `select`, `numberInput`, `field`). Their theme tokens point at ours in the "Web Awesome" section of `styles.css`, so colours, radius and type below hold for them too. Controls with no Web Awesome counterpart (icon buttons, preset chips, step list, link buttons) stay native and take the accent.

### Buttons
- **Shape:** gently rounded (6px).
- **Default:** `wa-button` neutral, outlined: field-line stroke, ink text. Disabled drops to 50 % opacity.
- **Primary:** `wa-button` brand, filled accent with accent-ink text, weight 600. One per step: once the step has a result, the run button falls back to the outlined look so the next action takes the accent.
- **Danger:** `wa-button` danger, outlined, for a discard that cannot be undone (start over). It sits after the safe choice, which takes the focus.
- **Link:** no border or fill, accent text, underlined with a 2px offset, small size.
- **Focus:** 2px accent outline, 2px offset, on every focusable element.

### Chips and presets
- **Chips and badges:** pill, hairline border, label size. A badge is muted; the ok badge takes the green on text and border.
- **Preset buttons:** pill, small size. The selected preset fills with the accent.

### Cards and notes
- **Card:** 8px radius, hairline border, 10px 12px padding, 10px apart. No shadow.
- **Start card:** accent border and a 6 % accent tint over panel, 16px padding. It marks the recommended path on step 1.
- **Note:** 6px radius, border and background tinted from its hue (accent by default, ok, warn or err for stop). Full border, never a side bar.

### Inputs / Fields
- **Style:** `wa-input`, `wa-select`, `wa-textarea`: bg fill, field-line stroke, 6px radius. The control carries its own label (small 500) and hint (small, muted).
- **Checkbox and slider:** `wa-checkbox` and `wa-slider`, filled with the accent.
- **Invalid:** err stroke, with the reason in text next to the field.
- **Number inputs** accept a decimal comma or point.

### Navigation (step list)
- **Item:** number ring, label and a muted one-line output (what the step produced, or what must be finished first). Small size, 6px radius.
- **Current:** 16 % accent tint, weight 600, accent ring. **Done:** filled green ring with accent-ink digit. **Locked:** muted text, dashed ring, not-allowed cursor.
- **Step state line:** right under the step title, an open circle and "Not run", an accent dot and "Result ready", or a green tick and "Done". No subtitle sits between the title and this line.

### Tally (barrier status)
A borderless table: a status dot (or ring) with its label, a right-aligned count, and a muted total row under a hairline. It replaces headline, legend and notes for the same counts; the map legend lists the same rows in the same order.

### Check list
Checks that need attention are one bulleted list in small size: bold title, the finding, the fix in muted text. The bullet takes the severity colour (accent info, amber warning, red when it stops the analysis).

### Header
One row: product name, tagline, the engine status in mono, then the tools at the right edge. A green lock with "local" states that files stay in the tab. Icon buttons (32px, muted, 18px line icons drawn on a 24px grid, 1.75 stroke) open small popovers anchored under the header: start over (shown once data is loaded, with a confirmation) and about (version, parity, files, citation). Facts that are always true live here, never in a step.

### Result card (signature)
The answer to an index: name and badges in a row, the readout number with its unit in lead size, a 10px pill bar with an accent fill and a 2px ink mark for the reference value, then one muted sentence that says what the number means in plain words.

### File picker
A hidden native input behind a `wa-button` "Choose files…", with the chosen names in a muted line under it. "Use these files" stays disabled until rivers and barriers are both picked, and its tooltip says which is missing; it takes the accent once they are, and the example button takes it otherwise.

### Map states
- **Empty:** a centred title ("Nothing to draw yet") and one line saying what to run; the map controls are hidden.
- **Key legend:** a titled legend for a ramp or size scale (Prune, Build, Prioritisation), with the unit in its title and in tooltips.
- **Whole network:** a control in the top-right group that refits the first view after a row fly-to or pan.

### Step states
- **Not run, Result ready, Done:** a run never marks Done; only Next does. A result that no longer matches its inputs stays on screen dimmed, with a note saying why.
- **Info check:** a check known and accepted on the example renders as info (accent bullet), not a warning.

### Map tooltip
Panel background, 8px radius, label size, tooltip lift shadow. Title at 600, then a two-column list of muted keys and tabular values. Hover tooltips ignore the pointer; a pinned one gains a close button.

## Do's and Don'ts

### Do:
- **Do** colour success on a status map with the accent and failure with problem red.
- **Do** take every colour, space and radius from the tokens in `src/ui/styles.css` and the map colours from `src/ui/palette.ts`.
- **Do** check new UI in light and dark before it ships.
- **Do** keep spacing on the scale (2 to 24px); 10px between blocks, 4 to 6px inside a group.
- **Do** state the count of what a step dropped where the choice is made, as a row in a table, not a paragraph.
- **Do** write panel text like an R package prints: labels, counts and one short clause for the fix. Say each fact once.
- **Do** set numbers with tabular figures and right-align numeric columns.
- **Do** give tinted surfaces a full border tinted from the same hue.

### Don't:
- **Don't** reuse dam orange, natural blue or problem red for anything but their meaning.
- **Don't** draw a natural barrier as a filled dot; it is a ring everywhere.
- **Don't** add a subtitle under a step title, a success note after a run (the step state line says it), or a box per check (checks are one list).
- **Don't** put two filled accent buttons on one screen.
- **Don't** add shadows to panel content; depth belongs to things floating over the map.
- **Don't** use a one-sided coloured bar on a box for status.
- **Don't** use mono for headings or decoration.
- **Don't** set a hex value or a loose px space in component CSS when a token exists.
