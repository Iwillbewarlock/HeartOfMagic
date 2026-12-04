# Tree Shape Guide (Heart of Magic Librarian 1.11.0)

In **Scan > Complex** mode, the **Tree shape** panel puts every layout setting in one place beside the live **Tree Growth Preview**. On wide panels (`880 px` and wider) the settings sit on the left and the preview stays visible on the right as you scroll; on narrower panels the preview pins to the top above the settings.

Every control shows a short before-and-after diagram in the help bar when you hover or focus it, a reset button (`↺`) back to the active preset, and a **changed** mark whenever a value differs from that preset.

---

## Quick Presets

Pick a preset at the top of **Tree shape** to set all layout options at once:

- **Standard** — Balanced 1.11.0 default: grows outward only, clean spacing (`550`), comfortable ring gap, low crossings without slowing down layout.
- **Compact** — Tighter tree (`500` size, denser rings) for smaller modlists or players who want all five schools closer to the centre.
- **Spread out** — Wider spacing (`675`) with **Avoid crossing branches** turned on for large spell modlists (`400+` spells) where clarity matters most.
- **Like 1.10** — Matches the classic 1.10.0 layout settings (`Grow outward only` off, size `400`, density `50`) for players who prefer the older look.

*(In **Flat** layout mode, Sun-only presets are hidden and **Standard** adjusts only the settings that apply to Flat mode.)*

---

## Layout Settings Explained

### Branch Rules
- **Grow outward only** (`On` / `Off`)
  Keeps branches moving away from the centre instead of looping back inward toward lower-tier spells. Disabled automatically in Flat mode or when **Growth direction** is set to **Inward**.
- **Avoid crossing branches** (`On` / `Off`)
  Picks free spots that cross fewer existing lines and runs an untangle pass afterward. Reduces overlapping lines noticeably, at the cost of taking several times longer to lay out large trees.

### Size and Spacing *(Sun mode)*
- **Tree size** (`400`–`700`)
  Overall scale of the ring grid. Larger numbers give every school more room and reduce crowded or overlapping branches.
- **Spell spacing** (`31`–`40`)
  Distance between neighbouring rings. Moving the slider to the **right** gives more room between spells. (Older saved configs above the safe range show a warning so you can drag the slider once to untangle them.)

### Layout and Starting Points *(Sun mode)*
- **Layout pattern** (`Rings`, `Even rings`, `Even spacing`, `Spiral`, `Grid`)
  The grid of spots spells are placed on:
  - *Rings / Even rings*: Classic concentric circles.
  - *Even spacing*: Equal-area placement so outer rings are not overly sparse.
  - *Spiral*: Golden-angle spiral for an organic star-chart look.
  - *Grid*: Square lattice (does not use *Spots per ring*).
- **Starting points per school** (`1`–`5`)
  How many separate roots each school begins growing from around the centre ring.
- **Pull starting points together** (`0%`–`100%`)
  Active only with `2` or more starting points. Higher values cluster a school's roots closer to the middle of its wedge; `0%` spreads them evenly across the wedge.
- **Growth direction** (`Outward` / `Inward`)
  *Outward* starts near the centre and grows to the rim; *Inward* starts at the outer rim and grows toward the centre.

### Grouping
- **Group similar spells** (`0.0`–`2.0`) *(requires **Build again**)*
  Higher values encourage spells with the same element or theme (fire, frost, restoration wards, summons) to stay on the same branch. Because grouping runs during tree construction, click **Build again** on the row (or **Build Tree**) to see the change.
- **Placement method** (`Simple`, `By theme`, `Thorough`)
  Controls how the layout picks a spot for each spell:
  - *Simple*: Fastest; places by tier and distance only.
  - *By theme*: Default; keeps spells of the same theme pointing in the same direction.
  - *Thorough*: Re-evaluates theme clusters for tighter grouping (slower on big modlists).

### Same Tree Again
- **Tree number** (`0` or any positive integer) *(requires **Build again**)*
  Random seed used when building the tree. Leave at `0` to generate a fresh tree each time, or type a number to reproduce the exact same tree on the same load order.

### More Settings *(collapsed by default)*
- **Density** (`0`–`100`)
  Controls how tightly spells pack near occupied spots. Values from `0` to `30` behave identically; values above `60` pack spells closer together and introduce more crossings.
- **Spots per ring** (`5`–`40`) *(Sun mode, unused by Grid)*
  How many candidate spots sit along each ring.

Remaining visual tweaks (`Ghost Opacity`, `Node Size`, `Radial Bias`, `Globe Mask`, `Dynamic Grid Expansion`, `Tier Placement Zones`) remain available under the collapsible **Classic Growth** bar directly below the live preview.

---

## Reading the Metrics and Room Bars

After the preview settles (or after you click **Apply Tree**), the metrics strip shows:

- **Badge (`Preview` vs `Saved tree`)** — *Preview* measures the live draft; *Saved tree* measures the final decluttered tree written to disk.
- **Placed** — How many spells placed cleanly (`placed / total`), plus any force-placed spells if a school ran short of grid spots.
- **Crossings** — Total intersecting branch lines (both within each school and across school borders). Lower is cleaner.
- **Inward** — Branches pointing back toward the centre (`n/a` in Flat or Inward mode).
- **Room per school** — Percentage of each school's grid wedge used by its spells. A bar turns amber above `50%` and warning colour near full — increase **Tree size** or **Spell spacing** (or enable **Dynamic Grid Expansion**) if a large school like Destruction runs tight.

---

## Sharing Your Layout (`HOM1|...` Share Codes)

Click **Share code** in the top-right corner of **Tree shape** to copy or import a compact code such as:

```text
HOM1|fwd=1;ac=0;gr=550;td=6;gt=naive;rp=1;rc=0;ig=0;sm=layered;sp=30;gd=20;tg=1;sd=0
```

- **Copy code** copies your current layout, grouping, and tree number settings.
- **Paste** / **Apply** validates every value safely (clamping out-of-range numbers and rejecting invalid tokens) and updates the live preview immediately.
- Note: Share codes share *layout settings* only — not your modlist or blacklist. Two players using the same load order and the same non-zero **Tree number** will get the same tree.
