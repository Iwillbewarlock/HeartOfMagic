# Heart of Magic Librarian

A rebuild of [Heart of Magic - Spell Learning System](https://www.nexusmods.com/skyrimspecialedition/mods/171146) by Dinkel Zombie.


Heart of Magic transforms spell learning into an active journey of practice and growth. The mod scans every spell in your load order, generates a personalized skill tree with intelligent prerequisites, and tracks your progress as you cast and practice magic.

No manual configuration required. Compatible with every spell mod.

## Features

### Intelligent Spell Tree Generation

The system analyzes spell names, effects, keywords, and descriptions to build prerequisite trees that make sense. Fire spells branch from fire. Healing chains lead to greater restoration. No hardcoded spell lists - it discovers what elements exist in your load order and builds around them.

**One native C++ builder, fully automatic - Classic:** a tier-first builder. Novice at the roots, Master at the edges; NLP similarity guides parent selection. (The Tree, Graph, Thematic and Oracle builders were removed in 2026-09; Classic is the one builder.)

No external dependencies. All NLP (TF-IDF, cosine similarity, fuzzy matching) runs natively in C++.

### Classic Growth

Concentric rings with natural symmetrical fan layouts. Configurable spell matching (Simple, Layered, or Smart). A live ghost-node preview shows as the tree builds.

### Spells Are Earned, Not Given

XP comes from actually casting prerequisite spells. Hit a target? Bonus XP. Deal damage? Even more. Highly configurable difficulty with built-in presets (Easy, Default, Hard) or create your own.

### Early Access with Progressive Power

At configurable thresholds, gain early access to a weakened spell that grows in discrete steps:

| XP Progress | Spell Power | Stage |
|---|---|---|
| 25% | 20% | Budding |
| 40% | 35% | Developing |
| 55% | 50% | Practicing |
| 70% | 65% | Advancing |
| 85% | 80% | Refining |
| 100% | 100% | Mastered |

Binary effects (Paralysis, Invisibility) are disabled below 80% effectiveness.

### Progressive Discovery

In Discovery Mode, spells ahead of you remain hidden - names obscured, effects unknown. You uncover the tree as you progress.

### Pre-Req Master (Lock Prerequisites)

An advanced optional system that adds hidden "lock" prerequisites on top of your tree. Lock candidates are scored using token overlap and fuzzy similarity, with proximity bias. Higher tiers get more locks. BFS cycle detection prevents deadlocks.

### Scanner UI - Easy & Complex Modes

- **Easy Mode** (Default) - Pick a preset, hit Build, done. Big preset chips, live tree preview, one screen.
- **Complex Mode** - Full control over every parameter: output fields, fuzzy match thresholds, plugin filtering, growth settings, and more.

### Spell Tome Integration

When you read a spell tome for a spell in your learning tree:
- Grants configurable XP toward that spell
- Sets it as your active learning target
- Keeps the book (doesn't consume it)
- Bonus XP while the tome is in your inventory

For spells not in the tree, vanilla behavior is preserved. Built-in DEST compatibility.

### Presets

- **Settings Presets** - Control progression feel. Three built-in profiles (Default, Easy, Hard) plus unlimited custom presets.
- **Tree Generation Presets** - Save and load entire tree-building configurations. Auto-applied on startup.

### Plugin Whitelist & Blacklist

Control exactly which mods contribute spells. Uses stable `plugin:formId` keys that survive load order changes.

## Requirements

### Required
- **Skyrim SE/AE** (SE 1.5.97, AE 1.6.x, or AE 1.7.99 / 1.7.104 - one set of DLLs for all). AE 1.7 support is
  built and checked offline only; it has not been run in game yet. The spell tome hook:
  - tested in game on SE 1.5.97 and AE 1.6.318 / 1.6.1170. On these builds a check that does not match only
    logs a warning - unless another mod has already hooked the same call, then the hook stays out;
  - on AE 1.7.104 measured offline, not yet tested in game;
  - on AE 1.7.99 not measured: the hook goes in only if all its checks pass;
  - on other AE 1.6.x builds the checks are stricter than in 1.0.1, so they may keep the hook out where 1.0.1
    installed it.

  Wherever the hook stays out, tomes work the vanilla way and the rest of the mod still runs
- **[SKSE64](https://skse.silverlock.org/)**
- **[Address Library for SKSE Plugins](https://www.nexusmods.com/skyrimspecialedition/mods/32444)**
- **A UI framework for the panel, one of:**
  - **[PrismaUI](https://www.nexusmods.com/skyrimspecialedition/mods/148718)** (must load before Heart of Magic), or
  - **[Magelight UI](https://www.nexusmods.com/skyrimspecialedition/mods/193303)** 1.7.1 or later.

  With both installed, Settings > UI Display > Panel Framework chooses (PrismaUI by default; after a restart).
  While another mod holds Magelight's screen the panel cannot open: Magelight takes no other page's key then, and an
  open from a script or Risa's menu shows a notice instead.

## Installation

### Using a Mod Manager (Recommended)
1. Download the latest release
2. Install through your mod manager (MO2, Vortex, etc.)
3. Ensure PrismaUI loads before Heart of Magic
4. Enable the mod, and enable `HeartOfMagic.esp` in the plugin list. It is a light (ESL-flagged) plugin: it takes
   no load order slot, needs only `Skyrim.esm`, and can go anywhere in the order. It holds one record: a copy, under a
   neutral name, of the base-game explosion Mysticism's screen shake uses, with Mysticism's values (see
   [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md)); without it the rest of the mod still runs
5. With Mysticism - A Magic Overhaul: also enable the optional Mysticism patch, `HeartOfMagic_Mysticism.esp` (the
   installer offers it when `MysticismMagic.esp` is active; a light plugin with one record, masters
   `MysticismMagic.esp` and `HeartOfMagic.esp`). Load it after `HeartOfMagic.esp` and after every other plugin that
   edits Mysticism's `MAG_ScreenShakeEffect` (Synthesis or sound patches, for example). Without it, Mysticism's
   master-level spells (Hysteria, Harmony, Fire Storm and others) freeze water when Frostwalker is installed

### Folder Structure
```
Data/
├── HeartOfMagic.esp      (light plugin, one record)
├── HeartOfMagic_Mysticism.esp   (optional, with Mysticism only: light plugin, one record)
├── Scripts/
│   └── *.pex             (SpellLearning, DEST/ISL handlers, BookXP)
├── SKSE/
│   └── Plugins/
│       ├── SpellLearning.dll
│       └── SpellLearning/
│           ├── config.json
│           └── presets/
│               ├── settings/     (DEFAULT.json, Easy.json, Hard.json)
│               └── scanner/      (DEFAULT.json)
└── PrismaUI/
    └── views/
        └── SpellLearning/
            └── SpellLearningPanel/
```

## Quick Start

1. Install Heart of Magic and PrismaUI via your mod manager
2. Launch the game and press **F8** (default hotkey) to open the UI
3. You'll land on the **Easy Mode** scanner page
4. Click **Scan** to detect all spells in your load order
5. Choose a preset (or use defaults) and click **Build Tree**
6. Switch to the **Spell Tree** tab to see your generated tree
7. In gameplay: find spell tomes for root spells to begin learning. Cast prerequisite spells to earn XP toward new ones

> The native C++ builder runs near-instantly, even with 1500+ spells.

## Settings & Customization

**Progression** - Learning mode (per-school or global), XP multiplier and per-source caps, tier XP requirements, early learning thresholds, self-cast requirements.

**Visual** - Theme selection, per-school color customization, node size scaling by tier, ghost node opacity and preview controls.

**Developer Mode** - Debug grid, tree rules, and output fields for modders.

## Troubleshooting

### Common Issues

| Problem | Fix |
|---------|-----|
| UI not opening | Ensure PrismaUI is installed and loading. Check SKSE logs. |
| DLL not loading | Verify `SpellLearning.dll` exists in `SKSE/Plugins/`. Check SKSE logs for errors. |
| Tree not generating | Make sure you scanned spells first. Check SKSE logs for errors. |
| Spells not appearing | Some NPC-only or duplicate spells are filtered. Check plugin whitelist/blacklist. |

## Documentation

- [MODULE_CONTRACTS.md](docs/MODULE_CONTRACTS.md) - How to create modules for Heart of Magic
- [TRANSLATING.md](docs/TRANSLATING.md) - Translation guide
- [PRESETS.md](docs/PRESETS.md) - Preset system documentation
- [ARCHITECTURE.md](docs/ARCHITECTURE.md) - Technical architecture overview
- [PLAN-PUBLIC-MODDER-API.md](docs/PLAN-PUBLIC-MODDER-API.md) - Public modder API reference

## Technical Details

- Pure DLL + UI mod. No ESP required. Save-safe to add and remove.
- SKSE plugin with Address Library support (SE 1.5.97, AE 1.6.x and AE 1.7.99 / 1.7.104; CommonLibSSE-NG v10.0.0)
- PrismaUI-powered web interface (CEF/Ultralight)
- FormID persistence survives load order changes (`plugin:localFormId` format)
- Performance-optimized for large load orders (tested with 1500+ spells)

## Building from Source

### Requirements
- Visual Studio 2022 (or 2026)
- CMake 3.21+
- [vcpkg](https://github.com/microsoft/vcpkg) with `VCPKG_ROOT` environment variable set

CommonLibSSE-NG is included as a git submodule - no separate installation needed.

### Build

```powershell
# Using the build script (recommended)
.\BuildRelease.ps1               # Default: Release-2022 preset
.\BuildRelease.ps1 -fresh        # Clean reconfigure + build
.\BuildRelease.ps1 -preset Release-2026  # VS 2026

# Or manually with CMake
cmake --preset Release-2022
cmake --build --preset Release-2022
```

This builds all three targets from a single super-build:
- `SpellLearning.dll` - Main plugin
- `DontEatSpellTomes.dll` - DEST compatibility shim
- `SL_BookXP.dll` - BookXP addon

Output is in `build/`.

### Project Structure

```
HeartOfMagic/
├── CMakeLists.txt              # Top-level super-build
├── CMakePresets.json            # Shared build presets
├── vcpkg.json                  # Shared dependencies
├── BuildRelease.ps1             # Build script
├── addons/designs/             # The design add-ons (Classic, ModernDark, Arcane, Chalkboard, NightGrimoire):
│                               #   Data layout, one archive each; the panel itself has Skald
├── plugins/
│   ├── cmake/                  # Shared CMake modules
│   │   ├── CompilerFlags.cmake   # MSVC optimization flags
│   │   └── commonlibsse.cmake    # CommonLibSSE-NG setup
│   ├── external/
│   │   └── commonlibsse-ng/    # Git submodule (built once)
│   ├── spelllearning/          # Main SpellLearning plugin
│   ├── compatibility/
│   │   └── DummyDEST/          # DEST compatibility shim
│   └── addons/
│       └── BookXP/             # BookXP addon plugin
```

## Credits

- **Dinkel Zombie** - [Heart of Magic](https://www.nexusmods.com/skyrimspecialedition/mods/171146), the mod this is rebuilt from
- **langfod** - the move from Python to native C++ and the thread-safety work in Heart of Magic
- Fonts in the design add-ons (Arcane, Night Grimoire, Chalkboard): SIL Open Font License 1.1 (Google Fonts, LXGW Xiaolai) and Hakgyoansim Bunpil (KERIS); licence texts ship beside them in `themes/`
- Panel icons (19): shapes from [game-icons.net](https://game-icons.net) by **Delapouite** and **Lorc**, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), redrawn as ink and chalk drawings for Heart of Magic (the Arcane, Night Grimoire and Chalkboard add-ons); Skald (built in) and the Classic and Modern Dark add-ons use recoloured line versions of the original shapes. `addons/designs/_package/game-icons-list.md` lists each icon's source (put into `THIRD-PARTY-NOTICES.md` and the add-ons' notices at build time)
- [SKSE Team](https://skse.silverlock.org/) for SKSE64
- [PrismaUI](https://www.nexusmods.com/skyrimspecialedition/mods/148718) developers
- [DEST](https://www.nexusmods.com/skyrimspecialedition/mods/43095) by Exit-9B - the spell tome hook is based on it (MIT)
- [Risa's All In One Menu](https://www.nexusmods.com/skyrimspecialedition/mods/183829) by **Risa** (risarei) - its integration header `plugins/RisaMenuIntegrationAPI.h`, copied unchanged (MIT)
- Optional ISL patch script: **Hackfield** - [Immersive Spell Learning - DESTified](https://www.nexusmods.com/skyrimspecialedition/mods/45514), its base script;
  **Ameisenfutter** - the original Immersive Spell Learning; **Parapets** - Don't Eat Spell Tomes;
  **GiraPomba** - [I Just Want to Sit Down and Read](https://www.nexusmods.com/skyrimspecialedition/mods/121282), the sit-down study animations.
  Gate to Sovngarde CE Bookworm trait support is compatibility code only (no GTS CE files are included)
- [CommonLibSSE-NG](https://github.com/alandtse/CommonLibVR) by alandtse

## License

- Heart of Magic Librarian's own source files: [MIT License](LICENSE).
- The built plugin DLLs statically link [CommonLibSSE-NG](https://github.com/alandtse/CommonLibVR) 10.0.0
  (GPL-3.0-or-later with the Modding Exception and the GPL-3.0 Linking Exception), so the DLLs are a
  GPL-3.0-or-later combined work. The release zip carries `THIRD-PARTY-NOTICES.md` (what is under which
  license, the other statically linked libraries, and where the Corresponding Source is: this repository at the
  release's tag, with the CommonLibSSE-NG submodule at `v10.0.0`) and the license texts in `licenses/`.
- Some parts come from others and keep their own licenses: the spell tome hook is based on Don't Eat Spell
  Tomes (MIT), the layout's sine/cosine/arctangent are fdlibm's as V8 carries them (fdlibm notice, BSD-3-Clause),
  the fonts are SIL OFL 1.1, `plugins/PrismaUI_API.h` is PrismaUI's API header, `plugins/RisaMenuIntegrationAPI.h`
  is Risa's All In One Menu's integration header (MIT), and the optional ISL patch
  script is based on Immersive Spell Learning - DESTified by Hackfield (with Sit Down and Read code by GiraPomba)
  and is not under this project's MIT license: it belongs to its original authors and is released as a modified
  patch as their Nexus permissions allow, with credit. Its Gate to Sovngarde CE support is compatibility code
  only; no GTS CE files are included.
  `THIRD-PARTY-NOTICES.md` in the release zip (`THIRD-PARTY-NOTICES.md.in` here) lists them with their notices.
