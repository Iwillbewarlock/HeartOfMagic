/**
 * ClassicLayout — Grid-aware layout for Classic Growth mode.
 *
 * Positions NLP tree nodes ON actual grid dot positions from the Root Base
 * preview. Consumes gridPoints[] from TreePreview.getOutput() which contains
 * every rendered grid dot tagged with its school name.
 *
 * Algorithm:
 *   1. Filter gridPoints to this school's dots
 *   2. Build adjacency graph (8 nearest neighbors within distance threshold)
 *   3. Snap root to nearest grid dot to physical root position
 *   4. BFS: children placed at adjacent unoccupied grid dots, preferring
 *      the growth direction (outward/inward per root node's dir)
 *
 * Usage:
 *   var result = ClassicLayout.layoutAllSchools(treeData, baseData);
 *   // result.schools["Destruction"] => { nodes: [...], color: "#C85050" }
 *
 * Depends on: state.js (state.lastSpellData for spell lookups)
 */
var ClassicLayout = {

    _seed: 0,

    // A grid point added to make room must keep this far from every other point
    // of its school, so the spells placed on them can still be told apart and
    // clicked. The mod's own rule (GRID_CONFIG, the one the wheel layouts use)
    // sets the minimum node distance and the tier spacing from the same node
    // size, 0.7 x nodeSize each: nodes keep one tier apart. A step along a ring
    // is a chord, a little shorter than the tier spacing, so the rule is applied
    // with DENSIFY_TOLERANCE. No fixed floor: the Sun preview's tier density
    // makes the spacing as small as the player asks, and a floor above it would
    // leave no room anywhere. See _densifyGrid.
    DENSIFY_TOLERANCE: 0.9,
    DENSIFY_MAX_ROUNDS: 60,

    /** Score a candidate point loses per line its own line would cross (avoid crossing, second search); direction is +-1, a tier zone +-5 */
    CROSSING_COST: 20,

    // avoidCrossing's state for the school being laid out (_layoutOnGrid resets it)
    _lines: [],
    _placedById: {},
    _placedAt: {},
    _waitingFor: {},
    _forwardOnly: false,

    /** Minimum spacing between grid points added by _densifyGrid. */
    _densifyMinSpacing: function (tierSpacing) {
        var ratio = 1;
        if (typeof GRID_CONFIG !== 'undefined' && GRID_CONFIG.minNodeSpacingMultiplier && GRID_CONFIG.tierSpacingMultiplier) {
            ratio = GRID_CONFIG.minNodeSpacingMultiplier / GRID_CONFIG.tierSpacingMultiplier;
        }
        return tierSpacing * ratio * this.DENSIFY_TOLERANCE;
    },

    // ---- PUBLIC API ---------------------------------------------------------

    layoutAllSchools: function (treeData, baseData, layoutSettings) {
        var result = { schools: {} };
        if (!treeData || !treeData.schools || !baseData) return result;

        // A tree by Magicka cost: place spells by their tree tier (ClassicRadialOrder.treeLevels)
        this._treeLevels = typeof ClassicRadialOrder !== 'undefined' ? ClassicRadialOrder.treeLevels(treeData) : null;

        var ls = layoutSettings || {};
        var spread = ls.spread !== undefined ? ls.spread : 0;
        var radialBias = ls.radialBias !== undefined ? ls.radialBias : 50;

        // Spread → hard cap on how many occupied neighbors a candidate can have.
        // 0 = no limit (8), 100 = very strict (max 1 occupied neighbor)
        this._maxOccupiedNeighbors = Math.max(1, Math.round(8 - spread * 0.07));

        // Radial Bias → weight of radial outward bonus in scoring.
        // 0 = no radial preference, 100 = radial dominates direction score (~3x)
        // Direction score is ±1.0, so radialWeight of 3.0 at max fully overrides it.
        this._radialWeight = radialBias * 0.03;

        // Avoid crossing: a child's point is chosen so its line crosses no line already drawn (_findSlots)
        this._avoidCrossing = !!ls.avoidCrossing;

        // Spell Matching: 'simple' = no theme scoring, 'layered'/'smart' = theme-aware
        var matchMode = ls.spellMatching || 'layered';
        this._useThemeScoring = (matchMode === 'layered' || matchMode === 'smart');
        this._smartThemes = (matchMode === 'smart');

        // Dynamic grid expansion: expand grid when a school runs out of placement space
        this._dynamicGridExpansion = ls.dynamicGridExpansion !== false;

        var mode = baseData.mode || 'sun';
        // Forward only: not for flat (no centre) nor for inward growth (the root ring grows toward the centre)
        var inwardGrowth = mode === 'sun' && typeof TreePreviewSun !== 'undefined' && !!TreePreviewSun.settings.invertGrowth;
        this._forwardOnly = ls.forwardOnly !== false && mode !== 'flat' && !inwardGrowth;
        var grid = baseData.grid;
        var baseSchools = baseData.schools || [];
        var rootNodes = baseData.rootNodes || [];
        var allGridPoints = baseData.gridPoints || [];
        var tierSpacing = grid.tierSpacing || 30;

        // Tier zone config for two-pass layout
        var tierZones = ls.tierZones || null;
        var estimatedMaxDepth = 0;
        if (tierZones) {
            estimatedMaxDepth = this._estimateMaxDepth(treeData);
        }
        this._tierZones = tierZones;
        this._estimatedMaxDepth = estimatedMaxDepth;
        this._centerMask = ls.centerMask !== undefined ? ls.centerMask : 0;

        // Globe offset for mask — read from CORE panel (independent of loaded tree)
        var globeOff = (typeof TreeCore !== 'undefined' && TreeCore.getOutput)
            ? TreeCore.getOutput() : { x: 0, y: 0 };
        this._globeX = globeOff.x;
        this._globeY = globeOff.y;

        console.log('[ClassicLayout] mode=' + mode + ' baseSchools=' + baseSchools.length +
            ' rootNodes=' + rootNodes.length + ' gridPoints=' + allGridPoints.length +
            ' maxOccNeighbors=' + this._maxOccupiedNeighbors + ' radialW=' + this._radialWeight.toFixed(2) +
            ' tierZones=' + (tierZones ? 'yes' : 'no') + ' estMaxDepth=' + estimatedMaxDepth);
        if (tierZones) {
            for (var tzKey in tierZones) {
                if (tierZones.hasOwnProperty(tzKey)) {
                    console.log('[ClassicLayout]   ' + tzKey + ': ' + tierZones[tzKey].min + '%-' + tierZones[tzKey].max + '%');
                }
            }
        }

        // Debug: show grid point distribution per ring (first school)
        if (allGridPoints.length > 0) {
            var ringCounts = {};
            for (var dbi = 0; dbi < Math.min(allGridPoints.length, 5000); dbi++) {
                var dbp = allGridPoints[dbi];
                var dbr = Math.round(Math.sqrt(dbp.x * dbp.x + dbp.y * dbp.y));
                ringCounts[dbr] = (ringCounts[dbr] || 0) + 1;
            }
            var ringKeys = Object.keys(ringCounts).sort(function(a, b) { return Number(a) - Number(b); });
            var sample = ringKeys.slice(0, 8).map(function(k) { return 'r' + k + ':' + ringCounts[k]; });
            console.log('[ClassicLayout] Grid points per ring (first 8): ' + sample.join(', '));
        }

        var ringRadius = grid.ringRadius || ((grid.ringTier || 3) * tierSpacing);

        // ---- Pre-compute per-school data (grid points, info, roots) ----
        var schoolDataList = [];
        for (var schoolName in treeData.schools) {
            if (!treeData.schools.hasOwnProperty(schoolName)) continue;

            var schoolTree = treeData.schools[schoolName];
            var schoolInfo = null;
            for (var si = 0; si < baseSchools.length; si++) {
                if (baseSchools[si].name === schoolName) { schoolInfo = baseSchools[si]; break; }
            }
            if (!schoolInfo) {
                console.warn('[ClassicLayout] No baseSchool match for "' + schoolName + '"');
                continue;
            }

            var schoolRoots = [];
            for (var ri = 0; ri < rootNodes.length; ri++) {
                if (rootNodes[ri].school === schoolName) schoolRoots.push(rootNodes[ri]);
            }
            if (schoolRoots.length === 0) {
                console.warn('[ClassicLayout] No rootNodes for "' + schoolName + '"');
                continue;
            }

            // Filter grid points belonging to this school
            var schoolGridPts = [];
            if (mode === 'flat') {
                for (var gpi = 0; gpi < allGridPoints.length; gpi++) {
                    if (allGridPoints[gpi].school === schoolName) {
                        schoolGridPts.push(allGridPoints[gpi]);
                    }
                }
            } else {
                var growsOutward = this._isOutward(schoolRoots[0]);
                var minLayoutR;
                if (growsOutward) {
                    minLayoutR = ringRadius - tierSpacing;
                } else {
                    minLayoutR = tierSpacing;
                }
                for (var gpi2 = 0; gpi2 < allGridPoints.length; gpi2++) {
                    var gp = allGridPoints[gpi2];
                    if (gp.school !== schoolName) continue;
                    var gpR = Math.sqrt(gp.x * gp.x + gp.y * gp.y);
                    if (gpR >= minLayoutR) {
                        schoolGridPts.push(gp);
                    }
                }
            }

            schoolDataList.push({
                name: schoolName,
                tree: schoolTree,
                info: schoolInfo,
                roots: schoolRoots,
                gridPts: schoolGridPts
            });
        }

        // ---- Pass 1: Layout WITHOUT tier zones to measure per-school tree height ----
        var schoolHeights = {}; // schoolName -> max radius of placed nodes
        if (tierZones) {
            this._tierZones = null; // disable tier zones for pass 1
            this._simulatedMaxRadius = 0;
            for (var p1i = 0; p1i < schoolDataList.length; p1i++) {
                var sd1 = schoolDataList[p1i];
                this._seed = this._hashString(sd1.name);
                var pass1Nodes = this._layoutOnGrid(
                    sd1.tree, sd1.info, sd1.roots, grid, sd1.gridPts, mode
                );
                var schoolMaxR = 0;
                for (var p1n = 0; p1n < pass1Nodes.length; p1n++) {
                    var p1r = Math.sqrt(pass1Nodes[p1n].x * pass1Nodes[p1n].x +
                                        pass1Nodes[p1n].y * pass1Nodes[p1n].y);
                    if (p1r > schoolMaxR) schoolMaxR = p1r;
                }
                schoolHeights[sd1.name] = schoolMaxR;
                console.log('[ClassicLayout] Pass 1: ' + sd1.name + ' tree height radius = ' + schoolMaxR.toFixed(1));
            }
            this._tierZones = tierZones; // re-enable for pass 2
        }

        // ---- Pass 2 (or only pass): Layout with tier zones using per-school height ----
        var globalMaxGridR = 0;
        var finalStats = {
            flat: mode === 'flat',
            inwardMode: false,
            schools: {}
        };
        for (var p2i = 0; p2i < schoolDataList.length; p2i++) {
            var sd2 = schoolDataList[p2i];
            // Set per-school simulated max radius for tier zone scoring
            this._simulatedMaxRadius = schoolHeights[sd2.name] || 0;
            this._seed = this._hashString(sd2.name);
            this._lastSchoolStats = null;
            var positioned = this._layoutOnGrid(
                sd2.tree, sd2.info, sd2.roots, grid, sd2.gridPts, mode
            );
            var schoolStats = this._lastSchoolStats || {
                target: sd2.tree && sd2.tree.nodes ? sd2.tree.nodes.length : 0,
                placed: positioned.length,
                availableGridPoints: sd2.gridPts.length,
                addedGridPoints: 0,
                forcePlaced: 0,
                inwardMode: mode !== 'flat' && sd2.roots.length > 0 && !this._isOutward(sd2.roots[0])
            };
            if (schoolStats.inwardMode) finalStats.inwardMode = true;
            finalStats.schools[sd2.name] = schoolStats;
            // Nearby spells trade places: higher tier, then dearer, farther out (ClassicRadialOrder)
            if (typeof ClassicRadialOrder !== 'undefined') {
                var spellMap2 = this._spellMap || {};
                var trades = ClassicRadialOrder.apply(positioned,
                    function (id) { return spellMap2[id] || null; }, grid.tierSpacing || grid.spacing || 30,
                    { forwardOnly: this._forwardOnly, center: { x: this._globeX || 0, y: this._globeY || 0 } });
                console.log('[ClassicLayout] ' + sd2.name + ': ' + trades + ' radial order trades');
                if (ls.avoidCrossing) {
                    var un = ClassicRadialOrder.untangle(positioned, grid.tierSpacing || grid.spacing || 30, {
                        forwardOnly: this._forwardOnly, keepOrder: ls.untangleKeepOrder !== false && mode !== 'flat',
                        center: { x: this._globeX || 0, y: this._globeY || 0 },
                        spellOf: function (id) { return spellMap2[id] || null; } });
                    console.log('[ClassicLayout] ' + sd2.name + ': untangled ' + un.before + ' -> ' + un.after + ' crossings in ' + un.trades + ' trades');
                }
            }
            result.schools[sd2.name] = {
                nodes: positioned,
                forwardOnly: this._forwardOnly,
                color: sd2.info.color || '#888888',
                treeMaxRadius: schoolHeights[sd2.name] || this._maxGridRadius
            };
            if (this._maxGridRadius > globalMaxGridR) globalMaxGridR = this._maxGridRadius;
            console.log('[ClassicLayout] ' + sd2.name + ': ' + positioned.length +
                ' nodes on ' + sd2.gridPts.length + ' grid points');
        }

        // Store zone info, globe center, and final-pass placement stats for summary & room bars
        result.zoneInfo = {
            ringRadius: ringRadius,
            maxGridRadius: globalMaxGridR
        };
        result.globe = {
            x: this._globeX || 0,
            y: this._globeY || 0
        };
        result.stats = finalStats;

        return result;
    },

    // ---- GRID-AWARE LAYOUT --------------------------------------------------

    /**
     * Place tree nodes on actual grid dot positions using adjacency BFS.
     * Works for both SUN and FLAT modes since gridPoints are already in
     * world-space coordinates relative to center.
     */
    _layoutOnGrid: function (schoolTree, schoolInfo, schoolRoots, grid, schoolGridPts, mode) {
        // Use appropriate spacing for adjacency: tierSpacing for SUN, grid.spacing for FLAT
        var tierSpacing = grid.tierSpacing || grid.spacing || 30;
        var ringRadius = grid.ringRadius || ((grid.ringTier || 3) * tierSpacing);
        var isFlat = (mode === 'flat');

        // Center mask: non-root nodes cannot be placed inside this radius
        var centerMaskR = (this._centerMask || 0) * tierSpacing;
        var centerMaskR2 = centerMaskR * centerMaskR;
        var inwardMode = !isFlat && schoolRoots && schoolRoots.length > 0 && !this._isOutward(schoolRoots[0]);
        var nodeCount = schoolTree.nodes ? schoolTree.nodes.length : 0;

        if (!schoolGridPts || schoolGridPts.length === 0) {
            console.warn('[ClassicLayout] No grid points for school');
            this._lastSchoolStats = {
                target: nodeCount,
                placed: 0,
                availableGridPoints: 0,
                addedGridPoints: 0,
                forcePlaced: 0,
                inwardMode: inwardMode
            };
            return [];
        }

        // Count usable pre-expansion grid points (outside center mask, plus root spots)
        var initialGridPtsCount = schoolGridPts.length;
        var initialUsablePts = 0;
        var gx0 = this._globeX || 0;
        var gy0 = this._globeY || 0;
        for (var ugi = 0; ugi < schoolGridPts.length; ugi++) {
            var ugp = schoolGridPts[ugi];
            if (centerMaskR2 > 0 && !isFlat) {
                var udx = ugp.x - gx0;
                var udy = ugp.y - gy0;
                if (udx * udx + udy * udy < centerMaskR2) continue;
            }
            initialUsablePts++;
        }
        initialUsablePts = Math.max(initialUsablePts, schoolRoots ? schoolRoots.length : 0);

        // Count tree nodes to check if grid has enough capacity
        var deficit = nodeCount - schoolGridPts.length;
        // Also check grid depth: estimate tiers needed and ensure grid extends far enough
        if (nodeCount > 0) {
            var estimatedTiers = Math.ceil(Math.sqrt(nodeCount)) + 5;
            var neededRadius = ringRadius + tierSpacing * estimatedTiers;
            var currentMaxR = 0;
            for (var cri = 0; cri < schoolGridPts.length; cri++) {
                var crp = schoolGridPts[cri];
                var crr = Math.sqrt(crp.x * crp.x + crp.y * crp.y);
                if (crr > currentMaxR) currentMaxR = crr;
            }
            if (currentMaxR < neededRadius) {
                var depthDeficit = Math.ceil((neededRadius - currentMaxR) / tierSpacing) * 4;
                deficit = Math.max(deficit, depthDeficit);
            }
        }
        if (deficit > 0) {
            console.log('[ClassicLayout] Grid deficit: ' + nodeCount + ' nodes vs ' +
                schoolGridPts.length + ' points, expanding by ' + deficit);
            schoolGridPts = this._densifyGrid(schoolGridPts, deficit, tierSpacing, mode,
                schoolRoots.length > 0 ? schoolRoots[0].dir : undefined);
        }

        // Compute max grid radius for radius-based tier zone scoring
        this._ringRadius = ringRadius;
        var schoolMaxR = 0;
        for (var mri = 0; mri < schoolGridPts.length; mri++) {
            var mrp = schoolGridPts[mri];
            var mrr = Math.sqrt(mrp.x * mrp.x + mrp.y * mrp.y);
            if (mrr > schoolMaxR) schoolMaxR = mrr;
        }
        this._maxGridRadius = schoolMaxR;

        // 1. Build adjacency graph from the actual grid points
        var gridGraph = this._buildGridGraph(schoolGridPts, tierSpacing);

        var nodeLookup = this._buildNodeLookup(schoolTree.nodes);
        this._currentNodeLookup = nodeLookup;
        var rootFormId = schoolTree.root;
        if (!nodeLookup[rootFormId]) return [];

        // Smart mode: dynamically discover themes and override nodeLookup
        if (this._smartThemes && typeof ClassicThemeEngine !== 'undefined') {
            var smartSpells = this._getSpellData();
            var refined = ClassicThemeEngine.discoverAndAssign(schoolTree.nodes, smartSpells);
            for (var rfId in refined) {
                if (refined.hasOwnProperty(rfId) && nodeLookup[rfId]) {
                    nodeLookup[rfId].theme = refined[rfId];
                }
            }
        }

        // Sanitize tree: rescue orphans, cap fan-out
        this._sanitizeTree(nodeLookup, rootFormId);

        // Compute theme angular sectors for this school (layered/smart mode only)
        this._currentThemeSectors = null;
        if (this._useThemeScoring) {
            var growAngleDir = schoolRoots.length > 0
                ? { x: Math.cos(schoolRoots[0].dir || 0), y: Math.sin(schoolRoots[0].dir || 0) }
                : { x: 1, y: 0 };
            this._currentThemeSectors = this._computeThemeSectors(
                schoolTree.nodes, growAngleDir.x, growAngleDir.y
            );
        }

        var rootNode = nodeLookup[rootFormId];
        var rootChildren = rootNode.children || [];
        var groups = this._buildGroups(rootFormId, rootChildren, schoolRoots, nodeLookup);

        var positioned = [];
        // This school's lines so far (_notePlaced), x1,y1,x2,y2 flat, and its placed spells
        this._lines = [];
        this._placedById = {};
        this._placedAt = {};
        this._waitingFor = {};
        var placed = {};    // formId -> true (tree nodes already positioned)
        var occupied = {};  // grid point index -> true
        var queued = {};    // formId -> true (in BFS queue, prevents double-assign)
        var spells = this._getSpellData();
        // Build spell lookup map for O(1) access instead of O(N) linear scan
        var spellMap = {};
        if (spells) {
            for (var smi = 0; smi < spells.length; smi++) {
                if (spells[smi].formId) spellMap[spells[smi].formId] = spells[smi];
            }
        }
        this._spellMap = this._treeLevels ? ClassicRadialOrder.withLevels(spellMap, this._treeLevels) : spellMap;
        var deferredNodes = []; // shared across phases 1-3

        // ==== Phase 1: Seed ALL physical roots before any BFS ====
        // Pre-queue seeds across all groups so no group steals another's seeds.
        // Seeds whose tier zone doesn't include root depth (0%) are deferred.
        var groupQueues = [];
        var groupDirs = [];
        var groupMinR2s = [];

        for (var gi = 0; gi < groups.length; gi++) {
            var group = groups[gi];
            var physRoot = group.physicalRoot;
            var growDirX = Math.cos(physRoot.dir || 0);
            var growDirY = Math.sin(physRoot.dir || 0);

            var minR2 = 0;
            if (!isFlat && this._isOutward(physRoot)) {
                var minR = ringRadius - tierSpacing * 0.5;
                minR2 = minR * minR;
            }

            groupDirs.push({ x: growDirX, y: growDirY });
            groupMinR2s.push(minR2);

            // Skip empty groups (more physical roots than children)
            if (group.seedIds.length === 0) {
                groupQueues.push([]);
                continue;
            }

            var rootIdx = this._snapToNearest(gridGraph.points, physRoot.x, physRoot.y);
            if (rootIdx < 0) {
                groupQueues.push([]);
                continue;
            }

            // Filter seeds: non-root seeds whose tier zone doesn't include
            // this position are deferred. Uses simulated max radius from pass 1.
            var groupRootId = group.seedIds[0];
            var validSeeds = [groupRootId]; // first seed always placed (group root)

            // Compute seed position's radial % using pass 1 simulated height
            var seedR = Math.sqrt(physRoot.x * physRoot.x + physRoot.y * physRoot.y);
            var sfRingR = this._ringRadius || 0;
            var sfSimMax = this._simulatedMaxRadius || this._maxGridRadius || 1;
            var sfGrowR = sfSimMax - sfRingR;
            var seedPct = sfGrowR > 1 ? ((seedR - sfRingR) / sfGrowR) * 100 : 0;
            if (seedPct < 0) seedPct = 0;

            for (var sf = 1; sf < group.seedIds.length; sf++) {
                var sfId = group.seedIds[sf];
                var sfSpell = this._findSpell(sfId, spells);
                var sfLevel = sfSpell ? sfSpell.skillLevel : '';
                var sfZone = this._tierZones ? this._tierZones[sfLevel] : null;
                var sfNodeInfo = nodeLookup[sfId];
                var sfTheme = sfNodeInfo ? sfNodeInfo.theme : null;
                if (sfZone && (seedPct < sfZone.min - 5 || seedPct > sfZone.max + 5)) {
                    // Seed position outside this tier's zone — defer
                    deferredNodes.push({
                        formId: sfId,
                        originalParent: groupRootId,
                        skillLevel: sfLevel,
                        theme: sfTheme,
                        groupIdx: gi
                    });
                    queued[sfId] = true;
                } else {
                    validSeeds.push(sfId);
                }
            }

            // Reserve grid positions for valid seeds only
            var seedPositions = [rootIdx];
            occupied[rootIdx] = true;
            if (validSeeds.length > 1) {
                var seedNodeInfo = nodeLookup[groupRootId];
                var seedTheme = seedNodeInfo ? seedNodeInfo.theme : null;
                var extraSlots = this._findSlots(
                    gridGraph, occupied, rootIdx,
                    validSeeds.length - 1, growDirX, growDirY, minR2,
                    null, 0, seedTheme
                );
                for (var es = 0; es < extraSlots.length; es++) {
                    seedPositions.push(extraSlots[es]);
                    occupied[extraSlots[es]] = true;
                }
            }

            // Queue valid seeds — first seed is independent root,
            // additional seeds parent to the group's first seed.
            var gQueue = [];
            for (var si = 0; si < validSeeds.length; si++) {
                var sid = validSeeds[si];
                if (placed[sid] || queued[sid]) continue;
                if (si >= seedPositions.length) break;

                var seedX, seedY;
                if (si === 0) {
                    seedX = physRoot.x;
                    seedY = physRoot.y;
                } else {
                    var seedPt = gridGraph.points[seedPositions[si]];
                    seedX = seedPt.x;
                    seedY = seedPt.y;
                }
                queued[sid] = true;
                gQueue.push({
                    formId: sid,
                    parentFormId: si === 0 ? null : groupRootId,
                    gridIdx: seedPositions[si],
                    x: seedX,
                    y: seedY,
                    depth: si === 0 ? 0 : 1
                });
            }
            groupQueues.push(gQueue);
        }

        console.log('[ClassicLayout] Phase 1 complete: ' + groupQueues.length +
            ' root groups, seeds queued: ' + Object.keys(queued).length);

        // ==== Phase 2: Wave-based fair BFS across all roots ====
        // Each wave: collect ALL frontier nodes from ALL groups, shuffle
        // randomly, process each one. Children spawned this wave form the
        // NEXT wave. This ensures every root tree grows at the same rate.

        // Build first wave from all group seed queues
        var currentWave = [];
        for (var gi2 = 0; gi2 < groupQueues.length; gi2++) {
            var gq = groupQueues[gi2];
            for (var qi = 0; qi < gq.length; qi++) {
                gq[qi].groupIdx = gi2;
                currentWave.push(gq[qi]);
            }
        }

        var waveNum = 0;
        while (currentWave.length > 0) {
            // Shuffle this wave so no group consistently goes first
            this._shuffleArray(currentWave);

            var nextWave = [];
            for (var wi = 0; wi < currentWave.length; wi++) {
                var cur = currentWave[wi];
                if (placed[cur.formId]) continue;
                placed[cur.formId] = true;

                var curNode = nodeLookup[cur.formId];
                if (!curNode) continue;

                var spellInfo = this._findSpell(cur.formId, spells);
                positioned.push({
                    formId: cur.formId,
                    x: cur.x,
                    y: cur.y,
                    parentFormId: cur.parentFormId,
                    tier: curNode.tier || 0,
                    skillLevel: spellInfo ? spellInfo.skillLevel : '',
                    theme: curNode.theme || '',
                    name: spellInfo ? spellInfo.name : cur.formId,
                    isRoot: cur.parentFormId === null,
                    gridIdx: cur.gridIdx
                });
                this._notePlaced(positioned[positioned.length - 1]);

                // Collect children for NEXT wave (not current)
                var children = curNode.children || [];
                if (children.length === 0) continue;

                // Sort children by tier: Novice first → Master last
                if (children.length > 1 && this._tierZones) {
                    var tierOrd = { 'Novice': 0, 'Apprentice': 1, 'Adept': 2, 'Expert': 3, 'Master': 4 };
                    var sortSelf = this;
                    children = children.slice();
                    children.sort(function (a, b) {
                        var sa = sortSelf._findSpell(a, spells);
                        var sb = sortSelf._findSpell(b, spells);
                        var ta = sa ? (tierOrd[sa.skillLevel] || 0) : 0;
                        var tb = sb ? (tierOrd[sb.skillLevel] || 0) : 0;
                        return ta - tb;
                    });
                }

                var curGI = cur.groupIdx;
                var gDir = groupDirs[curGI];
                var gMinR2 = groupMinR2s[curGI];
                var childMinR2 = Math.max(gMinR2, centerMaskR2);

                // Compute parent's radial position for deferral check
                var curR = Math.sqrt(cur.x * cur.x + cur.y * cur.y);
                var dRingR = this._ringRadius || 0;
                var dSimMax = this._simulatedMaxRadius || this._maxGridRadius || 1;
                var dGrowR = dSimMax - dRingR;
                var curPct = dGrowR > 1 ? ((curR - dRingR) / dGrowR) * 100 : 50;

                for (var ci2 = 0; ci2 < children.length; ci2++) {
                    var childId = children[ci2];
                    if (placed[childId] || queued[childId]) continue;

                    var childSpell = this._findSpell(childId, spells);
                    var childLevel = childSpell ? childSpell.skillLevel : '';
                    var childNodeInfo = nodeLookup[childId];
                    var childTheme = childNodeInfo ? childNodeInfo.theme : null;

                    // Defer children whose tier zone starts well beyond parent's radius
                    var childZone = this._tierZones ? this._tierZones[childLevel] : null;
                    if (childZone && curPct < childZone.min - 10) {
                        deferredNodes.push({
                            formId: childId,
                            originalParent: cur.formId,
                            skillLevel: childLevel,
                            theme: childTheme,
                            groupIdx: curGI
                        });
                        queued[childId] = true;
                        continue;
                    }

                    var childSlots = this._findSlots(
                        gridGraph, occupied, cur.gridIdx,
                        1, gDir.x, gDir.y, childMinR2,
                        childLevel, cur.depth + 1, childTheme
                    );
                    if (childSlots.length === 0) {
                        // Defer instead of silently dropping
                        deferredNodes.push({
                            formId: childId,
                            originalParent: cur.formId,
                            skillLevel: childLevel,
                            theme: childTheme,
                            groupIdx: curGI
                        });
                        queued[childId] = true;
                        continue;
                    }

                    var gIdx = childSlots[0];
                    occupied[gIdx] = true;
                    queued[childId] = true;

                    var slotPt = gridGraph.points[gIdx];
                    nextWave.push({
                        formId: childId,
                        parentFormId: cur.formId,
                        gridIdx: gIdx,
                        x: slotPt.x,
                        y: slotPt.y,
                        depth: cur.depth + 1,
                        groupIdx: curGI
                    });
                }
            }

            waveNum++;
            currentWave = nextWave;
        }

        console.log('[ClassicLayout] Phase 2 complete: ' + waveNum + ' waves, ' +
            positioned.length + ' nodes placed');

        // Build parent-child count for fan-out cap enforcement across phases 3-4
        var FAN_OUT_CAP = 5;
        var parentChildCount = {};
        for (var pcci = 0; pcci < positioned.length; pcci++) {
            var pccParent = positioned[pcci].parentFormId;
            if (pccParent) {
                parentChildCount[pccParent] = (parentChildCount[pccParent] || 0) + 1;
            }
        }

        // ==== Phase 3: Place deferred nodes ====
        // Nodes deferred from Phase 2: tier zone mismatch OR no adjacent slots.
        // Try to attach to placed nodes, preferring tier zone radius when available.
        if (deferredNodes.length > 0) {
            console.log('[ClassicLayout] Deferred nodes: ' + deferredNodes.length);

            var dfRingR = this._ringRadius || 0;
            var dfSimMax = this._simulatedMaxRadius || this._maxGridRadius || 1;
            var dfGrowR = dfSimMax - dfRingR;

            var dfQueue = deferredNodes;
            var maxPasses = 30;
            for (var dfPass = 0; dfPass < maxPasses && dfQueue.length > 0; dfPass++) {
                var dfRemaining = [];
                var dfPlaced = 0;

                var dfTierOrd = { 'Novice': 0, 'Apprentice': 1, 'Adept': 2, 'Expert': 3, 'Master': 4 };
                dfQueue.sort(function (a, b) {
                    return (dfTierOrd[a.skillLevel] || 0) - (dfTierOrd[b.skillLevel] || 0);
                });

                for (var di = 0; di < dfQueue.length; di++) {
                    var def = dfQueue[di];
                    if (placed[def.formId]) continue;

                    var defZone = this._tierZones ? this._tierZones[def.skillLevel] : null;

                    // Find best attach point among placed nodes
                    var bestAttachGridIdx = -1;
                    var bestAttachFormId = null;
                    var bestScore = -Infinity;

                    for (var pi = 0; pi < positioned.length; pi++) {
                        var pn = positioned[pi];
                        if (pn.gridIdx === undefined) continue;

                        var pAdj = gridGraph.adj[pn.gridIdx] || [];
                        var hasOpen = false;
                        for (var ai = 0; ai < pAdj.length; ai++) {
                            if (!occupied[pAdj[ai]]) { hasOpen = true; break; }
                        }
                        if (!hasOpen) continue;

                        var dfScore = 0;

                        // Prefer original parent if placed
                        if (pn.formId === def.originalParent) {
                            dfScore += 200;
                        }

                        // Tier zone preference (soft, not hard filter)
                        if (defZone) {
                            var pnR = Math.sqrt(pn.x * pn.x + pn.y * pn.y);
                            var pnPct = dfGrowR > 1 ? ((pnR - dfRingR) / dfGrowR) * 100 : 50;
                            if (pnPct >= defZone.min - 15 && pnPct <= defZone.max + 15) {
                                var dfZoneMid = (defZone.min + defZone.max) / 2;
                                dfScore += 50 - Math.abs(pnPct - dfZoneMid) * 0.5;
                            }
                        }

                        // Theme affinity: strong preference for same-theme parent (layered mode)
                        var defTheme = def.theme || null;
                        if (this._useThemeScoring && defTheme && defTheme !== '_none') {
                            var pnNodeInfo = nodeLookup[pn.formId];
                            var pnTheme = pnNodeInfo ? pnNodeInfo.theme : null;
                            if (pnTheme === defTheme) {
                                dfScore += 150;
                            } else if (pnTheme && pnTheme !== '_none') {
                                dfScore -= 30;
                            }
                        }

                        // Tier ordering: parent should be at lower or equal tier
                        var dfTierOrdMap = { 'Novice': 1, 'Apprentice': 2, 'Adept': 3, 'Expert': 4, 'Master': 5 };
                        var defTierVal = dfTierOrdMap[def.skillLevel] || 3;
                        var pnTierVal = dfTierOrdMap[pn.skillLevel] || 3;
                        if (pnTierVal > defTierVal) {
                            // Parent tier higher than child — wrong direction
                            dfScore -= 300;
                        } else if (pnTierVal === defTierVal - 1) {
                            // Ideal: immediate predecessor tier
                            dfScore += 30;
                        }
                        if (this._costsMore(pn.formId, def.formId)) dfScore -= this.DEARER_PARENT_PENALTY;

                        // Fan-out cap: strongly discourage parents already at limit
                        var pnCC = parentChildCount[pn.formId] || 0;
                        if (pnCC >= FAN_OUT_CAP) {
                            dfScore -= 500;
                        }

                        if (dfScore > bestScore) {
                            bestScore = dfScore;
                            bestAttachGridIdx = pn.gridIdx;
                            bestAttachFormId = pn.formId;
                        }
                    }

                    if (bestAttachGridIdx < 0) { dfRemaining.push(def); continue; }

                    var dfDir = groupDirs[def.groupIdx] || groupDirs[0];
                    var dfMinR2 = groupMinR2s[def.groupIdx] || 0;
                    var dfChildMinR2 = Math.max(dfMinR2, centerMaskR2);

                    var dfSlots = this._findSlots(
                        gridGraph, occupied, bestAttachGridIdx,
                        1, dfDir.x, dfDir.y, dfChildMinR2,
                        def.skillLevel, 0, def.theme
                    );
                    if (dfSlots.length === 0) { dfRemaining.push(def); continue; }

                    var dfIdx = dfSlots[0];
                    occupied[dfIdx] = true;
                    placed[def.formId] = true;
                    dfPlaced++;

                    var dfPt = gridGraph.points[dfIdx];
                    var dfSpell = this._findSpell(def.formId, spells);
                    var dfNodeInfo = nodeLookup[def.formId];
                    positioned.push({
                        formId: def.formId,
                        x: dfPt.x,
                        y: dfPt.y,
                        parentFormId: bestAttachFormId,
                        tier: 0,
                        skillLevel: dfSpell ? dfSpell.skillLevel : def.skillLevel,
                        theme: dfNodeInfo ? dfNodeInfo.theme : (def.theme || ''),
                        name: dfSpell ? dfSpell.name : def.formId,
                        isRoot: false,
                        gridIdx: dfIdx
                    });
                    this._notePlaced(positioned[positioned.length - 1]);
                    parentChildCount[bestAttachFormId] = (parentChildCount[bestAttachFormId] || 0) + 1;

                    // Enqueue children
                    if (dfNodeInfo && dfNodeInfo.children) {
                        for (var dci = 0; dci < dfNodeInfo.children.length; dci++) {
                            var dcId = dfNodeInfo.children[dci];
                            if (placed[dcId] || queued[dcId]) continue;
                            var dcSpell = this._findSpell(dcId, spells);
                            var dcLevel = dcSpell ? dcSpell.skillLevel : '';
                            var dcNodeInfo = nodeLookup[dcId];
                            var dcTheme = dcNodeInfo ? dcNodeInfo.theme : null;
                            dfRemaining.push({
                                formId: dcId,
                                originalParent: def.formId,
                                skillLevel: dcLevel,
                                theme: dcTheme,
                                groupIdx: def.groupIdx
                            });
                            queued[dcId] = true;
                        }
                    }
                }

                dfQueue = dfRemaining;
                if (dfPlaced === 0) break;
            }

            console.log('[ClassicLayout] Deferred placement done, remaining: ' + dfQueue.length);
        }

        // ==== Phase 4: Force-place any remaining unplaced nodes ====
        // Find ALL tree nodes not yet placed and put them at nearest open grid point.
        var allNodeIds = Object.keys(nodeLookup);
        var unplacedIds = [];
        for (var ui = 0; ui < allNodeIds.length; ui++) {
            if (!placed[allNodeIds[ui]]) {
                unplacedIds.push(allNodeIds[ui]);
            }
        }

        if (unplacedIds.length > 0) {
            console.log('[ClassicLayout] Phase 4: force-placing ' + unplacedIds.length + ' remaining nodes');

            // Build list of open grid point indices
            var openGridPts = [];
            for (var ogi = 0; ogi < gridGraph.points.length; ogi++) {
                if (!occupied[ogi]) openGridPts.push(ogi);
            }

            // Sort unplaced by tier (Novice first)
            var p4TierOrd = { 'Novice': 0, 'Apprentice': 1, 'Adept': 2, 'Expert': 3, 'Master': 4 };
            unplacedIds.sort(function (a, b) {
                var sa = nodeLookup[a], sb = nodeLookup[b];
                var la = sa ? (p4TierOrd[sa.skillLevel] || 3) : 3;
                var lb = sb ? (p4TierOrd[sb.skillLevel] || 3) : 3;
                return la - lb;
            });

            var expansionAttempts = 0;

            // For each unplaced node, find nearest open grid point to any placed neighbor
            for (var fp = 0; fp < unplacedIds.length && openGridPts.length > 0; fp++) {
                var fpId = unplacedIds[fp];
                if (placed[fpId]) continue;

                // Find best placed node to attach near, scoring by parent match + theme
                var fpNode = nodeLookup[fpId];
                var fpParentId = fpNode && fpNode.prerequisites ? fpNode.prerequisites[0] : null;
                var fpTheme = fpNode ? fpNode.theme : null;
                var nearGridIdx = -1;

                var fpBestScore = -Infinity;
                var fpBestGridIdx = -1;
                var fpBestParent = fpParentId;
                for (var fpi = 0; fpi < positioned.length; fpi++) {
                    var fpCandidate = positioned[fpi];
                    if (fpCandidate.gridIdx === undefined) continue;
                    var fpCAdj = gridGraph.adj[fpCandidate.gridIdx] || [];
                    var fpOpenIdx = -1;
                    for (var fpai = 0; fpai < fpCAdj.length; fpai++) {
                        if (!occupied[fpCAdj[fpai]]) { fpOpenIdx = fpCAdj[fpai]; break; }
                    }
                    if (fpOpenIdx < 0) continue;

                    var fpScore = 0;
                    // Original parent bonus
                    if (fpCandidate.formId === fpParentId) fpScore += 200;
                    // Theme affinity (layered mode)
                    if (this._useThemeScoring && fpTheme && fpTheme !== '_none') {
                        var fpCandNode = nodeLookup[fpCandidate.formId];
                        var fpCandTheme = fpCandNode ? fpCandNode.theme : null;
                        if (fpCandTheme === fpTheme) fpScore += 100;
                        else if (fpCandTheme && fpCandTheme !== '_none') fpScore -= 20;
                    }
                    // Tier ordering: parent should be at lower or equal tier
                    var fpTierMap = { 'Novice': 1, 'Apprentice': 2, 'Adept': 3, 'Expert': 4, 'Master': 5 };
                    var fpNodeTier = fpTierMap[fpNode ? (fpNode.skillLevel || '') : ''] || 3;
                    var fpCandTier = fpTierMap[fpCandidate.skillLevel || ''] || 3;
                    if (fpCandTier > fpNodeTier) {
                        fpScore -= 300; // Wrong direction
                    } else if (fpCandTier === fpNodeTier - 1) {
                        fpScore += 30; // Ideal predecessor tier
                    }
                    if (this._costsMore(fpCandidate.formId, fpId)) fpScore -= this.DEARER_PARENT_PENALTY;

                    // Fan-out cap: strongly discourage parents already at limit
                    var fpCandCC = parentChildCount[fpCandidate.formId] || 0;
                    if (fpCandCC >= FAN_OUT_CAP) fpScore -= 500;
                    if (fpScore > fpBestScore) {
                        fpBestScore = fpScore;
                        fpBestGridIdx = fpOpenIdx;
                        fpBestParent = fpCandidate.formId;
                    }
                }
                if (fpBestGridIdx >= 0) {
                    nearGridIdx = fpBestGridIdx;
                    fpParentId = fpBestParent;
                }

                // Last resort: any open grid point
                if (nearGridIdx < 0 && openGridPts.length > 0) {
                    nearGridIdx = openGridPts[0];
                }

                // Dynamic grid expansion: grow grid when out of space (infinite expansion)
                if (nearGridIdx < 0 && this._dynamicGridExpansion) {
                    expansionAttempts++;
                    var remaining = unplacedIds.length - fp;
                    var oldCount = schoolGridPts.length;
                    schoolGridPts = this._densifyGrid(schoolGridPts, Math.max(remaining, 20), tierSpacing, mode,
                        schoolRoots.length > 0 ? schoolRoots[0].dir : undefined);

                    // Stop if densify made no progress (can't grow further)
                    if (schoolGridPts.length <= oldCount) {
                        console.warn('[ClassicLayout] Expansion #' + expansionAttempts +
                            ' made no progress, stopping (' + remaining + ' nodes unplaced)');
                        break;
                    }

                    console.log('[ClassicLayout] Dynamic expansion #' + expansionAttempts +
                        ': ' + oldCount + ' -> ' + schoolGridPts.length + ' points (' + remaining + ' nodes remaining)');

                    // Rebuild grid graph with expanded points
                    gridGraph = this._buildGridGraph(schoolGridPts, tierSpacing);

                    // Rebuild occupied array (preserve existing placements)
                    var newOccupied = new Array(gridGraph.points.length);
                    for (var noi = 0; noi < newOccupied.length; noi++) newOccupied[noi] = false;
                    // Mark points that match existing placed positions
                    for (var poi = 0; poi < positioned.length; poi++) {
                        if (positioned[poi].gridIdx !== undefined && positioned[poi].gridIdx < newOccupied.length) {
                            newOccupied[positioned[poi].gridIdx] = true;
                        }
                    }
                    occupied = newOccupied;

                    // Rebuild open grid points list
                    openGridPts = [];
                    for (var nogi = 0; nogi < gridGraph.points.length; nogi++) {
                        if (!occupied[nogi]) openGridPts.push(nogi);
                    }

                    // Retry this node
                    fp--;
                    continue;
                }

                if (nearGridIdx < 0) break; // truly out of space (no progress possible)

                occupied[nearGridIdx] = true;
                placed[fpId] = true;
                // Remove from open list
                var openIdx = openGridPts.indexOf(nearGridIdx);
                if (openIdx >= 0) openGridPts.splice(openIdx, 1);

                var fpPt = gridGraph.points[nearGridIdx];
                var fpSpell = this._findSpell(fpId, spells);

                positioned.push({
                    formId: fpId,
                    x: fpPt.x,
                    y: fpPt.y,
                    parentFormId: fpParentId,
                    tier: fpNode ? fpNode.tier : 0,
                    skillLevel: fpSpell ? fpSpell.skillLevel : '',
                    theme: fpNode ? fpNode.theme : '',
                    name: fpSpell ? fpSpell.name : fpId,
                    isRoot: false,
                    gridIdx: nearGridIdx
                });
                this._notePlaced(positioned[positioned.length - 1]);
                if (fpParentId) {
                    parentChildCount[fpParentId] = (parentChildCount[fpParentId] || 0) + 1;
                }
            }

            var stillUnplaced = 0;
            for (var sui = 0; sui < allNodeIds.length; sui++) {
                if (!placed[allNodeIds[sui]]) stillUnplaced++;
            }
            var forcePlacedCount = unplacedIds.length - stillUnplaced;
            console.log('[ClassicLayout] Phase 4 done: ' + forcePlacedCount +
                ' force-placed, ' + stillUnplaced + ' could not fit (grid full)');
        }

        this._lastSchoolStats = {
            target: nodeCount,
            placed: positioned.length,
            availableGridPoints: initialUsablePts,
            addedGridPoints: Math.max(0, gridGraph.points.length - initialGridPtsCount),
            forcePlaced: typeof forcePlacedCount === 'number' ? forcePlacedCount : 0,
            inwardMode: inwardMode
        };

        return positioned;
    },

    // ---- TREE DEPTH ESTIMATION (pass 1 for tier zones) --------------------

    /**
     * Estimate max BFS depth across all schools by traversing the tree
     * structure without grid placement. Used for tier zone percentage calc.
     *
     * @param {Object} treeData - { schools: { name: { root, nodes[] } } }
     * @returns {number} max BFS depth across all schools
     */
    _estimateMaxDepth: function (treeData) {
        var maxDepth = 0;
        for (var schoolName in treeData.schools) {
            if (!treeData.schools.hasOwnProperty(schoolName)) continue;
            var school = treeData.schools[schoolName];
            var lookup = this._buildNodeLookup(school.nodes);
            var rootId = school.root;
            if (!lookup[rootId]) continue;

            // BFS the tree structure
            var queue = [{ formId: rootId, depth: 0 }];
            var visited = {};
            visited[rootId] = true;
            while (queue.length > 0) {
                var cur = queue.shift();
                if (cur.depth > maxDepth) maxDepth = cur.depth;
                var node = lookup[cur.formId];
                if (!node || !node.children) continue;
                for (var ci = 0; ci < node.children.length; ci++) {
                    var childId = node.children[ci];
                    if (!visited[childId]) {
                        visited[childId] = true;
                        queue.push({ formId: childId, depth: cur.depth + 1 });
                    }
                }
            }
        }
        return maxDepth;
    },

    // ---- GRID GRAPH CONSTRUCTION -------------------------------------------

    /**
     * Build an adjacency graph from grid points.
     * Each point gets up to 8 nearest neighbors within distance threshold.
     * Works for all grid types (naive, linear, equalArea, fibonacci, square).
     *
     * @param {Array} points - [{x, y, school}]
     * @param {number} tierSpacing - Grid tier spacing (used for distance threshold)
     * @returns {{ points: Array, adj: Object }}
     */
    _buildGridGraph: function (points, tierSpacing) {
        // Distance threshold: covers diagonal neighbors on any grid type
        var maxDist = tierSpacing * 2.0;
        var maxDist2 = maxDist * maxDist;
        var maxNeighbors = 8;
        var adj = {};

        // Spatial hash: O(N) amortized instead of O(N²)
        var cellSize = maxDist;
        var cells = {};
        for (var hi = 0; hi < points.length; hi++) {
            var hcx = Math.floor(points[hi].x / cellSize);
            var hcy = Math.floor(points[hi].y / cellSize);
            var hk = hcx + ',' + hcy;
            if (!cells[hk]) cells[hk] = [];
            cells[hk].push(hi);
        }

        for (var i = 0; i < points.length; i++) {
            var pi = points[i];
            var cx = Math.floor(pi.x / cellSize);
            var cy = Math.floor(pi.y / cellSize);
            var candidates = [];
            // Check 3x3 cell neighborhood
            for (var dcx = -1; dcx <= 1; dcx++) {
                for (var dcy = -1; dcy <= 1; dcy++) {
                    var nk = (cx + dcx) + ',' + (cy + dcy);
                    var cell = cells[nk];
                    if (!cell) continue;
                    for (var ci = 0; ci < cell.length; ci++) {
                        var j = cell[ci];
                        if (i === j) continue;
                        var dx = points[j].x - pi.x;
                        var dy = points[j].y - pi.y;
                        var d2 = dx * dx + dy * dy;
                        if (d2 <= maxDist2) {
                            candidates.push({ idx: j, dist: d2 });
                        }
                    }
                }
            }
            candidates.sort(function (a, b) { return a.dist - b.dist; });
            adj[i] = [];
            for (var k = 0; k < Math.min(maxNeighbors, candidates.length); k++) {
                adj[i].push(candidates[k].idx);
            }
        }

        return { points: points, adj: adj };
    },

    // ---- PLACEMENT SEARCH --------------------------------------------------

    /**
     * BFS from parentIdx to find 'count' unoccupied grid positions.
     * Scoring combines:
     *   - Growth direction alignment (cosine similarity with dir vector)
     *   - Radial outward bonus (prefer increasing distance from center)
     *   - Density penalty (penalize candidates surrounded by occupied points)
     *   - Hard radius floor (block placement inside root ring for outward growth)
     *
     * @param {{ points, adj }} gridGraph
     * @param {Object} occupied - grid index -> true
     * @param {number} parentIdx - starting grid point index
     * @param {number} count - how many slots to find
     * @param {number} growDirX - growth direction cos
     * @param {number} growDirY - growth direction sin
     * @param {number} minR2 - minimum squared radius (0 = no limit)
     * @param {string} [skillLevel] - skill level for tier zone scoring
     * @param {number} [bfsDepth] - current BFS depth for tier zone scoring
     * @param {string} [theme] - theme name for angular sector scoring
     * @returns {number[]} array of grid point indices
     */
    _findSlots: function (gridGraph, occupied, parentIdx, count, growDirX, growDirY, minR2, skillLevel, bfsDepth, theme) {
        if (!this._avoidCrossing) {
            return this._findSlotsPass(gridGraph, occupied, parentIdx, count, growDirX, growDirY, minR2, skillLevel, bfsDepth, theme, false);
        }
        // "Avoid crossing": first only points whose line to the parent crosses no line
        // already drawn in this school; what is still missing comes from a second search
        // where a crossing costs score instead (it orders the points of the first ring of
        // free neighbours the search reaches; not the fewest crossings over all points).
        var slots = this._findSlotsPass(gridGraph, occupied, parentIdx, count, growDirX, growDirY, minR2, skillLevel, bfsDepth, theme, true);
        if (slots.length < count) {
            var more = this._findSlotsPass(gridGraph, occupied, parentIdx, count, growDirX, growDirY, minR2, skillLevel, bfsDepth, theme, false);
            for (var m = 0; m < more.length && slots.length < count; m++) {
                if (slots.indexOf(more[m]) < 0) slots.push(more[m]);
            }
        }
        return slots;
    },

    /**
     * A spell was placed (every positioned.push): its line to its parent, when that is
     * placed, becomes one of the school's lines for _crossings. The lines are the placed
     * spells' own coordinates, so a root placed off its grid point counts where it is.
     */
    _notePlaced: function (entry) {
        if (!this._avoidCrossing || !entry) return;
        this._placedById[entry.formId] = entry;
        if (typeof entry.gridIdx === 'number') this._placedAt[entry.gridIdx] = entry;
        var parent = entry.parentFormId ? this._placedById[entry.parentFormId] : null;
        // Noted when placed, not when Phase 2 takes the point: noting siblings of one wave at once was
        // tried and gave more crossings offline (360 against 272, 1427 spells)
        if (parent) this._lines.push(parent.x, parent.y, entry.x, entry.y);
        // A child placed before its parent: its line is noted when the parent comes
        var waiting = this._waitingFor[entry.formId];
        if (waiting) {
            for (var w = 0; w < waiting.length; w++) this._lines.push(entry.x, entry.y, waiting[w].x, waiting[w].y);
            delete this._waitingFor[entry.formId];
        }
        if (entry.parentFormId && !parent) (this._waitingFor[entry.parentFormId] = this._waitingFor[entry.parentFormId] || []).push(entry);
    },

    /**
     * How many of the school's lines so far the line a-b would cross (strictly: a line
     * from the same point does not count). A plain scan, O(lines) per call - a school
     * of 600 spells is 600 lines and a few thousand candidates; move to a spatial grid
     * (layoutLineGrid.js) if a school ten times that size gets slow.
     */
    _crossings: function (ax, ay, bx, by) {
        var L = this._lines, count = 0;
        for (var i = 0; i < L.length; i += 4) {
            var cx = L[i], cy = L[i + 1], dx = L[i + 2], dy = L[i + 3];
            var o1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
            var o2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
            if (o1 * o2 >= 0) continue;
            var o3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
            var o4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
            if (o3 * o4 < 0) count++;
        }
        return count;
    },

    /** One search of _findSlots. strictNoCrossing: a point whose line would cross another is passed through, not taken. */
    _findSlotsPass: function (gridGraph, occupied, parentIdx, count, growDirX, growDirY, minR2, skillLevel, bfsDepth, theme, strictNoCrossing) {
        if (count <= 0 || parentIdx < 0) return [];
        minR2 = minR2 || 0;

        // More hops to allow deep trees to spread across grid
        var MAX_HOPS = this._tierZones ? 12 : 8;
        var points = gridGraph.points;
        var adj = gridGraph.adj;
        var parent = points[parentIdx];
        if (!parent) return [];

        var parentR = Math.sqrt(parent.x * parent.x + parent.y * parent.y);
        var result = [];
        var visited = {};
        visited[parentIdx] = true;

        // Depth-limited BFS: each entry is { idx, depth }
        var queue = [{ idx: parentIdx, depth: 0 }];

        while (queue.length > 0 && result.length < count) {
            var cur = queue.shift();
            var curIdx = cur.idx;
            var curDepth = cur.depth;

            // Don't expand beyond max hops
            if (curDepth >= MAX_HOPS) continue;

            var neighbors = adj[curIdx] || [];

            // Score neighbors with direction + density + radial awareness
            var scored = [];
            for (var i = 0; i < neighbors.length; i++) {
                var nIdx = neighbors[i];
                if (visited[nIdx]) continue;
                visited[nIdx] = true;

                var n = points[nIdx];

                // Hard filter: enforce minimum radius from globe (no growth inside mask)
                var gdx = n.x - (this._globeX || 0);
                var gdy = n.y - (this._globeY || 0);
                var nR2 = gdx * gdx + gdy * gdy;
                if (minR2 > 0 && nR2 < minR2) {
                    // Still traverse through for BFS connectivity but don't place here
                    queue.push({ idx: nIdx, depth: curDepth + 1 });
                    continue;
                }

                // Skip occupied — traverse through them but don't select
                if (occupied[nIdx]) {
                    queue.push({ idx: nIdx, depth: curDepth + 1 });
                    continue;
                }

                // Hard density filter: count occupied neighbors, reject if too crowded
                var occupiedNearby = 0;
                var nAdj = adj[nIdx] || [];
                for (var oi = 0; oi < nAdj.length; oi++) {
                    if (occupied[nAdj[oi]]) occupiedNearby++;
                }
                var maxOcc = this._maxOccupiedNeighbors || 8;
                if (occupiedNearby > maxOcc) {
                    // Too dense — skip placement but keep traversing
                    queue.push({ idx: nIdx, depth: curDepth + 1 });
                    continue;
                }

                var from = this._avoidCrossing ? (this._placedAt[parentIdx] || parent) : parent;
                var lineCrossings = this._avoidCrossing ? this._crossings(from.x, from.y, n.x, n.y) : 0;
                if (strictNoCrossing && lineCrossings > 0) {
                    queue.push({ idx: nIdx, depth: curDepth + 1 });
                    continue;
                }

                // Direction score: alignment with growth direction from parent
                var dx = n.x - parent.x;
                var dy = n.y - parent.y;
                var dist = Math.sqrt(dx * dx + dy * dy);
                var dirScore = dist > 0.001 ? (dx * growDirX + dy * growDirY) / dist : 0;

                // Radial outward bonus: prefer moving away from center
                // At radialBias=100, this is ±3.0 which dominates dirScore (±1.0)
                var nR = Math.sqrt(nR2);
                var rw = this._radialWeight || 0;
                var radialBonus = (nR > parentR) ? rw : -rw;

                // Prefer closer hops (depth penalty)
                var depthPenalty = curDepth * 0.3;

                var finalScore = dirScore + radialBonus - depthPenalty - lineCrossings * this.CROSSING_COST;

                // Tier zone scoring: bias placement toward correct RADIAL zone
                // Uses physical radius from center so candidates at different rings
                // get different scores, even at the same BFS depth.
                var tz = this._tierZones;
                if (tz && skillLevel) {
                    var tzZone = tz[skillLevel];
                    if (tzZone) {
                        var nRadius = Math.sqrt(nR2);
                        var ringR = this._ringRadius || 0;
                        var maxGR = this._simulatedMaxRadius || this._maxGridRadius || 1;
                        var growRange = maxGR - ringR;
                        var radiusPct = growRange > 1 ? ((nRadius - ringR) / growRange) * 100 : 50;
                        if (radiusPct < 0) radiusPct = 0;
                        if (radiusPct > 100) radiusPct = 100;

                        if (radiusPct < tzZone.min) {
                            var belowDist = (tzZone.min - radiusPct) / 100;
                            finalScore -= 5.0 + belowDist * 10.0;
                        } else if (radiusPct > tzZone.max) {
                            var aboveDist = (radiusPct - tzZone.max) / 100;
                            finalScore -= 5.0 + aboveDist * 10.0;
                        } else {
                            var zoneMid = (tzZone.min + tzZone.max) / 2;
                            var zoneHalf = (tzZone.max - tzZone.min) / 2;
                            var centeredness = zoneHalf > 0 ? 1.0 - Math.abs(radiusPct - zoneMid) / zoneHalf : 1.0;
                            finalScore += 3.0 * centeredness;
                        }
                    }
                }

                // Theme sector angular scoring: prefer grid points in this theme's sector
                if (this._currentThemeSectors && theme) {
                    var tSector = this._currentThemeSectors[theme];
                    if (tSector) {
                        var candAngle = Math.atan2(n.y, n.x);
                        var angleDiff = candAngle - tSector.center;
                        // Normalize to [-PI, PI]
                        while (angleDiff > Math.PI) angleDiff -= 2 * Math.PI;
                        while (angleDiff < -Math.PI) angleDiff += 2 * Math.PI;
                        var absDiff = Math.abs(angleDiff);
                        // +2.5 at sector center, 0 at ~65°, -1.0 at opposite side
                        finalScore += 2.5 - absDiff * (3.5 / Math.PI);
                    }
                }

                scored.push({ idx: nIdx, score: finalScore, depth: curDepth + 1 });
            }

            // Sort: highest score first (growth direction + sparse areas preferred)
            scored.sort(function (a, b) { return b.score - a.score; });

            for (var j = 0; j < scored.length; j++) {
                var s = scored[j];
                result.push(s.idx);
                queue.push({ idx: s.idx, depth: s.depth });
                if (result.length >= count) break;
            }
        }

        return result;
    },

    /**
     * Find the grid point nearest to (x, y).
     * @returns {number} index into points array, or -1 if empty
     */
    _snapToNearest: function (points, x, y) {
        var bestIdx = -1;
        var bestDist = Infinity;
        for (var i = 0; i < points.length; i++) {
            var dx = points[i].x - x;
            var dy = points[i].y - y;
            var d2 = dx * dx + dy * dy;
            if (d2 < bestDist) {
                bestDist = d2;
                bestIdx = i;
            }
        }
        return bestIdx;
    },

    // ---- GROUP BUILDING (balanced for multiple physical roots) ---------------

    /**
     * Builds groups mapping tree seeds to physical root positions.
     *
     * Single root: one group, seed = [rootFormId]
     * Multi root:  rootFormId is virtual (not placed). First-level children
     *   are distributed across physical roots balanced by subtree size.
     *   Uses greedy scheduling: always assign next-largest subtree to the
     *   group with the smallest total so far.
     */
    _buildGroups: function (rootFormId, rootChildren, physicalRoots, nodeLookup) {
        var physCount = physicalRoots.length;

        if (physCount <= 1) {
            return [{ physicalRoot: physicalRoots[0], seedIds: [rootFormId] }];
        }

        // Count subtree sizes for each first-level child
        var childSizes = [];
        for (var i = 0; i < rootChildren.length; i++) {
            var visited = {};
            visited[rootFormId] = true; // don't traverse back through root
            var size = this._countSubtree(rootChildren[i], nodeLookup, visited);
            childSizes.push({ formId: rootChildren[i], size: size });
        }

        // Sort by subtree size descending (assign largest subtrees first)
        childSizes.sort(function (a, b) { return b.size - a.size; });

        // Greedy balanced assignment: each child goes to the group with
        // the smallest total subtree size so far
        var groups = [];
        var groupTotals = [];
        for (var pi = 0; pi < physCount; pi++) {
            groups.push({ physicalRoot: physicalRoots[pi], seedIds: [] });
            groupTotals.push(0);
        }

        for (var ci = 0; ci < childSizes.length; ci++) {
            var minIdx = 0;
            for (var gi = 1; gi < physCount; gi++) {
                if (groupTotals[gi] < groupTotals[minIdx]) minIdx = gi;
            }
            groups[minIdx].seedIds.push(childSizes[ci].formId);
            groupTotals[minIdx] += childSizes[ci].size;
        }

        console.log('[ClassicLayout] Group distribution: ' +
            groups.map(function (g, i) {
                return 'G' + i + '=' + g.seedIds.length + ' seeds (' + groupTotals[i] + ' nodes)';
            }).join(', '));

        return groups;
    },

    /**
     * Count total nodes in a subtree (recursive).
     * @param {string} formId - Root of subtree
     * @param {Object} nodeLookup - formId -> node
     * @param {Object} visited - already-counted formIds (prevents cycles)
     * @returns {number} total node count including this node
     */
    _countSubtree: function (formId, nodeLookup, visited) {
        if (visited[formId]) return 0;
        visited[formId] = true;
        var node = nodeLookup[formId];
        if (!node) return 0;
        var count = 1;
        var children = node.children || [];
        for (var i = 0; i < children.length; i++) {
            count += this._countSubtree(children[i], nodeLookup, visited);
        }
        return count;
    },

    // ---- HELPERS ------------------------------------------------------------

    _isOutward: function (rootNode) {
        var posAngle = Math.atan2(rootNode.y, rootNode.x);
        var diff = Math.abs((rootNode.dir || 0) - posAngle);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        return diff < Math.PI / 2;
    },

    _buildNodeLookup: function (nodes) {
        var lookup = {};
        for (var i = 0; i < nodes.length; i++) {
            if (nodes[i].formId != null) lookup[nodes[i].formId] = nodes[i];
        }
        return lookup;
    },

    _getSpellData: function () {
        if (typeof state !== 'undefined' && state.lastSpellData && state.lastSpellData.spells) {
            return state.lastSpellData.spells;
        }
        return null;
    },

    _findSpell: function (formId, spells) {
        if (!formId) return null;
        // Use pre-built map for O(1) lookup
        if (this._spellMap) return this._spellMap[formId] || null;
        if (!spells) return null;
        for (var i = 0; i < spells.length; i++) {
            if (spells[i].formId === formId) return spells[i];
        }
        return null;
    },

    _shuffleArray: function (arr) {
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(this._seededRandom() * (i + 1));
            var tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
    },

    _seededRandom: function () {
        this._seed = (this._seed * 1664525 + 1013904223) & 0xFFFFFFFF;
        return (this._seed >>> 0) / 4294967296;
    },

    /**
     * Make room on a school's grid when it has more tree nodes than grid points.
     *
     * 1. Fill sideways, innermost first, repeating from the new points so the
     *    school fills into an even lattice. Sun: one tier-spacing step along
     *    the point's ring in both directions, inside the school's arc. Flat
     *    (schools are bands, not sectors): one step left, right, up and down,
     *    inside the box the school's points already cover.
     * 2. What is still missing is added outward, one tier beyond the outermost
     *    points, round after round: away from the center (Sun), or along the
     *    school's growth direction without leaving its band (Flat).
     *
     * No point goes inside the center mask, where the layout places nothing.
     * Every added point keeps _densifyMinSpacing() from all others. It used to
     * add the midpoint of any two points up to 2.2 tiers apart, and Phase 4
     * calls this again and again: on a naive grid (30 dots a ring, so dots on a
     * ring sit hundreds of units apart far out) the only close pairs were
     * between rings, and their 40-unit gaps were halved to 20, 10, 5 - a
     * 650-spell school ended up with 154 spells under 14 units from another,
     * down to 2.6, and could not be clicked apart.
     */
    _densifyGrid: function (pts, needed, tierSpacing, mode, growDir) {
        var result = pts.slice(); // copy original
        var added = 0;
        var school = pts.length > 0 ? pts[0].school : '';
        var isFlat = (mode === 'flat');
        var minSpacing = this._densifyMinSpacing(tierSpacing);
        var maskR = (this._centerMask || 0) * tierSpacing;
        var maskR2 = maskR * maskR;
        var minSpacing2 = minSpacing * minSpacing;
        var PI2 = Math.PI * 2;
        if (pts.length === 0 || needed <= 0) return result;

        // Spatial hash over every point, original and added, for the spacing check
        var spCell = minSpacing;
        var spCells = {};
        function spAdd(pt) {
            var k = Math.floor(pt.x / spCell) + ',' + Math.floor(pt.y / spCell);
            if (!spCells[k]) spCells[k] = [];
            spCells[k].push(pt);
        }
        function hasRoom(x, y) {
            var cx = Math.floor(x / spCell), cy = Math.floor(y / spCell);
            for (var sdx = -1; sdx <= 1; sdx++) {
                for (var sdy = -1; sdy <= 1; sdy++) {
                    var c = spCells[(cx + sdx) + ',' + (cy + sdy)];
                    if (!c) continue;
                    for (var ci = 0; ci < c.length; ci++) {
                        var ddx = c[ci].x - x, ddy = c[ci].y - y;
                        if (ddx * ddx + ddy * ddy < minSpacing2) return false;
                    }
                }
            }
            return true;
        }
        for (var ei = 0; ei < result.length; ei++) spAdd(result[ei]);

        // The school's arc: the circle minus the widest angular gap between its
        // points (Sun). Its box: the bounds of its points (Flat).
        var angles = [];
        var boxL = Infinity, boxR = -Infinity, boxT = Infinity, boxB = -Infinity;
        for (var ai = 0; ai < pts.length; ai++) {
            if (pts[ai].x < boxL) boxL = pts[ai].x;
            if (pts[ai].x > boxR) boxR = pts[ai].x;
            if (pts[ai].y < boxT) boxT = pts[ai].y;
            if (pts[ai].y > boxB) boxB = pts[ai].y;
            var pr = Math.sqrt(pts[ai].x * pts[ai].x + pts[ai].y * pts[ai].y);
            if (pr < 1) continue;
            angles.push(Math.atan2(pts[ai].y, pts[ai].x));
        }
        angles.sort(function (a, b) { return a - b; });
        var arcStart = angles[0], arcSize = PI2, widest = -1;
        for (var gi = 0; gi < angles.length; gi++) {
            var next = gi + 1 < angles.length ? angles[gi + 1] : angles[0] + PI2;
            if (next - angles[gi] > widest) {
                widest = next - angles[gi];
                arcStart = next;
                arcSize = PI2 - widest;
            }
        }
        function inArc(x, y, r) {
            // Keep half a spacing clear of the arc's edges: the next school starts there
            var margin = (minSpacing / 2) / Math.max(r, 1);
            var d = ((Math.atan2(y, x) - arcStart) % PI2 + PI2) % PI2;
            return d >= margin && d <= arcSize - margin;
        }

        function inBox(x, y) {
            return x >= boxL && x <= boxR && y >= boxT && y <= boxB;
        }
        // Candidate spots one step away from a point, sideways
        function sidewaysFrom(fp) {
            if (isFlat) {
                return [
                    { x: fp.x - tierSpacing, y: fp.y }, { x: fp.x + tierSpacing, y: fp.y },
                    { x: fp.x, y: fp.y - tierSpacing }, { x: fp.x, y: fp.y + tierSpacing }
                ];
            }
            var fr = Math.sqrt(fp.x * fp.x + fp.y * fp.y);
            if (fr < 1) return [];
            var step = tierSpacing / fr; // one tier spacing along the ring
            var fa = Math.atan2(fp.y, fp.x);
            return [
                { x: Math.cos(fa - step) * fr, y: Math.sin(fa - step) * fr },
                { x: Math.cos(fa + step) * fr, y: Math.sin(fa + step) * fr }
            ];
        }

        // 1. Fill sideways, innermost first
        var filled = 0;
        var frontier = result.slice();
        for (var round = 0; round < this.DENSIFY_MAX_ROUNDS && added < needed && frontier.length > 0; round++) {
            frontier.sort(function (a, b) { return (a.x * a.x + a.y * a.y) - (b.x * b.x + b.y * b.y); });
            var nextFrontier = [];
            for (var fi = 0; fi < frontier.length && added < needed; fi++) {
                var cands = sidewaysFrom(frontier[fi]);
                for (var cdi = 0; cdi < cands.length && added < needed; cdi++) {
                    var cx = cands[cdi].x, cy = cands[cdi].y;
                    var cr2 = cx * cx + cy * cy;
                    if (cr2 < maskR2) continue;
                    if (isFlat ? !inBox(cx, cy) : !inArc(cx, cy, Math.sqrt(cr2))) continue;
                    if (!hasRoom(cx, cy)) continue;
                    var cp = { x: cx, y: cy, school: school };
                    result.push(cp);
                    spAdd(cp);
                    nextFrontier.push(cp);
                    added++;
                    filled++;
                }
            }
            frontier = nextFrontier;
        }

        // 2. Multi-round extension: keep adding outward tiers until we have enough.
        // Flat grows along the school's direction and stays inside its band; Sun
        // (and Flat without a known direction) grows away from the center.
        var flatGrow = isFlat && typeof growDir === 'number';
        var gx = flatGrow ? Math.cos(growDir) : 0, gy = flatGrow ? Math.sin(growDir) : 0;
        var growsAlongY = Math.abs(gy) >= Math.abs(gx);
        function outwardFrom(op) {
            if (flatGrow) {
                var fx = op.x + gx * tierSpacing, fy = op.y + gy * tierSpacing;
                var inBand = growsAlongY ? (fx >= boxL && fx <= boxR) : (fy >= boxT && fy <= boxB);
                return inBand ? { x: fx, y: fy } : null;
            }
            var oR = Math.sqrt(op.x * op.x + op.y * op.y);
            if (oR < 1) return null;
            return { x: op.x * (1 + tierSpacing / oR), y: op.y * (1 + tierSpacing / oR) };
        }
        function reach(p) { return flatGrow ? p.x * gx + p.y * gy : p.x * p.x + p.y * p.y; }
        var extensionRound = 0;
        var seedStart = 0; // index into result to start scanning for outermost seeds
        while (added < needed && extensionRound < this.DENSIFY_MAX_ROUNDS) {
            extensionRound++;
            var addedThisRound = 0;
            // Sort unprocessed points outermost first
            var seeds = result.slice(seedStart).sort(function (a, b) { return reach(b) - reach(a); });
            seedStart = result.length; // next round starts from new points
            for (var oi = 0; oi < seeds.length && added < needed; oi++) {
                var ext = outwardFrom(seeds[oi]);
                if (!ext) continue;
                var nx = ext.x, ny = ext.y;
                if (nx * nx + ny * ny < maskR2 || !hasRoom(nx, ny)) continue;
                var np = { x: nx, y: ny, school: school };
                result.push(np);
                spAdd(np);
                added++;
                addedThisRound++;
            }
            if (addedThisRound === 0) break; // no progress, stop
        }

        console.log('[ClassicLayout] Densified grid: ' + pts.length + ' -> ' + result.length +
            ' points (added ' + added + '/' + needed + ': ' + filled + ' sideways, ' + (added - filled) +
            ' outward; min spacing ' + Math.round(minSpacing) + ')');
        return result;
    },

    _hashString: function (str) {
        var hash = 0;
        for (var i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash | 0;
        }
        return hash;
    },

    // ---- LINKS BY COST --------------------------------------------------------

    /**
     * What a parent that costs more than the spell loses when a late placement
     * (the deferred and forced passes) picks a new parent, in a tree by Magicka
     * cost. As much as a parent of a higher tier loses there.
     */
    DEARER_PARENT_PENALTY: 300,

    /**
     * Whether `parentId` costs more Magicka than `childId`, in a tree built with
     * tiers by Magicka cost (this._treeLevels) where both have a cost above 0.
     * The C++ builder links such a tree by cost; the late placements must not
     * undo it. Always false for a tree by level.
     * @param {string} parentId
     * @param {string} childId
     * @returns {boolean}
     */
    _costsMore: function (parentId, childId) {
        if (!this._treeLevels || !this._spellMap) return false;
        var parent = this._spellMap[parentId], child = this._spellMap[childId];
        var parentCost = parent ? Number(parent.magickaCost) : 0;
        var childCost = child ? Number(child.magickaCost) : 0;
        return parentCost > 0 && childCost > 0 && parentCost > childCost;
    },

    // ---- TREE SANITIZATION ---------------------------------------------------

    /**
     * Sanitize tree structure before layout: rescue orphans and cap fan-out.
     *
     * Phase A: BFS from root to find unreachable nodes. Attaches each orphan
     *          to the best-scoring reachable parent (theme match, tier proximity,
     *          load balance).
     *
     * Phase B: Iteratively reduces over-capacity nodes (>5 children) by
     *          grouping excess children by theme, electing a leader per group,
     *          and reparenting siblings under their leader.
     *
     * @param {Object} nodeLookup - formId -> node (mutated in place)
     * @param {string} rootFormId - Root node's formId
     */
    _sanitizeTree: function (nodeLookup, rootFormId) {
        var MAX_CHILDREN = 5;
        var MAX_ITERATIONS = 10;

        // ==== Phase A: Rescue orphans ====
        // BFS from root to find all reachable nodes
        var reachable = {};
        var bfsQ = [rootFormId];
        reachable[rootFormId] = true;
        while (bfsQ.length > 0) {
            var cur = bfsQ.shift();
            var curNode = nodeLookup[cur];
            if (!curNode) continue;
            var curChildren = curNode.children || [];
            for (var ci = 0; ci < curChildren.length; ci++) {
                var cid = curChildren[ci];
                if (!reachable[cid] && nodeLookup[cid]) {
                    reachable[cid] = true;
                    bfsQ.push(cid);
                }
            }
        }

        // Collect orphans
        var allIds = Object.keys(nodeLookup);
        var orphans = [];
        for (var oi = 0; oi < allIds.length; oi++) {
            if (!reachable[allIds[oi]] && allIds[oi] !== rootFormId) {
                orphans.push(allIds[oi]);
            }
        }

        if (orphans.length > 0) {
            // Sort by tier ascending so lower-tier orphans are placed first
            // and become available as parents for higher-tier orphans
            orphans.sort(function (a, b) {
                var ta = (nodeLookup[a] && nodeLookup[a].tier) || 1;
                var tb = (nodeLookup[b] && nodeLookup[b].tier) || 1;
                return ta - tb;
            });

            for (var orpi = 0; orpi < orphans.length; orpi++) {
                var orphanId = orphans[orpi];
                var orphanNode = nodeLookup[orphanId];
                if (!orphanNode) continue;
                var orphanTheme = orphanNode.theme || '';
                var orphanTier = orphanNode.tier || 1;

                // Score all reachable nodes as candidate parents
                var bestParent = null;
                var bestScore = -Infinity;
                for (var rid in reachable) {
                    if (!reachable.hasOwnProperty(rid)) continue;
                    var rNode = nodeLookup[rid];
                    if (!rNode) continue;

                    var score = 0;
                    var rTheme = rNode.theme || '';
                    var rTier = rNode.tier || 1;
                    var rChildCount = (rNode.children || []).length;

                    // Theme match
                    if (rTheme && orphanTheme && rTheme === orphanTheme) score += 50;

                    // Tier proximity
                    score -= Math.abs(rTier - orphanTier) * 5;

                    // Penalize parent at higher tier than orphan (wrong direction)
                    // Must be strong enough to override theme match (+50)
                    if (rTier > orphanTier) score -= 200;

                    // Load balance: prefer less-loaded nodes
                    score -= rChildCount * 3;

                    // Heavy penalty if already at cap
                    if (rChildCount >= MAX_CHILDREN) score -= 100;

                    if (score > bestScore) {
                        bestScore = score;
                        bestParent = rid;
                    }
                }

                if (bestParent) {
                    if (!nodeLookup[bestParent].children) nodeLookup[bestParent].children = [];
                    nodeLookup[bestParent].children.push(orphanId);
                    reachable[orphanId] = true;
                    console.log('[Sanitize] Rescued orphan "' +
                        (orphanNode.name || orphanId) + '" → parent "' +
                        (nodeLookup[bestParent].name || bestParent) + '"');
                }
            }

            console.log('[Sanitize] Rescued ' + orphans.length + ' orphan(s)');
        }

        // ==== Phase B: Cap fan-out (iterative) ====
        for (var iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
            // Find over-capacity nodes
            var overCap = [];
            for (var fid in nodeLookup) {
                if (!nodeLookup.hasOwnProperty(fid)) continue;
                var nd = nodeLookup[fid];
                if (nd.children && nd.children.length > MAX_CHILDREN) {
                    overCap.push(fid);
                }
            }

            if (overCap.length === 0) {
                if (iteration > 0) {
                    console.log('[Sanitize] Fan-out resolved after ' + iteration + ' iteration(s)');
                }
                break;
            }

            for (var oci = 0; oci < overCap.length; oci++) {
                var parentId = overCap[oci];
                var parentNode = nodeLookup[parentId];
                var children = parentNode.children;
                if (!children || children.length <= MAX_CHILDREN) continue;

                var origCount = children.length;

                // Group children by theme
                var themeGroups = {};
                for (var gi = 0; gi < children.length; gi++) {
                    var gChildId = children[gi];
                    var gChild = nodeLookup[gChildId];
                    var gTheme = (gChild && gChild.theme) ? gChild.theme : '_none';
                    if (!themeGroups[gTheme]) themeGroups[gTheme] = [];
                    themeGroups[gTheme].push(gChildId);
                }

                // Sort theme groups by size descending
                var themeKeys = Object.keys(themeGroups);
                themeKeys.sort(function (a, b) {
                    return themeGroups[b].length - themeGroups[a].length;
                });

                // Elect leader per group and build reparent operations
                var keepDirect = [];
                var reparentOps = [];

                for (var ti = 0; ti < themeKeys.length; ti++) {
                    var tKey = themeKeys[ti];
                    var group = themeGroups[tKey];

                    if (group.length <= 1) {
                        keepDirect.push(group[0]);
                        continue;
                    }

                    // Elect leader: lowest tier, fewest existing children
                    var leaderId = group[0];
                    var leaderTier = (nodeLookup[leaderId] && nodeLookup[leaderId].tier) || 99;
                    var leaderCC = (nodeLookup[leaderId] && nodeLookup[leaderId].children)
                        ? nodeLookup[leaderId].children.length : 0;

                    for (var li = 1; li < group.length; li++) {
                        var lCand = group[li];
                        var lNode = nodeLookup[lCand];
                        var lTier = (lNode && lNode.tier) || 99;
                        var lCC = (lNode && lNode.children) ? lNode.children.length : 0;

                        if (lTier < leaderTier || (lTier === leaderTier && lCC < leaderCC)) {
                            leaderId = lCand;
                            leaderTier = lTier;
                            leaderCC = lCC;
                        }
                    }

                    // Leader stays direct
                    keepDirect.push(leaderId);

                    // Siblings reparent under leader
                    for (var si = 0; si < group.length; si++) {
                        if (group[si] !== leaderId) {
                            reparentOps.push({ childId: group[si], newParentId: leaderId });
                        }
                    }
                }

                // If still too many leaders, merge smallest groups
                if (keepDirect.length > MAX_CHILDREN) {
                    // Sort by group size ascending (smallest first for merging)
                    var leaderSizes = {};
                    for (var lsi = 0; lsi < keepDirect.length; lsi++) {
                        leaderSizes[keepDirect[lsi]] = 0;
                    }
                    for (var rsi = 0; rsi < reparentOps.length; rsi++) {
                        var rpId = reparentOps[rsi].newParentId;
                        if (leaderSizes[rpId] !== undefined) leaderSizes[rpId]++;
                    }
                    keepDirect.sort(function (a, b) {
                        return (leaderSizes[a] || 0) - (leaderSizes[b] || 0);
                    });

                    while (keepDirect.length > MAX_CHILDREN) {
                        var mergeId = keepDirect.shift();
                        var mergeTheme = (nodeLookup[mergeId] && nodeLookup[mergeId].theme) || '_none';

                        // Find best target among remaining leaders
                        var bestTarget = keepDirect[0];
                        var bestTScore = -Infinity;
                        for (var bti = 0; bti < keepDirect.length; bti++) {
                            var targId = keepDirect[bti];
                            var targTheme = (nodeLookup[targId] && nodeLookup[targId].theme) || '_none';
                            var tsc = 0;
                            if (targTheme === mergeTheme) tsc += 20;
                            tsc -= (leaderSizes[targId] || 0) * 2;
                            if (tsc > bestTScore) {
                                bestTScore = tsc;
                                bestTarget = targId;
                            }
                        }

                        // Reparent the merged leader under the best target
                        reparentOps.push({ childId: mergeId, newParentId: bestTarget });
                    }
                }

                // Apply: rebuild parent's children array
                parentNode.children = keepDirect.slice();

                // Apply reparent operations
                for (var rpi = 0; rpi < reparentOps.length; rpi++) {
                    var op = reparentOps[rpi];
                    var newParent = nodeLookup[op.newParentId];
                    if (!newParent) continue;
                    if (!newParent.children) newParent.children = [];
                    // Avoid self-loops and duplicates
                    if (op.childId !== op.newParentId &&
                        newParent.children.indexOf(op.childId) < 0) {
                        newParent.children.push(op.childId);
                    }
                }

                console.log('[Sanitize] Capped "' + (parentNode.name || parentId) +
                    '": ' + origCount + ' → ' + keepDirect.length + ' children (' +
                    reparentOps.length + ' reparented)');
            }
        }

        if (iteration >= MAX_ITERATIONS) {
            console.log('[Sanitize] WARNING: hit iteration limit, some nodes may still exceed cap');
        }
    },

    /**
     * Compute angular sub-sectors for each theme within a school.
     * Themes are proportionally sized by spell count, centered on the growth direction.
     *
     * @param {Array} schoolNodes - nodes from the tree data (must have .theme)
     * @param {number} dirX - growth direction cos
     * @param {number} dirY - growth direction sin
     * @returns {Object|null} theme -> { center, min, max } angles, or null if no themes
     */
    _computeThemeSectors: function (schoolNodes, dirX, dirY) {
        var counts = {};
        var total = 0;
        for (var i = 0; i < schoolNodes.length; i++) {
            var t = schoolNodes[i].theme || '_none';
            counts[t] = (counts[t] || 0) + 1;
            total++;
        }
        if (total === 0) return null;

        // Sort themes largest-first (biggest gets center position)
        var themes = Object.keys(counts).sort(function (a, b) {
            return counts[b] - counts[a];
        });

        var baseAngle = Math.atan2(dirY, dirX);
        var spread = Math.PI * 0.78; // ~70° each side of growth direction
        var startAngle = baseAngle - spread / 2;

        var sectors = {};
        var cursor = startAngle;
        for (var ti = 0; ti < themes.length; ti++) {
            var theme = themes[ti];
            var proportion = counts[theme] / total;
            var size = spread * proportion;
            sectors[theme] = {
                center: cursor + size / 2,
                min: cursor,
                max: cursor + size
            };
            cursor += size;
        }

        console.log('[ClassicLayout] Theme sectors (' + themes.length + ' themes): ' +
            themes.slice(0, 5).map(function (t) {
                return t + ':' + counts[t];
            }).join(', '));

        return sectors;
    }
};
