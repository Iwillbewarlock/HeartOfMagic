# Changelog

## Heart of Magic Librarian 1.11.1

### Added

- **Clear All Links in Edit Mode.** Added a **Clear All Links** button to the Edit Mode toolbar (separated beside the Eraser tool) with two-click confirmation (`ResetConfirm`, expanding an inline `Clear all?` label across all 13 languages). Removes all spell prerequisites and branch edges across the tree while keeping every spell node, school root, and node position intact, saves with `trustPrereqs` (backfilling any missing node coordinates first) so reloads do not auto-reconnect cleared branches, and supports single-step `Ctrl+Z` undo (safely skipping any node deleted after the clear and clamping `softNeeded`). (`editMode.js`, `clearAllLinksTest.js`)
- **Hide Spells Above My Skill filter and quick tree toolbar toggles.** `OnGetPlayerKnownSpells` now sends the player's five magic school skill levels (`schoolSkills`) to the panel (`UIManagerProgression.cpp`), and Settings > Learning adds a **Hide Spells Above My Skill** option (`hideAboveSkillTier`, off by default in `config.json`). When enabled, unlearned spells above your current school skill tier (Novice 0 / Apprentice 25 / Adept 50 / Expert 75 / Master 100) are hidden from the tree, labels, hover, bridge lines, hard-prereq chains, and Find Spell search, while already learned (`unlocked`) and actively learning (`learning`) spells—plus unknown tiers and custom schools—stay visible. Works alone (keeping in-tier locked spells in their normal appearance rather than Discovery mystery look) or combined with Discovery Mode (so 1-step-ahead previews also respect your skill tier). Added quick toggle buttons for both **Discovery Mode** and **Hide Spells Above My Skill** to the main tree toolbar, synced with Settings, presets, and Reset to Defaults. (`UIManagerProgression.cpp`, `UIManagerConfig.cpp`, `state.js`, `cppCallbacks.js`, `canvasRendererData.js`, `canvasRendererNodes.js`, `canvasRendererLabels.js`, `canvasRendererEdges.js`, `hoverOverlay.js`, `bridgeView.js`, `spellSearch.js`, `wheelRenderer.js`, `settingsPanel.js`, `skillTierVisibilityTest.js`)

### Changed

- **Tree toolbar, chrome, and UI polish across all 13 languages.** Grouped the tree toolbar with subtle dividers (zoom | search | view filters | Edit Mode | Clear All Links), separated view filter active accents (theme gold) from Edit Mode (ready green) and grouped edit tools in a quiet frame using Ultralight-safe solid borders, added school-colored bottom underlines to school jump tabs (dropping trailing dots on English short names), toned down the active top header tabs to match the active theme tokens, renamed Edit Mode prerequisite toggle badges from `H`/`S` to `Req`/`Opt` (`필수`/`선택` in Korean), unified `Scan` mode toggle/Import/filter row framing and `Settings` Presets width / slider spacing / `Overall XP Multiplier` format (`1x`), removed `transition: all` and `hover:scale(1.1)` rules, and synced all new UI labels across all 13 preloaded panel languages.

### Fixed

- **How to Learn vertical tab overlap and Settings bottom clipping.** Separated `writing-mode` axes on the left `How to Learn` tab so the `?` icon sits cleanly above the vertical label without overlapping and removed its diagonal gradient, and added bottom scroll clearance on Settings pages so the bottom `XP Caps` sliders are no longer clipped behind the sticky Save/Reset bar.
- **Preset apply and Reset to Defaults canvas visibility sync.** Applying a settings preset or resetting settings to defaults now refreshes Canvas tree visibility and syncs the toolbar quick toggle buttons immediately.

## Heart of Magic Librarian 1.11.0

### Added

- **The panel on Magelight UI.** The panel can now be drawn by Magelight UI (1.7.1 or later) as well as PrismaUI:
  one of the two is needed. With both installed, Settings > UI Display > Panel Framework chooses (config.json
  `panelHost`, PrismaUI by default; read at game start, so a change applies after a restart); a chosen one that is
  not installed gives way to the other (logged). On Magelight the panel asks for the screen and opens once
  Magelight confirms; a close before that withdraws the request (and an entry that already ran is let go, not
  shown); while another mod holds Magelight's screen the panel cannot open (Magelight takes no other page's key
  then; an open from a script or Risa's menu shows "another window holds the screen"). The panel key, the saved one
  from the start, is bound with Magelight itself (it opens and closes the panel; while Risa's menu holds the key it
  is not bound; a settings save keeps an unchanged binding), Escape goes to the page, the page loads at the main menu
  so the build at game start still runs there (without Magelight's page thread or on VR it waits for the first
  in-game frame), and a page Magelight released for memory and loaded again gets its data and its open state again.
  Panel console lines reach SpellLearning.log as on PrismaUI. A chosen framework that cannot make the panel's view
  gives way to the other. Panel open/close/focus and Magelight host events serialize through a `Main::Update`
  main-thread frame queue (`PanelFrameQueue`, with lock-free idle fast-path and serialized SKSE task fallback on VR
  and unverified 1.7.x builds), Settings > UI Display > Panel Framework now shows which framework is currently active,
  and UI themes load via preloaded `themes/manifest.js` + cached C++ disk delivery (`onThemesFromCpp`) without
  `fetch()`, so Magelight's CSP does not block user-added themes. (`PanelHost.h`, `PanelFrameQueue.h`,
  `PanelHostPrisma.cpp`, `PanelHostMagelight.cpp`, `PanelOpenState.h` with `tools/panel-open-state-check` and
  `tools/panel-frame-queue-check`; `plugins/MagelightUI_API.h`, MIT, in `THIRD-PARTY-NOTICES`)
- **Tree shape workspace in Complex Scan mode (`docs/TREE_SHAPE_GUIDE.md`).** All layout controls now live in one
  **Tree shape** section beside the live **Tree Growth Preview** (`>= 880 px` side by side with sticky preview;
  stacked with compact sticky preview on narrower panels). Includes **Grow outward only** (now on by default with
  size `550` and density `0`), **Avoid crossing branches** (opt-in, crossing-aware placement + untangle pass), live
  sample preview while dragging sliders, **Tree number** seed for reproducible layouts, **Quick presets**
  (`Standard`, `Compact`, `Spread out`, `Like 1.10`), hover/focus before-and-after help diagrams, Preview vs Saved
  metrics (placed spells, within- and cross-school crossings, inward branches, and per-school room bars), and
  `HOM1|...` share codes for importing/exporting layout settings. Layout settings now survive game restarts.
- **Plugin-first spell blacklist and Similar spells tab (experimental).** The Spell Blacklist modal now includes a
  **By plugin** tab to browse and exclude whole plugins or individual spells per ESP, plus an experimental **Similar
  spells** tab that groups cross-plugin look-alike spells by effect/name so you can pick which plugin's version to
  exclude from the tree (no automatic exclusion; matching rules may change, especially for translated load orders).
- **Fixed starting spells per school.** Pick one or more fixed starting spells per school directly on the Scan page
  (`Starting spells: auto / N fixed`), with a Novice-first filter that falls back to all tiers if a school has no
  Novice spells.

### Changed

- **Beyond Skyrim earth and water magic get their elements.** Beyond Skyrim: Assets 2026.11 (the Bruma 2.0
  update) adds earth, water and wind destruction spells. Wind already came out as air; earth and water spells
  came out with no element, so the tree did not group them and perk adapters (Atromancy, Hydromancy, Ascension)
  and the Spell Research lists did not see them. Effects carrying a keyword that ends in `MagicDamageEarth` or
  `MagicDamageWater` now get earth or water, the same naming rule that gives air (`00_mgef.json`).
- **Beyond Skyrim's Dispel and Dispel Target are dispel spells.** Their effect lists the keyword of every effect it
  removes, so they came out with fourteen elements (fire, frost, air, undead...) and seven techniques. They now carry
  only the `dispel` technique (`80_manual.json`).
- **Plain-language layout settings across all 13 panel languages.** Rewrote Tree shape and remaining Classic / Sun /
  Flat layout labels and descriptions in plain player terms.
- **Sun grid size no longer depends on the preview canvas dimensions.** Applying after moving any layout slider now
  runs a full layout rather than saving a quick sample or an empty tree.

### Fixed

- **Reloading the same spell tree keeps the current camera view.** Pan, zoom, and rotation are preserved when the
  same tree reloads; only a different tree centers the view. Turning off `Center on Click` or `Zoom on Click` cancels
  any active camera animation, greys out dependent controls, and still fires `Find Spell` completion updates.
- **Clearing a fixed starting spell per school now persists across restarts.** `UIManagerConfigSave` replaces
  `selectedRoots` wholesale instead of recursively merging old keys back in.
- **UI rules, 6-theme contrast, and Ultralight compatibility audit fixes.** Removed ES2020 optional chaining (`?.`)
  from `prereqMaster.js` and template literals from `constants.js`; fixed Arcane parchment contrast in the Similar
  spells modal (select dropdown and warning badges), applied `SelectSkin` and `.toggle-switch` styling to Similar
  spells controls, replaced undefined `--accent-orange`, updated Modern Dark radii and Chalkboard / Night Grimoire
  school-chip contrast, added viewport clamping for panel position/size, hover tooltips, and custom dropdowns, added
  narrow-panel modal/Easy-tab stacking, `prefers-reduced-motion`, and localized Find Spell tier labels.
- **Runtime and UI idle-loop optimizations.** Lazy-started `PassiveLearningSource` only when enabled (with
  condition-variable wake and shutdown-safe destructor), serialized `user_locale.js` writes with exe-relative paths
  and view-active guard, moved `MagicMenuRewrite_HoM` polling to refresh-rate-independent `steady_clock` intervals
  with hover `hitTest` caching, cached positive `SpellResearchMemory` lookups, eliminated `TreeShapePanel` slider
  drag reflows / repeated i18n rebuilds and `TreeShapeExtras` SVG/metrics DOM re-parsing, stopped hidden Scan-tab
  previews and idle `TrustedRenderer` loops, and removed CPU-heavy `box-shadow` on dropdowns/chips.
- **Magelight UI preload and GPU canvas compatibility.** Flattened nested `_meta` objects in all 13 preloaded
  `lang/*.js` files (`build-preloads.js`, `i18n.js`) so locale loading stays CSP-safe on Magelight UI without falling
  back to XHR, and guarded `canvasRendererFrame.js` against `getImageData` GPU readback errors on Magelight.
- **Spell tome re-reading, Spell Research memory, clipboard, and Magic Menu Rewrite HoM block fixes.** Reading a tome
  for an early-learned (weakened) spell now re-selects it as the active learning target instead of blocking or removing
  the spell under ISL, re-reading a tome that already granted XP notifies when the active learning target switches
  (`hud.reviewTargetSwitched`), 0-XP calls are guarded in `AddXPMeasured`, first-read tome XP now forwards 15%
  progress milestones to Spell Research memory (`OnPracticeProgress`), Windows Unicode `SetClipboard` support was added
  for Tree shape share codes (`UIManagerIO.cpp`), and `MagicMenuRewrite_HoM.dll` now allows re-selecting early-learned
  (`kLearning`) spells and supports reverse unlock rules (`reverseUnlock` / `reverseUnlockToRoot`).
- **Second-pass UI, canvas, and controls fixes.** Validated per-member functional similarity and split pair-cache keys
  in `Similar spells` while preserving scroll position; added `Edit mode` `Ctrl+Z` input/modal/tab guards and a 3 px
  drag threshold (preventing accidental clicks and 0 px undo entries); kept edges visible when `showSelectionPath` is
  off, clipped chain edges with Liang-Barsky, and cleared all 4 path sets on `clear()`; fixed pan RAF contention,
  cross-toolbar/details drag continuity, horizontal wheel guard, post-zoom hover refresh, and `Ctrl+F` quick focus;
  fixed hotkey capture `ESC` cancel/cleanup, auto-save on Early Learning and 5 settings toggles, immediate
  `showRootSpellNames` canvas redraw, fullscreen header drag guard, `ESC`/`Tab` layering, `blacklist-clear-all`
  two-click confirmation, `SelectSkin` keyboard navigation, Easy-mode preset rebuild preservation when `clearTree` is
  declined, `BuildProgress` slow-build notice, and direct Learn/Unlock from hover cards.

## Heart of Magic Librarian 1.10.0

### Added

- **Spell Research: vanilla spells re-filed by their records (opt-in, off by default).** Settings > Spell Tomes >
  Spell Tome Learning, under the Spell Research line: "Re-judge vanilla spells by their records". Spell Research's
  Import files the vanilla and DLC spells under the school and level its own script carries, so an overhaul that
  changes a vanilla spell's school or level (Requiem) was not seen. When on, Heart of Magic moves those spells to the
  school and level their records give now, as the tree judges them, with their tome pairs where Spell Research's
  lists allow it (the report lists a partial move); a spell a plugin itself puts in one of Spell Research's lists
  stays where that plugin put it (reported as locked). Scroll pairs and the element, technique, casting and target
  lists keep the old class. `spell_research_reclassify.json` lists every change. The move happens at the next
  load: turn the option on, save, load that save; then, with Spell Research Upgrade and Fixes, rebuild its spell
  cache. Turning it off keeps the changes until Spell Research's Import runs again.
  (SpellResearchReclassify.h; docs/librarian/SPELL_RESEARCH.md 10)
- **Staff casts from SCSSoulCharge count as their spell.** That staff mod casts the spell you bind to a staff
  as a staff enchantment made from it, so the cast gave no learning XP and a concentration staff's effect was
  not weakened for an early-learned spell. With SCSSoulCharge.dll installed, Heart of Magic now asks it which
  spell a staff cast stands for and treats it as that spell: the same XP as casting it by hand (one credit per
  cast) and the same early-learned weakening. Without SCSSoulCharge nothing changes. A staff's own enchantment
  gives no XP, as before; that includes vanilla staves and staves imbued with Staff Enchanting Plus.
  Spellcasting Staff NG and Elden Catalyst cast the real spell (per their sources) and need nothing. The log shows the
  link at startup (`listening for SCSSoulCharge staff casts`, then `StaffSpellBridge: linked`) and the first cast
  of each staff copy (`XP: staff cast ... counts as its original spell ...`). SCSSoulCharge reports each staff
  cast by an SKSE message, because a staff cast may send no cast event (Dynamic Magic Modification Framework
  2.0.3 drops it); when the game does send one, it is skipped so the cast counts once. Needs an SCSSoulCharge
  build that sends the message (API 2); with an older one the cast event is used as before. (`StaffSpellBridge`; docs/ARCHITECTURE.md,
  SpellCastHandler.)
- **Staff names keep no staff marker.** SCSSoulCharge (API 2) adds a marker to the bound spell's name while its staff
  is held. The name Heart of Magic stores for a weakened spell, and the name a scan records, now leave that marker
  out, and only the marker SCSSoulCharge put on that spell, for a staff in either hand (read from SCSSoulCharge each time, so a changed or turned-off marker is followed). Without SCSSoulCharge nothing changes.

### Fixed

- **Panel drop-down lists follow Font Size and the design.** The open list of the language, design, notification
  language drop-downs and Pre Req Master's School Distribution and Pool Source was drawn by the panel engine itself, white with a small fixed font, whatever
  the Font Size setting or the design. The panel now draws that list at the setting's size in the design's colours.
  Escape with a list open closes the list, not the panel. (modules/selectSkin.js)
- **Magic Menu Rewrite block: next-spell rows follow the name settings.** With no learning target in a school, the
  progress card's next-spell rows showed every spell's real name, while the tree, its tooltip and the node card show
  "???" below the panel's Reveal Name %. The rows now show "???" the same way. A school's starting spell keeps its
  name in the tooltip, the node card and the rows, and a click on it opens its item card, while the panel's Show Root
  Spell Names is on (the default), as the panel's own tooltip does; the tree's name labels are unchanged. (ProgressChoices.cpp, TreeMarks.cpp, HomStyle.cpp)

## Heart of Magic Librarian 1.9.3

### Fixed

- **Tiers by Magicka cost: the links go by cost too** (Nexus bug report). The option put each school's spells into
  five tiers by cost but left the links inside a tier to chance, so Flames could sit behind Frostbite, Ice Spike
  and two more. The school now starts at its cheapest spell (the cheapest vanilla one when it has any; a root you
  chose stays), each tier is linked cheapest first, and a spell is not put under one that costs more, in the build
  and when new spells are added to a tree. A spell cheaper than the school's root still hangs under the root. Trees
  by level are unchanged. Build the tree again to get the new links. (`TreeBuilder::SpellCosts`, `PickRoot`,
  `FindBestClassicParent`; docs/TREE_BUILDING_SYSTEM.md, *Links by cost*.)
- **School dividers with Roots / School above 1** (Nexus bug report). A tree built with more than one root per
  school drew its divider lines through the schools: the saved tree took each school's edges from its last root's
  direction, which is the school's middle only with one root. The edges now come from the arc the preview gave the
  school (`ClassicTreeOutput.build`, `baseData.schools[].arcStart` / `arcSize`), so schools with their own share of
  the ring or growing inward are right too; flat mode, which has no arcs, is as before. A school's saved
  `spokeAngle` is now the middle of its arc: with inward growth it was the opposite direction, and with root
  randomness or clumping it was the root's direction (the camera's turn to a school and the declutter's sector
  read it). A tree saved before keeps its angles until it is built and applied again. Checked by
  `modules/prereqEditTest.js`.

## Heart of Magic Librarian 1.9.2

### Fixed

- **Immersive Spell Learning patch: the study messages name the spell again.** With the ISL compatibility patch,
  reading a spell tome showed "You studied {{spell}} for 3 hours." (and "You have learned {{spell}}.") instead of the
  spell's name. The scripts hand the placeholder names to the DLL as game strings, which the game stores without case,
  so "spell" can come back as "Spell", and the DLL matched names exactly. Placeholder names are now matched without
  case (`HudNotify::FillPlaceholders`, checked by `tools/hud-placeholders-check`).

## Heart of Magic Librarian 1.9.1

### Fixed

- **Installer: the Magic Menu Rewrite block option is checked by default.** 1.9.0 picked it only when it found
  `SKSE\Plugins\MagicMenuRewrite.dll`, but Mod Organizer 2 looks only for .esp, .esm and .esl files by default (its
  fomod installer's `use_any_file` setting is off), so the option stayed unchecked there even with Magic Menu Rewrite
  installed. Uncheck it if you do not use Magic Menu Rewrite; without it the block does nothing.
- **Installer: the ISL compatibility patch is only for Immersive Spell Learning.** The installer also picked it, and
  where the mod manager looks for DLL files (Vortex, or Mod Organizer 2 with `use_any_file` on) installed it by
  itself, when it found Don't Eat Spell Tomes alone. The patch replaces DEST's DLL, so a mod that listens for DEST's
  spell tome events (Rite of Arcana) stopped hearing them; with the real DEST, Heart of Magic leaves DEST's script
  functions to it. The patch is now picked and installed by itself only for ISL (`DEST_ISL.esp` or
  `ISL-DESTified.esp`), and its help text says to leave it unchecked with DEST alone and why.

## Heart of Magic Librarian 1.9.0

### New

- **The Magic Menu Rewrite block now comes with Heart of Magic Librarian.** The Heart of Magic block for Magic Menu
  Rewrite's magic menu (`MagicMenuRewrite_HoM.dll`) was an option of Magic Menu Rewrite's installer up to its 1.1.0; it
  is now an option of this installer, on its own page "Magic Menu Rewrite", picked by default when Magic Menu Rewrite is
  installed. It needs Magic Menu Rewrite (1.2.0 or later recommended; 1.2.0 no longer ships the block). What the block
  does is now part of Heart of Magic Librarian:
  - the spell tree window: where the selected spell sits in the tree and the spells around it, its description on
    hover, a click shows a spell on the cards and in the 3D box, spells you have not learned yet included;
  - the learning progress card: each school's learning target and progress, and the spells you can learn now; with no
    learning target in a school, the spells you can learn next (those after the spell you just mastered first; click
    one to make it your learning target; `[Progress] iMaxChoices`, 1-8 rows, "N more" under them);
  - the node card: the selected spell's state and prerequisites, and its button to make it your learning target;
  - the keys U (the next learnable spell) and G (learn the selected spell next), `[Keys] iNext` / `iSetTarget`;
  - its English and Korean texts.

  The block's file names, block ids and settings are the ones Magic Menu Rewrite 1.1.0 installed: if that copy is
  still installed, the two conflict - let Heart of Magic Librarian win, or remove that copy (reinstall Magic Menu
  Rewrite 1.2.0 so it replaces the old files); its keys stay in `MagicMenuRewrite.ini`, and a saved block layout and
  hidden blocks keep their places. Without Magic Menu Rewrite, leave the option unchecked: nothing else in Heart of Magic needs it. Install
  order and what to do in each case: `docs/magicmenu/BLOCKS_MOVE.md`.

## Magic Menu Rewrite 1.2.0

### Changed

- **The blocks now ship with their mods.** Magic Menu Rewrite is the magic menu, the layout mode and the Block API
  that other mods add blocks with; it no longer installs a block for another mod. The Heart of Magic block (the spell
  tree, the learning progress card and the node card) comes with Heart of Magic Librarian 1.9.0, an option of its
  installer; the Spell Research block comes with Spell Research - Prisma UI 2. The installer's "Add-on blocks" page is
  gone.
- **Update both on the same day.** With Magic Menu Rewrite 1.2.0 and Heart of Magic Librarian older than 1.9.0, the
  Heart of Magic block is gone from the menu unless the 1.1.0 copy is still installed; install Heart of Magic
  Librarian 1.9.0 with its "Magic Menu Rewrite" option. A saved layout keeps the block's place while it is away
  (`docs/magicmenu/BLOCKS_MOVE.md`).
- `MagicMenuRewrite.ini` keeps the Heart of Magic block's keys (the block still reads them there); its header says
  where the block now comes from.

## Heart of Magic Librarian 1.8.0

### New

- **Mastery ranks.** A spell you have mastered keeps growing: every cast of it earns mastery XP toward three mastery
  ranks, shown on its spell card ("Mastery rank 1/3" and a bar) with a corner message at each rank. A rank costs more
  for a higher-level spell (Novice 100 XP ... Master 1500 XP by default), and a higher skill in the spell's school
  gives more XP per cast (up to twice as much at 100), so a skill lowered later (Legendary) never takes a rank away.
  Only casting the mastered spell itself counts; the cast that masters a spell earns none, and relocking a spell or
  setting its XP so that it is no longer mastered (below 100% and not unlocked) clears it; an unlocked spell whose XP
  cheat mode lowers keeps its ranks. The ranks have no effect on the spell yet: a later version builds on them. Settings
  > Learning > Mastery Ranks turns them off; the numbers are in `config.json`, `"mastery"`. Mods can read a spell's
  rank (Papyrus `SpellLearning.GetMasteryRank`, the C++ API version 3) and listen for `SpellLearning_MasteryRankUp`.
  Saved with the game in a record of its own: a save from before starts every spell at 0, and **saving again with an
  older version of Heart of Magic drops the mastery XP** (everything else stays). The card's and the setting's text
  is in all 13 panel languages.

- **Spell Research: practice and memory.** With Spell Research installed and imported, casting a spell you are
  learning now also teaches Spell Research: every 15% of progress a cast crosses (and mastery) adds a short
  research session (25 research minutes by default) to the spell's Spell Research archetypes, by Spell Research's
  own research formula. The other way round, casting XP for a spell rises by up to 25% with how well you already
  know its archetypes at its level, measured on Spell Research's own spell-composing scale. Only casting counts (not tomes, passive learning or other mods). Both
  halves can be turned off and sized under Settings > Spell Tome Learning, below the Spell Research line (shown
  only with Spell Research installed); `config.json` `spellResearch.memoryExchange`. Both are off while cheat mode is on.
  The four setting labels are in all 13 panel languages. Each 15% step pays into Spell Research once per spell:
  a spell relocked or set back to 0 XP and practised again adds nothing (saved with the game; a save from before
  this version starts with nothing counted as paid).

### Fixed

- **XP that stopped coming after a spell's progress was lowered.** Each kind of casting XP (any spell, same
  school, a direct link) has a cap per spell; the XP counted against those caps stayed where it was when cheat
  mode, a mod or a smaller required XP lowered the spell's progress, so a source at its cap gave nothing again.
  The counts are now kept as shares of the spell's required XP: they follow a lowered progress down (all cleared at
  0 XP), and a required XP that changes (an override, the tree's number, a game load) neither reopens nor closes a
  cap. The save keeps the shares in a record of their own and still writes the counts the way 1.7.0 reads them, so
  going back keeps them. A save from 1.7.0 has its counts converted when it loads (each time a save comes back from
  1.7.0), against the required XP known then; a cap stuck by the old bug is put right. For a spell learned downward
  that conversion can give back part of a used cap once - with the default settings up to 3.5% of the spell's XP for
  the any-spell cap, 10.5% same school, 35% direct link (the share and the caps are settings) - or close one a few
  percent early; from the next save on the counts are exact.
- **Casting a copy of a linked spell.** When two plugins carry the same spell, the tree keeps one; a copy you
  learned before (or elsewhere) now counts as that spell for the direct-link XP of the spells next to it in the
  tree, as it already did for their requirements. It counted as a same-school cast only.
- **Book XP spent on a spell that could not take it.** A learning target at 100% that is not unlocked yet (waiting
  for Unlock, or for ISL to teach it) took a skill book's XP as if it counted, so BookXP marked the book read and
  it gave nothing later. A grant now counts only what it really added (near the top, 99% plus 5 XP is 1 XP), mods'
  XP calls get that amount back, and the book stays unread for a spell that took nothing. In single learning
  mode a cast no longer spends its one target on such a spell.
- **Single learning mode with more than one target.** When a save holds targets in more than one school while
  the mode is "single" (switched after setting them, or set by a mod), a cast credited whichever target came
  first in memory. It now credits the closest one: the spell cast itself, then a direct link, then the same
  school, then any other.

- **Don't Eat Spell Tomes and the mods that use it.** With the real Don't Eat Spell Tomes installed (LoreRim, for
  Rite of Arcana), Heart of Magic no longer takes over its script functions: it did, so a mod that asked for spell
  tome events registered with Heart of Magic while Don't Eat Spell Tomes sent them, and heard nothing. With the ISL
  patch, whose file replaces Don't Eat Spell Tomes, Heart of Magic now provides all of its script functions, not
  only the two ISL calls (also the form, magic effect and reference alias registrations, the API version and
  sending the event). An ISL patch from an earlier version is still recognised as Heart of Magic's.

### Changed

- **Faster game start.** The perk overhaul step at data load plans only over the spells a rule could pick,
  builds each spell's details once per effect, leaves out what it never reads, reads its files while the game
  loads and frees its memory in the background. The search for the spells vampires cast moved to the main menu, a
  few milliseconds a frame. The result is the same as before.

## Heart of Magic Librarian 1.7.0

### New

- **New spell mods are scanned at game start.** When the load order changed since the last scan, the main menu
  scans every spell in the background, a few milliseconds a frame, so the game does not stop. It updates the
  spell catalog (what perk overhauls, Spell Research and the spell card read) and `spell_scan_output.json`, never
  your progress; the spell tree only gains the new spells (next entry). Perk overhauls see the new spells from
  the next game start, Spell Research at the next save load. It does not run with "Build Spell Tree at Start"
  set to Off, or when there is no tree yet (the build at game start scans then). The first start after updating
  scans once. A scan that could not mark everything (the check for
  spell tomes nothing hands out still running, or the read of which spells vampires cast failed)
  still updates the catalog but scans again at the next start. A change to `gate/rules.json` also makes a scan
  due, and so does a mod updated under the same file name, as far as the game reports the plugin's new size or
  date (the log's `LoadOrderFingerprint:` line says where those came from). The scan waits for that tome check
  however long it takes; when the check fails because a plugin cannot be read, the scan is kept until that
  changes rather than repeated at every start.

- **New spells join the tree you have.** After that scan, the spells of a magic mod you added join your existing
  spell tree at the main menu. Each goes under a spell of its own school, picked with the build's own scoring
  (without its random part) and a preference for a spot with room around it. Every spell already in the tree stays
  where it is, with its links and your progress; the spell a new one hangs under only gains a link to it. A corner
  message at the next save load says how many joined. Only spells the tree has never met join, and only those a
  build would take: not blacklisted, not of a plugin turned off in the plugin list, with a tome the game hands out.
  A spell you left out once does not come back by itself; build the tree again to take it. Once the new spells have
  joined, the "load order changed, rebuild the tree" notice (the corner message at a save load and the Scan page's
  line) no longer comes for that load order. It still comes whenever the joining could not run or finish: for
  example a spell of a school the tree has no spells of, a scan at game start that could not mark everything, or a
  tree from before this update with no earlier scan to compare with; a build on the Scan tab still takes those
  spells. A scan from the Scan tab does not hold the joining up: the next game start scans again for it. If the
  panel saves the tree over the new spells before it has shown them, they join again at the next game start. The
  tree file is backed up first (`spell_tree.json.bak`). Not yet tested in game.

- **Experimental: spell tomes changed by SpellScribe count as spell tomes.** It is experimental and
  built into the main plugin. SpellScribe (through SkyPatcher) turns off the "teaches spell" flag on the spell tomes of
  vanilla and about 50 spell mods while the game runs, so Heart of Magic found no tome for those spells and the
  tree could come out empty. Such a book still points at its spell, so Heart of Magic now takes that spell for
  the tree, the check of which tomes the game hands out and the XP bonus for carrying a tome. Reading the tome
  still opens SpellScribe's puzzle, so Heart of Magic's own reading effects (setting the learning target, XP for
  reading) do not happen for these tomes. Other mods that clear the flag the same way are covered too. Not yet
  tested in game.

- **Spell Research builds that import without a message box are heard.** Heart of Magic adds your mods' spells to
  Spell Research's lists when its Import finishes, which it noticed only by the "All Spells Imported" message box.
  A Spell Research build that imports quietly can now say so instead: Papyrus `SendModEvent("SR_ImportFinished")`
  once `_SR_GlobalImporting` is 0 and `_SR_GlobalIsSetup` is 1 runs the same check as the box. The box still works
  for Spell Research versions that show it, and the check runs once however many of the two arrive. Not yet tested
  in game.

- Modders: Papyrus `SpellLearning.ClearLearningTargetForSpell(Spell akSpell)` stops learning one spell, whichever
  school holds it, in order with `SetLearningTarget` and the other clears. Like any target clear it takes back the
  weakened copy an early grant gave, after the call returns: wait until `GetAllLearningTargets()` no longer holds the
  spell before `AddSpell` (or give XP up to its required XP instead, which keeps the spell at full power and clears
  the target).

### Changed

- **Book Reading XP favours books about magic.** A skill book of a magic school (the books that raise Alteration,
  Conjuration, Destruction, Illusion or Restoration) gives 45 XP, to the spell you are learning in that school only.
  Any other book or note gives 5 XP to every spell you are learning (all books gave 15 before). A skill book read
  while you learn nothing in its school gives nothing then and can still give its XP later. Settings > Book Reading's
  multiplier and cap still apply. Not yet tested in game.

- **The main mod ships one design, Skald, now the default; the other five are add-ons.** Classic, Modern Dark,
  Arcane, Chalkboard and Night Grimoire are each a separate archive (`HeartOfMagic-Design-<name>_<version>.zip`,
  installed like any mod) that adds its design file to `SKSE/Plugins/SpellLearning/presets/design/` and its
  stylesheet, icons, drawings and fonts to the panel's `themes/`. Skald is built into the panel instead of being
  `presets/design/Skald.json`. A saved design whose add-on is not installed shows Skald and keeps its choice, so
  the design comes back once its add-on is installed; a new config starts on Skald (it was Arcane). The Design
  selector in Settings > UI Display stays, with Skald alone when no add-on is installed. Each add-on's archive
  carries the credits of the fonts and icon sets it ships. A design of your own that uses another design's files
  (its stylesheet, icons, drawings or fonts under `themes/`) needs that design's add-on installed. Not yet tested
  in game.

- **Skald looks plainer.** The tree page is flat (no light in the middle, no dark edge), the Settings rows start
  on their heading's line and the panel keeps one spacing scale. Colour is left only where it shows a state: a
  dot on the chosen preset and the spell being learned in the footer, figures and counts in the text colour,
  square chips. Small labels are words, not spaced capitals (titles keep theirs), the build bar is a
  thin line, and no message ends in "!" any more, in every language. The tree's tool bar draws its render
  settings, edit and edit-tool buttons as line icons like Home and Search (in every design). The add-on designs
  keep their look. Not yet seen in game.

- **Spells only a quest gives are left out of the tree.** A spell whose tomes the game hands out only through a
  quest (its script, an item the quest creates or puts in a character's inventory, a line of dialogue or a
  scene) is no longer a tree node. A tome that a merchant sells, a leveled list or container holds, a recipe
  makes, a distribution mod hands out or any other script gives keeps its spell in the tree, so the College of
  Winterhold's novice spells stay (its merchants sell them). Such spells are listed in the blacklist window under
  "Quest only"; Include puts one back, and it joins the tree the next time it is built. A scan made before this
  update has no such mark: its spells stay in the tree until the tree is built again. Not yet tested in game.

### Fixed

- **Lowering the early learning threshold grants the spells already past it.** A spell being learned was given
  (weakened) only when its XP crossed the threshold, so one at 22% stayed ungranted for good after the threshold
  went from 25% to 20%. Now a learning target at or past the threshold gets the spell when the setting changes
  (also when early learning is switched on), or at its next XP. A spell that is no longer a learning target is not
  given again. Not yet tested in game.

- **Turning passive learning on no longer pays for the time it was off.** Switching it on gave XP for every game
  hour since it was switched off (or since the save was loaded). Now only the time from when it is switched on
  counts, also right after a wait or fast travel. Not yet tested in game.

- **A DEST_ISL.esp that is in Data but not checked no longer counts as installed.** Heart of Magic took it for an
  active ISL-DESTified setup, so reading a spell tome said "You begin to study..." and the spell
  was never learned, with no error. Only a plugin the game loaded counts now. Not yet tested in game.

- **Spells whose first effect has no magic school are scanned.** The scan took a spell's school from its first
  effect only, so a spell that starts with a school-less effect (a light or a sound, say) was left out of the
  tree. Such a spell now takes the school of its costliest effect, the one Heart of Magic already used for its
  learning target and cast XP, and its tier (Novice to Master, which sets the XP it needs) comes from that same
  effect. Now that it has a school, such a spell can also count as a copy of a spell of that school: another
  plugin's copy with the same editor id (merged into one tree spell, and not given early while you know the
  other), or a same-named copy without the spell's half-cost perk (left out like other non-player copies). A
  spell whose first effect has a school keeps its school and tier. Not yet tested in game.

- **A scan while a spell is weakened keeps the spell's own name.** With Modify Game Display on, a weakened spell is
  named "Flames (Learning - 35%)" in game, and a scan then (the Scan button, or a mod's scan through Papyrus) stored
  that name, so the spell no longer grouped with its copies by name and showed the tag in the tree. The scan now
  stores the spell's own name. Not yet tested in game.

- **Renaming a preset can no longer lose it.** A rename deleted the preset's file first and then saved it under
  the new name; when that save was refused (a name with ".." in it) or could not be written, both files were
  gone. The new file is now written first, and the old one is deleted only after that worked, also a file an
  older version saved for a non-ASCII name. When the rename fails, the old file stays, and a corner message (and
  the Scan tab's status line) says so; the panel's list still shows the new name until it reads the presets
  again. A new name that would land on another preset's file now asks before replacing that preset, as the same
  name did: one that differs only in capital letters ("fire" next to "Fire": Windows takes them for one file), or
  one that is saved under the same file name ("Fire." and "Fire", "a/b" and "a_b"; before, renaming "Ice" to
  "Fire." replaced "Fire" without asking). Without that answer the rename is refused and both presets stay. Not
  yet tested in game.

- **Book Reading XP comes once per book.** Reading the same book or note again gave XP every time. Now each book or
  note gives XP once; copies of the same book count as one. A book read while no spell is being learned gives
  nothing then and can still give its XP later. Spell tomes give no Book Reading XP. The books that gave XP are
  kept in your save. In a save from before this update, the books the game already marks as read give nothing
  again. Not yet tested in game.

- **A spell mod renamed, merged or compacted keeps its spells in the tree.** When a plugin's name changes (a
  rename, a merge into another plugin, ESL compacting), its spells used to leave the tree. A spell is now found
  again by its editor id when exactly one spell of that school has it, and keeps its place and links. Needs
  powerofthree's Tweaks (without it, as before). Not yet tested in game.

- **Spell tomes changed by Spell Research Synthesizer are spell tomes again.** That patcher makes the tomes it knows
  teach nothing (Spell Research teaches the spell through its research instead), so Heart of Magic found no tome for
  those spells: with it installed the tree could come out empty. Heart of Magic now takes each such tome's spell from
  the patcher's `SynthesizedPatch.json`, or from Spell Research's tome lists when that file is missing, for the tree,
  the check of which tomes the game hands out and the XP bonus for carrying a tome. Reading such a tome still does
  what Spell Research does. A tree build at game start that found no spells before a save brought Spell Research's
  tomes is tried once more, and the Scan page says when a new scan would find more.

- **A file name in Data with characters Windows' language setting cannot show no longer stops the tome check.**
  One such file (a Chinese, Japanese or emoji name on a PC set to another language) made the check of which
  tomes the game hands out fail with "No mapping for the Unicode character", so spells whose tomes nothing
  hands out stayed in the tree. Such names are now read without converting them.

- **Passive learning's setting is now XP per game day.** It was labelled per game hour but, through a time
  mix-up, always gave that much per game day. The time is now read correctly and the label says per game day,
  so passive XP is as fast as before and your saved number keeps its meaning.

- **A damaged co-save no longer gives progress to the wrong spell.** A learning target or an early-learned
  spell whose form id was cut short in the save was read as a whole one and could name another spell; such a
  record now stops there and keeps what came before. One part of Heart of Magic failing while saving or loading
  no longer stops the others from saving or loading theirs.

- **A spell with no required XP yet keeps its progress.** XP for such a spell used to set its saved progress to
  0; now it is ignored, as the log said.

- **A spell learned outside Heart of Magic is no longer weakened or taken away.** One the player already knew
  from a quest, the console, SpellScribe's puzzle or another mod became an early-learned spell once its learning
  progress passed the early-learning threshold (or when it was picked as the target): its name showed a power
  percent, it was weakened, and changing the target removed it. Such a spell is now left as it is. A spell whose
  early-learned record was lost (v2.5 could lose it, or a damaged co-save) now keeps its full power instead of
  being weakened again.

- **A spell under study with Immersive Spell Learning is no longer taught early.** Loading a save, a cast that
  took it past the early-learning threshold, or picking it again as the learning target added the spell before
  ISL finished the study; now only ISL teaches it, and it keeps its own name until then. With ISL removed (or
  the integration turned off) such spells are given back on the next load as before.

- **Required XP after a load is the tree's and your per-spell overrides again.** A load dropped the tree's
  required XP and your per-spell XP overrides and worked spells out from their tier until the panel was opened
  again, so XP rates and caps used the tier's number meanwhile. The overrides are now read from the saved
  settings at game start and every settings save, and kept across loads.

- **Changing the power steps updates weakened spells' names and descriptions at once.** They kept the old
  percent until the spell reached its next step.

- **One spell carried by two plugins is now one node in the tree.** The check that merges them (the same
  editor id in the same school, such as Saints and Seducers' Conjure Hunger and an add-on's copy) read editor ids
  the game does not keep, so it never merged anything; it now reads them from powerofthree's Tweaks, as the scan
  does. With Tweaks this also changes existing trees, without a rebuild: knowing one copy counts as knowing the
  other (it is not learned early or weakened again), mastering one copy opens the spells after the other, and
  reading a copy's tome teaches the copy in the tree. Without Tweaks nothing changes.

- **Closing the panel runs its closing steps again.** The panel's close came back into the panel from inside its
  own call, which the web view drops, so what the panel does as it closes could be skipped.

- **A learning target whose prerequisite list holds a bad entry is still set.** One entry that was not text made
  the whole target fail; it is now skipped, and one bad spell in the tree's prerequisite list no longer stops the
  spells after it from getting theirs.

- **A preset is no longer left empty when the game closes while saving it.** It is written to a temporary file
  first and then moved over the old one, as the tree and the settings already were.

- **Scripts that ask to hear spell tome reads keep that after a save is loaded.** The registrations made through
  the Don't Eat Spell Tomes functions are now saved with the game; before, only Immersive Spell Learning's own
  were added back on each load.

- **Typing in the console or a text field no longer opens the panel.** The hotkey is ignored while the console
  is open or a menu takes text; with the panel open it still closes it.

- **The panel no longer shows the last scan as new when a scan's data cannot be read.** It now says the data
  could not be read and leaves the tree preview alone; the scan's spells are also no longer read twice, which
  took as long again on large load orders.

- **A spell's name and details appear in the tree as soon as they arrive.** A single spell's reply did not
  repaint the tree, so it showed only with the next repaint for something else.

- **Choosing presets one after another no longer slows the panel's sliders.** Each choice added another set of
  mouse listeners to the page.

- **Deleting a spell in edit mode and adding another no longer mixes up their copies and progress.** The lookups
  built over the tree's spells were kept when the count stayed the same.

- **Spell Research's registrations are no longer skipped after an Import made during the tome check.** When the
  Import changed the tomes just as the check finished, Heart of Magic took the new check for a failure and
  registered nothing until the next load; it now waits for the new check.

### Removed

- The Require ALL toggle under Require Prereqs on the Spell Tomes page. It had no effect: the setting was
  saved but nothing read it. A config.json that still has `requireAllPrereqs` loads as before; the key is ignored.
- The Papyrus script `SL_BookXP_QuestScript` (an old alternative to Book Reading XP). It came in `Scripts\`, but
  no plugin ever attached it, so it never ran; Book Reading XP is the `SL_BookXP.dll` it always was. Its two
  messages ("Initialized", "no learning targets") left the translations too.

## Magic Menu Rewrite 1.1.0

### New

- **Pick your next spell on the progress card.** When a school has no learning target (Heart of Magic clears it once
  the target is mastered), the Heart of Magic block's progress card lists the spells you can learn next - the ones
  after the spell you just mastered first, then ones made of the same element or of the same narrow kind (runes,
  cloaks, bound weapons - not "damage" or "summon", which most of a school has) - up to 4 rows (`[Progress] iMaxChoices` in MagicMenuRewrite.ini, 1-8) and
  "N more" under them. Click a row to make that spell your learning target, as the node card's button and G do. The
  card grows to fit the rows but never past the bottom of its column.

### Changed

- **Blocks no longer jump when the menu opens.** A block that fits its content (the Heart of Magic progress and
  node cards) opens at the height it had the last time this game session, instead of opening at its full
  height and shrinking a moment later. The edit mode still shows every block at its full height.
- **For modders:** the Block API's `Context` has `columnRoom`, the room down to the bottom of the block's column on
  screen (see BLOCK_API_GUIDE.md); a block that asks for its height in its first draw opens the next menu at it.

## Heart of Magic Librarian 1.6.0

### New

- **Paths of Empyrean support.** Spells from other spell mods now get the Lost Grimoire poison, sun, disease
  and kinetic keywords and the PoE daedra summon keyword its perks look for, so those perks work on them too.
- **Environment mods see modded spells' elements.** Fire, frost and shock damage effects of spell mods get the
  keywords that Rain Extinguishes Fires, Water Douses Fire, Sneak Tools, DISDD, Elementally Reactive Waters, Ice is
  Slick and SIM look for, plus the own keywords of the OIF rule packs (Dynamic Torches NG, Fires Off, Melt The Ice,
  Burn The Hay and the rest), Dynamic Candles, Put Out The Fires and Frostwalker's frost and fire cloaks - only where
  the spell's record says the element, not its name. Turn it off with `"environment": { "enabled": false }` in
  `config.json`.

### Changed

- **Balance: with an environment mod installed, perk mods boost more of a spell's fire, frost and shock damage.**
  When Rain Extinguishes Fires, Water Douses Fire, Sneak Tools, DISDD, Elementally Reactive Waters, SIM or Ice is
  Slick is installed, the vanilla element keywords go on every effect whose record deals that damage, not only the
  first, and perk overhauls (Adamant, Ordinator, Mysticism and the others) read the same keywords - so on those
  spells their element perks apply to the extra effects too. Without one of those mods nothing changes. Load orders
  with SkyPatcher Keyword Framework already had most of these.
- **A spell's element follows what its own record says when a keyword framework guesses otherwise.** Spells
  whose damage is plain magic damage (Desecration's necrotic flames) or frost (Flames of Coldharbour's cold
  fire) no longer count as fire because their names contain "fire"; they leave the fire group of the tree.
- **A tidier panel.** Settings rows are no longer boxed in bands and underlines (the row under the pointer is
  lit faintly instead); fewer descriptions that only repeated their label; "Side Details Panel" is now "Spell
  Card in Right Sidebar". The version moved from the title bar to the foot of the Settings page, and Import
  moved from the tree footer to the Scan tab, next to Scan Spells.
- **Reset to Defaults** (the Settings button and the power steps one) now asks for a second click; a
  double-click does not count as the confirmation.
- **The tree footer shows the spell count once;** "Loaded N spells" and "Tree saved" clear to "Ready" after
  a few seconds, while warnings and errors stay - an Import that finds unreachable spells now keeps that
  warning on screen.
- **Settings in four categories:** Display, Learning, Spell Tomes and Advanced (developer and debug options
  only there), picked from a slim list at the left; each keeps its scroll position while the game runs. Save
  Settings and Reset to Defaults are small buttons at the foot.
- **The Scan tab says where you are in one line** ("753 spells found · 681 go in the tree · not applied yet",
  with what was left out and why) and has one main button that follows the step: Scan Spells, Build Tree,
  Apply Tree. Scan again, Import and Clear draft tree are small buttons beside it; the counts per school fold
  under "Scan details"; the excluded spells and the plugin list read as lines with their state ("Excluded
  spells: 12", "Plugins: all"). Replay sits under the preview. The unfinished Alternate Pathways tab is hidden.
- **The spell card answers "can I learn this now":** the state with its XP share and the power a weakened spell
  casts at in one line ("Weakened · 62% learned · casts at 50% power"), "Still needed" with only what is missing (required spells, optional ones with how many more of them
  are needed - "need 1 of 2" -, and locks from another school marked as such), what is already met ("Requirements
  met" once nothing is left), why Learn cannot be pressed yet, and the spells it leads to folded into one line.
- **The tree has one thin frame:** the tools float on the canvas, the schools are small coloured labels, and
  the footer is one quiet line; the colour key opens from its "?". In Arcane, Night Grimoire, Chalkboard and
  Skald the page's corner drawings are smaller, and the tools sit at the top beside them.

### Fixed

- **Mysticism's screen-shake effect no longer makes Fire Storm, Hysteria, Harmony and the other master spells freeze
  water with Frostwalker.** Needs HeartOfMagic.esp and the new optional Mysticism patch, `HeartOfMagic_Mysticism.esp`
  (offered by the installer when Mysticism is active), loaded after HeartOfMagic.esp and after any other plugin that
  edits Mysticism's screen-shake effect: the effect's script places the explosion, and only the patch changes that.
- **The spell card shows "Weakened (N%)" for a spell learned early and not yet mastered**, with the power it
  casts at for its current XP. It never showed before. Once the spell is mastered the badge goes away.
- **The spell card's Optional requirements show how many are needed again** (now counted on what is still
  missing, see the spell card above), and in edit mode
  the box to change that number is back; the LOCK badge next to Locks shows again. The panel's text setup at
  start had been erasing them.
- **A tree imported or edited by hand with formIds written without "0x" no longer mixes spells up.** Learning,
  unlocking, the cheat buttons and the tree's prerequisites read `"00012345"` as octal and `"12345678"` as a
  decimal number, so those spells were taken for others or not found. Every formId is now read as hex (with or without
  "0x"; an edit mode copy's node stands for its spell as before); text that is not a formId is skipped with a
  line in SpellLearning.log instead of stopping the request, so one bad prerequisite no longer keeps a spell from
  becoming the learning target.
- **Settings > Spell Tome Learning:** the Spell Research line says "1 spell added" instead of "1 spells added"
  (and in Polish no longer gets the word for "spells" wrong for 2-4 of them).

## Heart of Magic Librarian 1.5.1

### New

- **Skald design.** A sixth look in Settings > UI Display > Design, after Skyrim's own menus: smoky black,
  thin pale lines, woven knotwork in the page corners, wide-set capital titles, and the school colours softened
  to quiet tints. It uses Windows' own Bahnschrift font; without it, the panel's usual narrow font.

### Fixed

- **A saved tree keeps its requirements on the right spells after a load order change.** Removing or moving a
  light (ESL) plugin could put a spell's requirements on another spell. A spell from a plugin that is no longer
  active, or from a plugin made ESL after the tree was built, is no longer swapped for an unrelated spell.
- **The spell gate's Include choice holds for plugins with non-Latin file names** (Korean, Japanese, Chinese) or
  accented capitals; older choices are converted once by themselves.
- **XP caps carry over through save and load.** The per-spell caps for casting other spells, same-school spells
  and direct prerequisites opened again on every load.
- **Tome XP is given once per tome per save:** loading an earlier save lets you get it again, and restarting the
  game no longer gives it twice.
- **Passive learning reaches its tier limits** (it stopped at 25%).
- **ISL patch:** swapping tomes while studying no longer adds study XP past the threshold, and a spell ISL has not
  taught you yet is not mastered before you have it.
- **Changing the learning target no longer leaves "[x% Power]"** on another spell that shares an effect.
- **Settings:** the XP Caps sliders keep their values between sessions (they went back to 5 / 15 / 50) and Reset
  to Defaults resets them; a setting changed right before closing the panel is saved; when config.json cannot be
  read completely the panel no longer saves over it (blacklist, whitelist and chosen roots stay), and the Scan
  tab says so.
- **Other mods' XP source settings apply from the game's start** (the Book Reading source turned off or its
  multiplier lowered), not only after the panel saved its settings once.
- **BookXP's corner message shows the XP the spells really got** after the multipliers and the cap; it always
  said +15.
- **With Modify Game Display off, the game's menus keep the spells' own names and descriptions** (turning it
  off puts them back).
- **After Unlock** (also the cheat-mode Unlock) the tree is redrawn at once and the next spells open.
- **The Classic tier zone chart** shows the current values after a preset is applied, and dragging uses them.
- **Edit mode:** requirement changes take effect in game when you leave edit mode (before, only after a
  restart), and spells added in edit mode keep their place after a load order change.

### For mod authors

- `SetSpellXP` is limited to 0-100%. Another mod's XP source cannot use the names Heart of Magic uses itself
  (`passive`, `isl_study`), and source names over 4096 bytes are refused.

### Good to know

- Saves made with 1.5.1 still load in 1.5.0 with all progress; only the new cap counters are lost there. On a
  save from 1.5.0 the caps start counting from zero once.

## Heart of Magic Librarian 1.5.0

### New

- **The spell tree builds itself on the first start.** With no saved tree, the game scans your spells and
  builds the tree at the main menu with your active scanner preset - no Scan and Build needed. If you load a
  save first, the rest waits until you open the panel (which pauses the game) or return to the main menu, so
  play is never interrupted; the Scan tab and a corner message say so. Pressing Scan, Build, Apply or Clear
  yourself takes over. A tree you already have is never rebuilt: if your load order changed since it was built,
  the Scan tab and a one-time corner message tell you. Settings > Hotkey > **Build Spell Tree at Start**:
  **When none** (default) or **Off**.
- **Hand-drawn icons.** The bracket glyphs (`[B]`, `[X]` ...) on the panel's buttons and headings are now 19
  drawn icons, in each design's own style (line, ink, gold ink, chalk). Tidier panel: capitals only for the
  title, menu and tabs, plain buttons, square checkboxes, ruled settings groups. Icon shapes from
  game-icons.net (CC BY 3.0).
- **Frozen Electrocuted Combustion works with spell mods.** Spells the librarian tags sun get FEC's sun death,
  and air damage spells its suffocation (where a mod defines `MagicDamageWind`; FEC uses it on bleedout only).
  The keyword goes on the damage effect, so scrolls and staffs that share it get the same death. In memory only,
  only with `FEC.esp` loaded.
- **Perk and FEC keywords stay on:** a keyword something removes after Heart of Magic added it is put back when
  a new game starts or a save loads.
- **A button in Risa's All In One Menu** (5.4 or newer): Risa opens and closes the panel and turns our hotkey
  off meanwhile; your hotkey works again if you exclude Heart of Magic in Risa or remove Risa.

### Fixed

- **Adding a plugin in the middle of the load order no longer mixes up saved spells:** chosen tree roots, Pre
  Req Master locks and custom XP stay with their spells. Custom XP set before 1.5.0 is still read by the old
  position, so set it again on the spell card if your load order changes.
- **An empty tree is never saved** over your file; the status line says why instead.
- **The panel's corner shows the right version** (it said 1.2.0), and so does Papyrus `GetVersion()`.
- **The tree opens where you can see it:** centred above the spell card bar (or beside the side panel); a small
  tree is shown whole, a big one at the usual size around the heart.
- **The Scan page's tree preview fits its box** (it could stay 300 pixels wide or cut off the lower schools), with
  school names beside their spells instead of over them.
- **Chapter titles no longer sit on the spells** in Arcane, Night Grimoire and Chalkboard.
- **Changing the language updates everything at once** (school tabs, scan results, previews, chapter titles,
  tooltips); Korean lines break between words.
- **Easier to read:** the tree legend and the Settings presets row; the "Drag to pan" hint no longer covers the
  legend.

### Good to know

- With a spell mod turned off, the panel shows the tree without its spells, and saving the tree from the editor
  then leaves them out of the file too. The previous file is kept once as
  `SKSE/Plugins/SpellLearning/spell_tree.json.bak`.

## Heart of Magic Librarian 1.4.0

After updating: to drop spells that only a mod's debug tome teaches, **Scan** and **build the tree again**.

### New

- **No hotkey, if you like.** Settings > Hotkey has a **None** button: no key opens the panel then (to get a
  key back, open it from the console with `cgf "SpellLearning.ToggleMenu"`, or set `hotkeyCode` in
  `SKSE/Plugins/SpellLearning/config.json`). Picking a letter key now warns that typing that letter in a
  search box also closes the panel.
- **More perk trees work with every spell mod.** Custom Skills magic trees (Hydromancy, Atromancy),
  Hemomancy, Venomancy and Everdamned give their perks only to the spells of the mods their patches name;
  Heart of Magic now adds their keywords to every spell the librarian tagged with that element - water damage
  and water atronachs for Hydromancy; earth, water, air, shadow and sun damage and atronachs for Atromancy;
  blood damage and drains for Hemomancy's power perks (not its health-cost perks); poison damage and Blight
  summons for Venomancy; blood damage and drains for Everdamned's Vitae and Blood Resonance (not its Vitae
  costs). Subclasses of Skyrim 2 now turns on the Adamant and Ascension adapters too. Electromancy,
  Cryomancy, Pyromancy, Constellations, Sets of Skills, Vigilant and the College of Winterhold tree read only
  vanilla keywords and need nothing new.
- **Cost perks work on more modded tome spells.** A tome spell whose plugin left its half-cost perk empty
  never got cheaper with the Novice/Apprentice/... perks (or the College of Winterhold tree). It now gets the
  vanilla one for its school and tier, in memory only and only while it has none; the scan, the spell's tier
  and the tree still read the spell as its plugin wrote it.
- **Better spell tags, so the tree groups more spells together.** Stagger and knockback spells with no other
  element are now force spells and sit with them; modded poison, sun, necrotic, disease and wind damage
  effects that follow vanilla's keyword naming are recognised; spells that raise or lower speed, carry weight,
  weapon skills and the like get strengthen or curse; mod spells that move you somewhere are teleport spells
  (a spell that calls a follower to you counts too). Absorb spells are no longer marked as curses, daedra
  summons no longer as soul magic, and paralysis no longer as creature or human magic. **Scan** and
  **build the tree again** to see it.

### Fixed

- Summons, reanimations (any, not only a vampire's) and blood-named defensive spells no longer count as blood magic in the tree's
  grouping, and the spells of whole blood-magic mods - Bloodmoon, Sacrilege, Hemomancy, Everdamned - count as
  blood even without a keyword framework.
- **A tome that teaches a power, lesser power or ability teaches it at full strength at once** (a mod's
  teleport power, for one, was learned at 20% and did not work). The same goes for a tome spell with no magic
  school. Neither is ever in the tree, so their tomes now work the vanilla way, with no learning target, XP or
  weakening, also with the Immersive Spell Learning patch. A save that already holds one learned weakened
  gets it back at full strength with its own name when it loads.
- **A spell that only a mod's debug tome teaches stays out of the tree.** Mods keep such tomes in a test cell
  you can reach only with the console (Sa'chil's follower-home tome, for one), so the tree no longer shows a
  spell you cannot find.
- **Less work behind the game while the panel is closed** (a report of lower FPS with it closed): loading a
  save or reading a tome no longer redraws the hidden tree (opening repaints it only if something changed),
  the fallback tree's frame loop stops while hidden, and the panel's endless animations stay paused from
  game start until it is first opened.
- **Scanning freezes the game for much less time.** The scan's text work and spell classification now run
  in the background: on a 3,800-spell load order the freeze should go from about 5 seconds to about 1.7
  (worked out from the timings of the old scan; not yet measured in game). The scan result is the same as
  before. A scan asked for while one is running starts after it.

### Performance

- **A lighter idle panel with the starfield** (Classic, Modern Dark, and any design without a page). The
  stars now move every second animation frame instead of every one, at the same speed, in steps too small
  to see; in between, a frame for the beating heart no longer repaints the whole tree. The panel repaints
  about half as much while you look at it without touching anything.
- After any change to the tree picture (a repaint, a hover preview, a star move) the panel repainted the
  whole tree twice; once is enough now.
- **Fewer spell names zoomed out**: below zoom 0.8 (where only important spell names show), including the
  view the tree opens at (0.75), at most 50 names are drawn instead of 150 - the selected one always, then
  the ones being learned, then the rest nearest the middle of the screen, so a spell coming into view at the
  edge while you pan or zoom does not take the place of a name in the middle. Zoomed in, the names are found
  among the nearby spells only.
- **Zoomed out, spell names lose their outline** (Arcane, Night Grimoire, Chalkboard): below zoom 0.8,
  including the view the tree opens at (0.75), the paper- or board-coloured edge round each name is no
  longer drawn - it cost as much as the name itself.
- **Smaller hitch on the first zoom-in**: the first time you zoomed in past the opening view after opening
  the game, the panel stalled for one frame while it drew the spell names' letters for the first time - most
  noticeable with Korean, Chinese or Japanese names. The letters of every spell name are now prepared a
  few at a time while the panel sits still. In the offline bench (the game's Ultralight engine outside the
  game, not measured in the game itself) that first zoom-in went from 30-40 ms to about 13 ms; later zoom-ins
  take 3-6 ms.

## Heart of Magic Librarian 1.3.0

After updating: open the panel, **Scan**, and **build the tree again**. With Spell Research, press its
Import Spells once.

### New

- **Spell Research compatibility.** With Spell Research loaded, the spells your mods' tomes teach that
  Spell Research does not know yet are added to its research lists after its Import and at every save load,
  so they turn up in research, spell composing and tome copying. It takes exactly the spells the tree takes:
  the same tome checks, your spell blacklist, the plugins you turned off and the spell gate below; each spell
  once, however many mods carry it. A corner message says how many spells Heart of Magic added (in the
  panel's language). Switch: `spellResearch.enabled` in config.json (on by default).
- **A spell gate keeps non-player spells out of the tree** (and out of Spell Research). Spells that cost
  nothing to cast - pet, mount and follower calls (Witcher Horses, the Creation Club pets, Inigo), a mod's
  utility spells, Equilibrium - and spells that only dismiss a summon stay out by themselves. Spells it is
  unsure of stay in the tree and are listed with the reason in the Blacklist window under **Spells to look
  over**: a summon that stays over an hour (mounts and companions), a horse summon, a summon of one named
  character, a cheap spell that only runs a script, an adult framework's detect and script spells (a rules
  file, `gate/rules.json`, by the plugin's masters, never by spell name). Leave out puts one on the
  blacklist, Keep takes it off the list. The spells left out are listed under **Left out by itself**:
  Include puts a real spell back (Mysticism's Symmetry, for one, costs nothing to cast) - into the tree the
  next time it is built, and into Spell Research. A tree you already have drops left-out spells the next time
  it loads, with no rebuild.
- **Type grouping** (asked for on Nexus). Spells of one kind - bound weapons, runes, cloaks - now look for a
  parent of the same kind, rarer kinds and elements weigh more than common ones, and a spell made of one
  element is kept off a branch of another (fire, frost and shock stay apart). On a 3,500-spell load order
  three in four bound weapons now hang off another bound weapon (up from under three in five). The strength
  is a new setting in the Classic Growth Settings on the scan page (0 to 2, default 1); 0 builds the tree as
  1.2.0 did.
- **Tiers by Magicka cost** (asked for on Nexus): a checkbox under Type grouping builds each school's five
  tiers by how much the spells cost, cheapest first, instead of Novice to Master. Spells with no cost stay at
  their level's tier, and a spell's level itself (XP needed, the spell card) does not change. Off by default.
  The cross-school links follow the same tiers. Scanner presets save both settings.
- **The in-game corner messages are in your language**: spell learned, power increased, mastered, tome
  study, the weakened spell alert, the Immersive Spell Learning patch's study messages, BookXP (all 13
  languages; a missing key shows English). Changing the language in Settings changes them at once. Skill
  names in "You lack the ... skill" are the game's own. Modders: `SpellLearning.NotificationText` (Papyrus)
  and `ShowNotification` (C++ API version 2) give the same for their own messages.
- **XP Alerts** (Settings > Early Learning, on by default) turns the corner messages about XP and power off:
  casting a weakened spell, power steps, studying a tome, book XP. Learned, mastered, blocked tomes and the
  Spell Research line always show. Weakened Spell Alerts stays as an option under it. Reset to Defaults turns
  it back on; settings presets do not change it.
- **Skill XP from Studying** (Settings > Spell Tomes, on by default): with the Immersive Spell Learning
  patch, turn it off and studying a tome no longer raises the school's skill, so a skill mod (Static Skill
  Leveling and the like) handles skills alone. Needs the patch's updated script (optional/ISLPatch).
- The tree's tool bar (zoom, home, Find Spell, render settings, edit) can be made bigger: drag the small
  grip at its bottom-right corner (1x to 3x, double-click for 1x). The size is kept with the settings.
- SpellLearning.log shows where XP comes from: every tome, study, book and other-mod grant is one line (how
  much, to which spell, from where), and every cast that earned XP is one line.

### Changed

- The whole panel is in your language: the status lines under the tree and in Pre Req Master (the DLL's own
  messages too - tree saved, save failed, scanning tomes, the config.json errors), the spell card (school,
  level, casting type, tooltips), search and empty-list lines, the blacklist, plugin list and preset buttons,
  the tree's tooltips (school, level, Magicka), the colour picker and the build progress. Text on screen
  changes at once when you switch the language. A spell with no school shows as "Other", never "Unknown".
- Bigger text: the panel's text is 16px at Font Size 1.0x (was 14px) and the tree's spell names 12 (was 10);
  the smallest labels (the language list, the Classic Growth Settings) are no smaller than 0.75em. Font Size
  goes up to 2.0x (it stopped at 1.5x) and also enlarges the spell names on the tree; the spell card grows
  with the text. Saved settings keep their values; Reset to Defaults gives the new sizes.
- Find Spell opens as a dropdown under the magnifier button instead of a window over the tree; Esc or
  choosing a spell hides it, and the F key no longer opens it. The search ignores spaces ("헝거소환" finds
  "헝거 소환"), an exact name comes first, a school's name in your language finds its spells, and a formId
  is matched only for text that looks like one, so "fe" no longer lists every ESL spell.
- Zooming with the mouse over a spell no longer stutters (a first-tier spell's highlighted path was painted
  spell by spell at every zoom step).
- A spell with effects of two schools now earns cast XP at the rate of its tree school (its first effect's),
  the school it is listed under, instead of its costliest effect's.
- Modders: `SpellLearning_SpellMastered` and `SpellLearning_SpellEarlyGranted` name the school the spell is the
  learning target of, not its costliest effect's. `SpellLearning_TargetChanged` also fires (0) for a school
  that loses the spell because it was set under another school, and for each school put right on load.

### Fixed

- **One spell is no longer in the tree twice** (or three times) when two mods carry it, such as Saints and
  Seducers' Conjure Hunger and ECSS Summonable Creatures' version of it. Records with the same editor ID in
  the same school count as one spell: the tree keeps the one from the earlier plugin (or the one whose tome
  can be found), and reading another one's tome counts as reading the tome of the one in your tree. A copy you
  already learned counts as that spell: its children open, and you are not given the tree's record on top of
  it. Spells that only share a name stay apart. Needs editor IDs (po3's Tweaks); without them nothing is
  merged. Copies already in a save's spellbook stay there.
- **Editing prerequisites in edit mode works as shown.** A new link showed up as both Required and Optional,
  deleting one deleted both, and switching one left a second copy. A link is now Required only, delete removes
  just that one, H/S moves it, and undo puts it back. A tree saved with the old mix-up is put right when it
  loads. A spell whose Optional links need none of them says so on the card instead of "need 0 of 2".
- Deleting a spell in edit mode takes it out of every spell that needed it - its children, a PreReq Master
  lock on it, a cross-school link from it - so none of them waits on a spell that is gone. Ctrl+Z after it no
  longer links a spell back to the deleted one, and a school's root spell is not deleted (the status line says
  why).
- After a load order change, a saved tree could show a nameless "Constant Effect" spell (or another mod's
  spell) where one of yours was. The tree now always finds each spell by its plugin and record, and a node
  that is not a player's spell any more leaves the tree as it loads.
- A blacklisted spell could come back into the tree after the load order changed (the tree build matched
  the blacklist by load-order formId). It now matches by plugin and record, as the rest of the panel does.
- Once the plugin list had been opened, a mod installed later counted as turned off in the primed spell
  count and the root picker (the tree itself took its spells). Only plugins you turn off are left out now.
- Spells no longer earn double XP with mods that cast them a second way (SpellHotbar 2, Papyrus Spell.Cast):
  each cast is counted once however the game reports it.
- A spell set as the learning target from the panel and again from its tome no longer gets XP twice per cast:
  a spell is the target of one school only, and a save that already has it under two is put right on load.
- A spell with effects of two schools that was set as the learning target from its tome kept getting XP but
  the panel neither showed it as the target nor could stop it. Both now use the tree's school, Stop Learning
  clears it whatever school holds it, and a save that has it under the other school is moved over on load.
- In discovery mode, Find Spell used before the tree was drawn could list locked spells.
- Weakened Spell Alerts and its interval were never saved: the game always used on / 10 s whatever the panel
  showed. They are saved now, reset, and follow a preset.

## Heart of Magic Librarian 1.2.0

### New

- Perk overhauls recognise modded spells. Perk mods find spells by keywords on their effects (Augmented
  Flames asks for MagicDamageFire), and a spell mod that left them out got no perk bonuses without a patch
  for each pair of mods. Heart of Magic now adds those keywords itself, in memory, to the spells the
  librarian has tagged, following one adapter file per perk mod: vanilla keywords (read by every perk
  overhaul), Adamant/Mysticism, Path of Sorcery; Vokrii and Ordinator need nothing beyond the vanilla ones.
  A keyword goes on only when the librarian's tag and the effect's own record agree, never on an effect
  another item shares unless that item qualifies too, never on a perk-bonus effect, and never into a scan.
  It runs at game start and after each full scan; `perk_adapters_report.json` lists what it added, and
  `"perkAdapters": { "enabled": false }` in config.json turns it off from the next game start or scan.
  Nothing is written to plugins or saves. Where a perk asks a spell list rather than a keyword, the
  modded spells that fit go into that list too (Adamant's concentration fire/shock lists, Vokrii's Grand
  Conjurer list; lists are filled at game start, a scan in play updates them at the next start). Summons are sorted by what they summon: an undead creature counts as an undead summon,
  an animal as a familiar, before the librarian's tags are asked.
  Ascension (1, 2 and the Adamant 6 patch) now recognises unaspected Destruction damage from any spell mod:
  arcane, shadow, blood, necrotic or nature damage that is not fire, frost, shock, poison, sun or a
  vampire drain. The adapter names Ascension's keyword by FormID, as Apostasy Framework gives the same
  keyword another name.
  Paragon (with its Magic Addon) is covered by the same files: it reads no keyword of its own for spells, so
  the Adamant/Mysticism and Ascension files now also turn on when ParagonPerks.esp is loaded.

- Spells from the same mod now sit together in the tree: the builder gives a parent from the child's own
  mod a bonus (below the one for a shared element, so a mod's fire spell still goes to fire first). On a
  3,500-spell load order two in three mod spells now hang off a spell of their own mod, up from under half.
  Rebuild the tree to see it.

- The spell card's level can be pressed like a keyword: it lights every spell of that level in the tree,
  in every school. Press it again, or the pill above the tree, to clear it.

- The debug symbols download also switches on a scan dump: with it installed, the panel's Scan writes
  `spell_scan_output.json` next to the catalog (the file bug reports and the offline tools use), as the
  Papyrus `RunScan` already did. The main download does not write it.

### Fixed
- Escape closes the panel again in game (with a spell selected, the first press drops the selection).
  The panel's page did not always receive the key; the plugin now passes Escape on from the game's input.

- The scan tab's Easy page no longer shows "No presets yet" when there are no tree builder presets; the
  preset section is simply left out and the build uses the current settings.
- Hidden helper effects no longer give spells wrong element tags. A mod's screen shake or stagger push that
  rides inside a spell (Mysticism's screen shake carries frost resistance, so Bane of the Undead and Mass
  Fear were tagged frost) now counts only when it deals real harm. What a cloak, a hazard or an explosion
  puts on others counts instead: the scan records it (`applies` on the effect), and a cloak's element comes
  from the spell it casts. Rescan to see the new tags.
- Tags follow what the game's and the mods' own keywords were made to say. Summons are no longer tagged
  creature (Bethesda's familiar keyword is on every summon that is not an atronach, the Dremora Lord
  included), and magic damage with no element is tagged arcane instead of resistance. Vampiric magic is
  blood magic (not undead) whoever casts it, while a blood or vampire mod's plain lightning bolt is no
  longer blood just because of the mod's name. Blue flames are fire, not frost; Soul Trap is not a trap;
  keywords that tell NPCs whom to cast at no longer tag spells undead.
- Walls, storms and other hazards a spell leaves standing are tagged construct, not trap (a trap is set to
  go off later, like a rune); speed buffs no longer count as stamina; wards carry force. A librarian rule
  with a condition the rules cannot read is now skipped with a warning instead of matching every spell.
- Summons are tagged by what they call up (the summoned actor's race: daedra, undead, ghost, dwarven
  machine), and spells that only take hold on the undead, daedra, people, animals or machines are tagged
  by that target. Rescan to see the new tags.
- Turn Undead spells are no longer tagged as aimed at creatures and people, Fury and Paralysis no longer
  carry courage and calm tags from the helper effects inside them, and raised corpses count people too.
- The scan page's "Tomes only" switch is gone: the tree is always built from spells a tome teaches, as it
  was with the switch on (its default). If you had turned it off, quest, perk and script spells no tome
  teaches leave the tree at the next build; they still get the perk overhaul keywords.
- Spells equipped in the voice slot are left out of the tree even when a tome teaches them, and their tome
  teaches them the vanilla way: they are mods' script and animation spells (Smooth Animation's ChargeEffect),
  and one learned would take the shout's place. Rescan and rebuild.
- Spells whose tomes nothing in your load order hands out - no copy placed, sold, dropped, crafted or given by
  a quest, script or distribution config - are left out of the tree: no tome of theirs can be found, so the
  tree could not offer them (a quest or perk that grants such a spell still does). The plugin reads your
  plugin files once in the background after the game starts to find them (a panel scan in those seconds
  waits for it); a damaged plugin only keeps its own tomes and its masters' in the tree.
- A spell's tier now follows its half-cost perk (the Novice to Master perk the game discounts it with), as
  it was meant to. It never did: the perk step read a name the engine does not keep, so every spell was
  tiered by its first effect's minimum skill, and a Master spell with a 0 there counted as Novice. On the
  author's load order 276 spells change tier (30 Master spells were Novice). The tier sets the spell's
  place in the tree and the XP it needs, so scan and rebuild the tree after updating: until then the panel
  still shows the old tier and sends that tier's XP for a learning target. After the rebuild, a spell
  already being learned keeps its percentage (a save stores progress as a percentage) and the XP left
  follows its new tier, unless you set that spell's XP yourself. Passive learning's per-tier caps follow
  the new tier at once. A mod's own tier perk is now read only from the end of its name (a tier word,
  or a school followed by 00/25/50/75/100) and needs po3 Tweaks.

## Heart of Magic Librarian 1.1.0

Skyrim AE 1.7 support, and the fixes that were ready as 1.0.2 (never released on its own).

### New

- Support for Skyrim AE 1.7.99 and 1.7.104. One set of DLLs now runs on SE 1.5.97, AE 1.6.x and AE 1.7.x;
  on 1.7 use the Address Library version that includes it. 1.7 support is built and checked offline only,
  not yet run in game.
- The spell tome hook (reading a tome gives XP and keeps the book) checks more of the game code before it
  patches. When a check fails, the hook stays out and tomes work the vanilla way (reading teaches the spell
  and uses up the book); the log says which check failed.
  - SE 1.5.97, AE 1.6.318 and 1.6.1170 (tested in game): as before (on AE a mismatch in the new checks only
    logs a warning) - unless another mod has already hooked the same call, in which case the hook stays out
    instead of removing that mod's hook.
  - AE 1.7.104: measured against the game files offline. AE 1.7.99: not measured; the hook goes in only if
    every check passes.
  - Other AE 1.6.x builds: the stricter checks may keep the hook out where 1.0.1 put it in.

### Fixed

The same kind of bug as the 1.0.1 scan fix: text Windows keeps in the old code page stopped a feature
without a word.

- Reading a spell tome now starts learning for spells whose name has letters outside plain English:
  "Heilende Hände", "Éclair", any Russian name. The tome set the learning target, then the rest was
  skipped - no XP, no "You begin to study..." message, no update in the panel, and with ISL/DEST the
  study never began.
- A load order with a plugin whose file name is in Korean, Chinese or Japanese can be scanned again, and
  spell cards fill in. Before, the whole scan failed and cards stayed empty. Unusual editor IDs no longer
  stop the scan either. Trees and tags of plugins with plain English file names are unaffected.
- Any other odd text that still reaches the panel shows as `�` instead of stopping what was being sent.
- A `config.json` that is not valid JSON (a typo from hand-editing, a cut-off write) is no longer replaced
  with the defaults and lost. It is kept as `config.json.broken` (then `.broken-2`, ...) in
  `SKSE/Plugins/SpellLearning/`, and your settings come back from `config.json.bak`, the last good save,
  which stays as it is. Only when that backup is missing or broken too is a fresh `config.json` made with the
  defaults, and saves in that session no longer replace `config.json.bak`. A `config.json` that cannot be
  opened at all (held by an antivirus or a sync tool) is left alone: the defaults apply for that session,
  settings changed in the panel apply but are not written to the file (the panel's status bar says so), your
  panel language is kept, and the file is read again at the next game start. A setting of
  the wrong type (a hotkey written as text) now falls back to its default instead of skipping every setting
  after it.
- The game no longer fails at startup because of Heart of Magic, SL_BookXP or the DEST shim when the
  Documents folder path has characters the Windows code page cannot hold (a user name in Korean on an
  English Windows, an emoji). Setting up the log file threw an error while SKSE loaded the plugin, and
  nothing caught it - most likely a crash on startup. The log file is now opened another way and is still
  written in `Documents/My Games/Skyrim Special Edition/SKSE/`; if even that fails, the plugin runs without
  one.
- For other SKSE plugins: the C++ API calls that change progress (`AddSourcedXP`, `AddRawXP`, `SetSpellXP`,
  `SetLearningTarget`, `ClearLearningTarget`, `RegisterXPSource`) catch an error inside Heart of Magic, log
  it and answer 0, false or nothing, instead of letting it into the calling plugin. The read-only calls are
  unchanged.

### License

- The DLLs now statically link CommonLibSSE-NG, which is GPL-3.0-or-later (with its Modding and Linking
  exceptions), so they are distributed as a GPL-3.0-or-later combined work.
- Heart of Magic's own source stays MIT.
- The license texts and `THIRD-PARTY-NOTICES.md` (every library in the DLLs and its license) are in the
  download.
- The complete source is on GitHub: github.com/Iwillbewarlock/HeartOfMagic, tag `v1.1.0`.
- The optional ISL patch credits its authors correctly: its script is based on Immersive Spell Learning -
  DESTified by Hackfield (who credits Ameisenfutter's original Immersive Spell Learning and Parapets' Don't Eat
  Spell Tomes), with the sit-down study animations from I Just Want to Sit Down and Read by GiraPomba. Its Gate
  to Sovngarde CE Bookworm trait support is compatibility code only; no GTS CE files are included.

## Heart of Magic Librarian 1.0.1

### Fixed

- A scan no longer stops on a file name the Windows code page cannot hold. The scan read every file in Data
  for SPID ini files and threw "No mapping for the Unicode character exists in the target multi-byte code page"
  on a name like that, and the Scan button stayed on "Scanning..." with nothing to say why. Names are read as
  UTF-8 now, and a scan that fails for any reason gives the button back and shows "Scan failed: <reason>" (a failed background tome scan only puts the scan message back and is logged; the tome list from an earlier scan stays in use).
- Presets (settings and scanner) with a non-English name (Korean, for example) are saved, listed and deleted
  under their own name. An English Windows usually garbled the file name, and a DBCS code page could make the
  save fail without a word. Deleting a preset with a non-English name also finds the file an older build saved
  under a garbled name (if that preset was saved again with this build first, delete it twice).
- A reason text with `$&` or `$1` in it is shown as written (the panel's language strings expanded them).

## Heart of Magic Librarian 1.0.0

A rebuild of Heart of Magic by Dinkel Zombie. Compared with Heart of Magic v2.5 ("depythoned", Nexus,
March 2026). Requirements are unchanged: SKSE64, Address Library, PrismaUI, Skyrim SE 1.5.97 or AE.
Still no ESP, no Python, no API key.

### New

- **Known Higher Spells** (Settings > Progression, on by default): knowing a higher spell opens the
  spells directly below it for a share of their XP (Novice 30%, Apprentice 40%, Adept 50%, Expert 70%,
  Master 80%). Optional: open the whole chain down to the root, and give these spells their own XP rates.
  Works in the tree, with tomes and with ISL/DEST.
- **Spell tags**: every scan tags each spell with its element (fire, frost, blood, water, holy,
  shadow...) and technique (summoning, siphon, curse...), from rule files in
  `SKSE/Plugins/SpellLearning/librarian/`. Spells of the same element now grow on the same branch.
  Extra rules switch on by themselves when keyword frameworks (ADAR, KIT, NSV, OCF) are installed.
- **Grouping that works in any language**: branches come from scan data and editor IDs first, then from
  names, so Korean, Chinese or other translated games get the same tree as English.
- **Paths to other schools**: related spells in different schools (a fire spell and a fire summon) are
  linked. A link is an extra, optional way to unlock a spell, never an added requirement. Linked spells
  wear a ring; hover or select one to see its links, and click a link to travel there.
- **Tidy trees**: spells are moved off each other, off the lines and off the heart when a tree is built.
- **Spell card redesign**: icon (from an installed icon set, else the school emblem), keyword chips,
  a description with the real numbers filled in, and the figures, revealed as progress grows. Click a
  keyword chip to light every spell with that keyword.
- **Designs**: one Design setting (Settings > UI Display) sets the whole look - Classic (the old look),
  Modern Dark, Arcane (a parchment spellbook), Night Grimoire (indigo vellum, gold engraving) and
  Chalkboard (slate and pastel chalk), each with its own drawn lines and book or chalk fonts per language.
  Mods can add a design with one JSON file in `presets/design/`.
- **Camera and navigation**: clicking a spell glides to it (Center on Click, Zoom on Click, Focus Zoom,
  Rotate Wheel, Dim Others), school tabs, Home and search buttons.
- **Preview on Hover**: resting the cursor on a spell shows its full card.
- **Language picker** in Settings > UI Display (no more editing `lang/locale.js`); switching rewrites the
  panel's texts and status lines in the new language right away.
- **Same-name spells**: when two spells in the tree share a name (a mod's copy of a vanilla spell), the
  card's lists (Unlocks, prerequisites, locks, paths to other schools) show each one's plugin.
- **Render popup** rebuilt: a "Still everything" switch and one chip per moving part (heart pulse,
  particles, stars, sigil, glow, runes, page, drawn lines...).
- For modders: Papyrus `SpellLearning.RunScan()` writes a tagged scan to `spell_scan_output.json`.

### Changed

- **Smoother panel**: the tree is drawn once and reused - dragging draws only the newly uncovered
  edge, big repaints are spread over frames, hovering and XP gains no longer repaint the tree, and
  opening the panel repaints only if something changed. Animations run at about 12 fps and stop when
  the panel is left alone.
- **XP**: casting a spell that leads to your current learning target always counts as direct XP,
  whoever set the target (a tome, Papyrus, another mod). Passive learning uses the spell's real tier.
  Required XP is right straight after loading a save.
- Spell details sit in a bar under the tree by default (the side panel is still a setting).
- **Esc** is two steps: first it drops the selected spell, then it closes the panel.
- The scanner's **Tomes only** filter is on by default.
- The design now decides colours and sizes; the render popup's fine controls are gone.
- Every one of the 13 languages has the full text.
- Faster casting: the "tome in inventory" bonus check is cached.

### Removed

- The Tree, Graph, Oracle and Thematic build modes. Classic is the only builder.
- LLM (OpenRouter) tree generation and its API key setting (its connection did not check certificates).
- The UI Theme dropdown (replaced by Design).
- The SkyrimNet bridge scripts. They never worked in v2.5: nothing ever sent them a request.

### Fixed

- Tree prerequisites were forgotten after every save load, so for the rest of that session any spell
  could be learned from a tome or through ISL/DEST, prerequisites or not.
- Early-learned (weakened) spells went back to full power on every load.
- "Spell (Learning - 20%) (Learning - 20%)" after loading another save.
- A mastered spell sharing an effect with one still being learned showed the weakened description.
- Spells dropped out of the tree after a load-order change (trees must be rebuilt once - see below).
- Cheat-mode Relock did not last; learning targets were sometimes not cleared on mastery.
- A possible crash when a cast finished learning a spell.
- The spell tome hook could patch the wrong code when another mod had patched the same spot. It now
  patches only where it expects to and otherwise stays out (tomes then work the vanilla way).
- Casting, Papyrus calls and ISL study no longer change progress off the game thread.
- `spell_tree.json` and `config.json` are written safely with a `.bak` copy; saving settings no longer
  stalls the game; a damaged tree file is reported instead of silently not loading.
- A click no longer nudges the tree; Esc in Find Spell no longer closes the whole panel; Retry after a
  failed build keeps your blacklist and filters; the Build button is disabled while building.
- Untranslated buttons and status text.
- The spell card's Magicka cost is a whole number (it showed the game's raw decimal).
- A spell listed as its own prerequisite in a saved or hand-edited tree no longer locks it for good.

### Upgrading from v2.5

- **Replace, do not merge**: the DLL names are the same, so disable or remove Heart of Magic v2.5 before
  installing. Mod managers will show a lower version number (1.0.0) because this is a new mod.
- Saves, co-saves, `config.json` and `spell_tree.json` carry over.
- **Rescan and rebuild your tree once** to get tags, links and load-order-safe spell IDs. Presets that
  used a removed mode build with Classic.
- Known Higher Spells is on: a character who already knows higher spells will find lower ones open.
- Early-learned spells show as weakened again (v2.5 had been losing that).
- You open to the Arcane design (or Modern Dark if you used it); Classic is the old look. Custom render
  colours and star settings are reset once.
- If you had set an OpenRouter key, delete `SKSE/Plugins/SpellLearning/openrouter_config.json` and the
  `"llm"` block in `config.json`; nothing reads them any more.
- The tome hook is verified on SE 1.5.97 and AE 1.6.318 / 1.6.1170. If `SpellLearning.log` says
  "SpellTomeHook failed to install", tomes work the vanilla way.
- The card's icons need an icon set (for example Kome's Inventory Tweaks).
