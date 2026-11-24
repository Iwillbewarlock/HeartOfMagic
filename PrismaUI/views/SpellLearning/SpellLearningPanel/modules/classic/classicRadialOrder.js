/**
 * ClassicRadialOrder - after the Classic layout has placed a school, nearby
 * spells trade places so that a higher tier, and within a tier a spell that
 * costs more Magicka, sits farther from the heart.
 *
 * Why after, not in the slot scoring: the layout grows the tree outward from
 * the root, each spell next to its parent, so how far out a spell lands is
 * mostly how many links below the root it is. Aiming each spell's slot by its
 * cost (tried first, 2026-10-02) moved nothing measurable. Trading places
 * between neighbours does, and keeps the spells on the same grid points.
 *
 * The order: key = tier index + cost rank * COST_SPAN, where the cost rank is
 * the spell's place among the school's spells of its tier by Magicka cost,
 * 0..1 (rank, not the number: mods put costs ten times the game's; ties share
 * a rank; no cost ranks lowest; a tier of one is 0.5). COST_SPAN < 1, so tier
 * decides first and cost within a tier.
 *
 * A trade: two spells of the school within REACH tier spacings of each other,
 * whose keys and distances from the heart disagree, swap positions when the
 * lines at the two spells together get no more than ALLOW tier spacings
 * longer. Each spell takes its best trade (the largest gain: key gap times
 * distance gap, less the line growth), over at most PASSES passes. Roots stay.
 * Measured on a 1,381-spell tree, five schools (2026-10-02, docs/
 * TREE_BUILDING_SYSTEM.md "Radial order"): cost/distance rank correlation in a
 * tier ~0 -> 0.18-0.35, tier/distance 0.77-0.83 -> 0.83-0.89, the lines shorter and crossing
 * less; ~45 ms for all five, once per build.
 *
 * A tree built with tiers by Magicka cost (treeData.config.tier_mode "cost",
 * 2026-10-04) puts a spell in the tier of its cost rank, not its level. The
 * layout then reads each spell's level as the tree's tier (treeLevels,
 * withLevels), so its tier zones and the cost ranks here go by the tier the
 * spell is in; the cost rank within such a tier still orders it.
 *
 * Depends on: nothing (ClassicLayout.layoutAllSchools calls apply)
 */

var ClassicRadialOrder = {

    TIERS: ['Novice', 'Apprentice', 'Adept', 'Expert', 'Master'],
    COST_SPAN: 0.9,     // how much of a tier step the cost rank may add
    REACH: 6,           // trade partners within this many tier spacings
    ALLOW: 1,           // a trade may lengthen the lines by this many tier spacings
    /** A child this much nearer the centre than its parent runs inward (world units) */
    INWARD_EPS: 0.01,
    /** How far past its parent's distance pushOutward puts a child (world units) */
    FORWARD_STEP: 1,
    /** Rounds separateOnArcs gives the spells to move apart */
    ARC_ROUNDS: 120,
    /** untangle: how far apart (in tier spacings) two spells may be to change places, and its passes */
    UNTANGLE_REACH: 4,
    UNTANGLE_PASSES: 12,
    /** separateOnArcs: a line covering more grid cells than this is not checked (crosses the tree) */
    MAX_LINE_CELLS: 64,
    PASSES: 16,

    /**
     * The levels the layout places a tree's spells by: null for a tree by level
     * (each spell's own skillLevel), else formId -> the level name of its tree
     * tier (node.tier, 1-based) for a tree by Magicka cost.
     * @param {Object} treeData - the C++ build result (config, schools)
     * @returns {Object|null}
     */
    treeLevels: function(treeData) {
        if (!treeData || !treeData.config || treeData.config.tier_mode !== 'cost' || !treeData.schools) return null;
        var levels = {};
        for (var school in treeData.schools) {
            if (!treeData.schools.hasOwnProperty(school)) continue;
            var nodes = treeData.schools[school].nodes || [];
            for (var i = 0; i < nodes.length; i++) {
                var t = Math.max(1, Math.min(this.TIERS.length, Number(nodes[i].tier) || 1));
                levels[nodes[i].formId] = this.TIERS[t - 1];
            }
        }
        return levels;
    },

    /**
     * A spell map whose spells carry the given levels: each spell in levels is
     * a copy with skillLevel replaced (the scan's own records stay as they are).
     * @param {Object} spellMap - formId -> scan spell
     * @param {Object|null} levels - from treeLevels
     * @returns {Object} spellMap itself when levels is null
     */
    withLevels: function(spellMap, levels) {
        if (!levels) return spellMap;
        var out = {};
        for (var id in spellMap) {
            if (!spellMap.hasOwnProperty(id)) continue;
            var sp = spellMap[id];
            if (!levels.hasOwnProperty(id) || !sp) { out[id] = sp; continue; }
            var copy = {};
            for (var k in sp) { if (sp.hasOwnProperty(k)) copy[k] = sp[k]; }
            copy.skillLevel = levels[id];
            out[id] = copy;
        }
        return out;
    },

    /**
     * Magicka cost rank of every spell within its tier.
     * @param {Array<string>} formIds
     * @param {function(string): Object|null} spellOf - formId -> scan spell (skillLevel, magickaCost)
     * @returns {Object} formId -> rank 0..1
     */
    costRanks: function(formIds, spellOf) {
        var byTier = {};
        for (var i = 0; i < formIds.length; i++) {
            var sp = spellOf(formIds[i]);
            var level = (sp && sp.skillLevel) || '';
            var cost = sp ? Number(sp.magickaCost) : 0;
            if (!(cost > 0)) cost = 0;
            (byTier[level] = byTier[level] || []).push({ id: formIds[i], cost: cost });
        }
        var out = {};
        for (var lv in byTier) {
            if (!byTier.hasOwnProperty(lv)) continue;
            var list = byTier[lv];
            if (list.length === 1) { out[list[0].id] = 0.5; continue; }
            list.sort(function(a, b) { return a.cost - b.cost; });
            for (var s = 0; s < list.length; ) {
                var e = s;
                while (e + 1 < list.length && list[e + 1].cost === list[s].cost) e++;
                var r = ((s + e) / 2) / (list.length - 1);   // ties: the middle of their ranks
                for (var k = s; k <= e; k++) out[list[k].id] = r;
                s = e + 1;
            }
        }
        return out;
    },

    /** The order key of a spell, or null when its tier is unknown (it does not trade). */
    key: function(skillLevel, rank) {
        var t = this.TIERS.indexOf(skillLevel);
        if (t < 0) return null;
        return t + (typeof rank === 'number' ? rank : 0.5) * this.COST_SPAN;
    },

    /**
     * Trade places in one school's layout.
     * @param {Array<Object>} placed - layout nodes {formId, x, y, gridIdx, isRoot, skillLevel,
     *        parentFormId}; changed in place. The lines are parentFormId's, the ones the saved
     *        tree gets (ClassicTreeOutput)
     * @param {function(string): Object|null} spellOf - formId -> scan spell
     * @param {number} spacing - tier spacing (world units)
     * @param {Object} [options] - { forwardOnly: true } refuses a trade that would leave more
     *        lines running toward the centre (a child nearer (0,0) than its parent) than before it
     * @returns {number} trades made
     */
    apply: function(placed, spellOf, spacing, options) {
        if (!placed || placed.length < 2 || !(spacing > 0)) return 0;
        var self = this;
        var byId = {}, i, j;
        for (i = 0; i < placed.length; i++) byId[placed[i].formId] = placed[i];

        // Lines at each spell (both ends placed)
        var links = {};
        for (i = 0; i < placed.length; i++) links[placed[i].formId] = [];
        for (i = 0; i < placed.length; i++) {
            var up = byId[placed[i].parentFormId];
            if (!up || up === placed[i]) continue;
            links[placed[i].formId].push(up);
            links[up.formId].push(placed[i]);
        }

        // One tier for both the rank and the key: the scan's, else the layout's
        var info = {};
        for (i = 0; i < placed.length; i++) {
            var sp = spellOf(placed[i].formId) || {};
            info[placed[i].formId] = { skillLevel: sp.skillLevel || placed[i].skillLevel || '', magickaCost: sp.magickaCost };
        }
        var ranks = this.costRanks(placed.map(function(n) { return n.formId; }), function(id) { return info[id]; });
        var keys = {};
        for (i = 0; i < placed.length; i++) {
            keys[placed[i].formId] = this.key(info[placed[i].formId].skillLevel, ranks[placed[i].formId]);
        }

        // Length of a spell's lines if it stood at (x, y), the line to `other` left out
        var lineLen = function(n, x, y, other) {
            var list = links[n.formId], sum = 0;
            for (var q = 0; q < list.length; q++) {
                if (list[q] === other) continue;
                var dx = list[q].x - x, dy = list[q].y - y;
                sum += Math.sqrt(dx * dx + dy * dy);
            }
            return sum;
        };

        // Lines of a and b that run toward the centre, with the two standing where they
        // are (traded false) or in each other's place (traded true); their own line once
        var forwardOnly = !!(options && options.forwardOnly);
        var inwardEps = this.INWARD_EPS;
        var ocx = options && options.center ? options.center.x : 0, ocy = options && options.center ? options.center.y : 0;
        var inwardLines = function(a, b, traded) {
            var radius = function(m) {
                var at = !traded ? m : (m === a ? b : (m === b ? a : m));
                var ax = at.x - ocx, ay = at.y - ocy;
                return Math.sqrt(ax * ax + ay * ay);
            };
            var count = 0;
            var pair = [a, b];
            for (var p = 0; p < 2; p++) {
                var n = pair[p], list = links[n.formId];
                for (var q = 0; q < list.length; q++) {
                    var m = list[q];
                    if (p === 1 && m === a) continue;
                    var child = n.parentFormId === m.formId ? n : m;
                    var parent = child === n ? m : n;
                    if (radius(child) < radius(parent) - inwardEps) count++;
                }
            }
            return count;
        };

        var reach = this.REACH * spacing, allow = this.ALLOW * spacing;
        var total = 0;
        for (var pass = 0; pass < this.PASSES; pass++) {
            var cells = {};
            for (i = 0; i < placed.length; i++) {
                var cn = placed[i];
                var ck = Math.floor(cn.x / reach) + ',' + Math.floor(cn.y / reach);
                (cells[ck] = cells[ck] || []).push(cn);
            }
            var trades = 0;
            for (i = 0; i < placed.length; i++) {
                var a = placed[i], ka = keys[a.formId];
                if (a.isRoot || ka === null) continue;
                var ra = Math.sqrt(a.x * a.x + a.y * a.y);
                var cx = Math.floor(a.x / reach), cy = Math.floor(a.y / reach);
                var best = null, bestGain = 0;
                for (var dx = -1; dx <= 1; dx++) {
                    for (var dy = -1; dy <= 1; dy++) {
                        var cell = cells[(cx + dx) + ',' + (cy + dy)];
                        if (!cell) continue;
                        for (j = 0; j < cell.length; j++) {
                            var b = cell[j], kb = keys[b.formId];
                            if (b === a || b.isRoot || kb === null || kb === ka) continue;
                            var ddx = b.x - a.x, ddy = b.y - a.y;
                            if (ddx * ddx + ddy * ddy > reach * reach) continue;
                            var rb = Math.sqrt(b.x * b.x + b.y * b.y);
                            if ((ka - kb) * (ra - rb) >= 0) continue;   // already in order
                            var delta = lineLen(a, b.x, b.y, b) + lineLen(b, a.x, a.y, a) -
                                        lineLen(a, a.x, a.y, b) - lineLen(b, b.x, b.y, a);
                            if (delta > allow) continue;
                            if (forwardOnly && inwardLines(a, b, true) > inwardLines(a, b, false)) continue;
                            var gain = (Math.abs(ka - kb) * Math.abs(ra - rb) - delta) / spacing;
                            if (gain > bestGain) { bestGain = gain; best = b; }
                        }
                    }
                }
                if (best) {
                    self._swap(a, best);
                    trades++;
                }
            }
            total += trades;
            if (!trades) break;
        }
        return total;
    },

    /**
     * "Avoid crossing", after the trades: two nearby spells of one school change places
     * when that leaves fewer of the school's lines crossing. A trade must take at least
     * one crossing away, so the passes end; with keepOrder it must not put a higher tier
     * nearer the centre than a lower one it was outside of, with forwardOnly not add a
     * line running toward the centre.
     * Cost: only spells on a crossing line are tried; each candidate pair tests its own lines
     * (a handful) against all the school's lines (a bounding box check first), so a pass is
     * O(crossed spells x neighbours x lines). Measured: about 0.4 s for 1427 spells with a JIT,
     * about 10 s without one (node --jitless) before the candidates were narrowed - avoidCrossing
     * stays off by default. A grid over the lines (layoutLineGrid.js) is the next step.
     * @param {Array<Object>} placed - as apply()
     * @param {number} spacing - tier spacing (world units)
     * @param {Object} [options] - { forwardOnly, keepOrder, spellOf }
     * @returns {{trades: number, before: number, after: number}} trades made, crossings before and after
     */
    untangle: function(placed, spacing, options) {
        var out = { trades: 0, before: 0, after: 0 };
        if (!placed || placed.length < 4 || !(spacing > 0)) return out;
        options = options || {};
        var byId = {}, i, j;
        for (i = 0; i < placed.length; i++) byId[placed[i].formId] = placed[i];
        var edges = [], own = {};
        for (i = 0; i < placed.length; i++) own[placed[i].formId] = [];
        for (i = 0; i < placed.length; i++) {
            var up = byId[placed[i].parentFormId];
            if (!up || up === placed[i]) continue;
            var e = { p: up, c: placed[i] };
            edges.push(e);
            own[up.formId].push(e);
            own[placed[i].formId].push(e);
        }
        if (edges.length < 2) return out;

        var cross = function(e, f) {
            if (e.p === f.p || e.p === f.c || e.c === f.p || e.c === f.c) return false;
            var ax = e.p.x, ay = e.p.y, bx = e.c.x, by = e.c.y;
            var o1 = (bx - ax) * (f.p.y - ay) - (by - ay) * (f.p.x - ax);
            var o2 = (bx - ax) * (f.c.y - ay) - (by - ay) * (f.c.x - ax);
            if (o1 * o2 >= 0) return false;
            var dx = f.c.x - f.p.x, dy = f.c.y - f.p.y;
            var o3 = dx * (ay - f.p.y) - dy * (ax - f.p.x);
            var o4 = dx * (by - f.p.y) - dy * (bx - f.p.x);
            return o3 * o4 < 0;
        };
        // Crossings on the lines of a and b (a line of both, and a pair of their lines, once)
        // The lines of a and b, each once (a stamp per call instead of new arrays and indexOf)
        var stamp = 0, mine = [];
        var linesOf = function(a, b) {
            stamp++;
            mine.length = 0;
            var lists = [own[a.formId], own[b.formId]];
            for (var l = 0; l < 2; l++) {
                for (var q = 0; q < lists[l].length; q++) {
                    var e0 = lists[l][q];
                    if (e0._stamp === stamp) continue;
                    e0._stamp = stamp;
                    mine.push(e0);
                }
            }
            return mine;
        };
        var crossingsAt = function(a, b) {
            linesOf(a, b);
            var count = 0;
            for (var m = 0; m < mine.length; m++) {
                var e1 = mine[m];
                var ex0 = Math.min(e1.p.x, e1.c.x), ex1 = Math.max(e1.p.x, e1.c.x);
                var ey0 = Math.min(e1.p.y, e1.c.y), ey1 = Math.max(e1.p.y, e1.c.y);
                for (var k = 0; k < edges.length; k++) {
                    var other = edges[k];
                    // A pair of a's and b's own lines once: the later one in `mine` skips the earlier
                    if (other === e1 || (other._stamp === stamp && mine.indexOf(other) < m)) continue;
                    if (Math.max(other.p.x, other.c.x) < ex0 || Math.min(other.p.x, other.c.x) > ex1 ||
                        Math.max(other.p.y, other.c.y) < ey0 || Math.min(other.p.y, other.c.y) > ey1) continue;
                    if (cross(e1, other)) count++;
                }
            }
            return count;
        };
        var total = function() {
            var count = 0;
            for (var a2 = 0; a2 < edges.length; a2++) for (var b2 = a2 + 1; b2 < edges.length; b2++) if (cross(edges[a2], edges[b2])) count++;
            return count;
        };
        var eps = this.INWARD_EPS;
        var ocx = options.center ? options.center.x : 0, ocy = options.center ? options.center.y : 0;
        var dist = function(n) { var dx = n.x - ocx, dy = n.y - ocy; return Math.sqrt(dx * dx + dy * dy); };
        var inwardAt = function(a, b) {
            linesOf(a, b);
            var count = 0;
            for (var m = 0; m < mine.length; m++) if (dist(mine[m].c) < dist(mine[m].p) - eps) count++;
            return count;
        };
        var keys = null;
        if (options.keepOrder) {
            var spellOf = options.spellOf || function() { return null; };
            var info = {};
            for (i = 0; i < placed.length; i++) {
                var sp = spellOf(placed[i].formId) || {};
                info[placed[i].formId] = { skillLevel: sp.skillLevel || placed[i].skillLevel || '', magickaCost: sp.magickaCost };
            }
            var ranks = this.costRanks(placed.map(function(n) { return n.formId; }), function(id) { return info[id]; });
            keys = {};
            for (i = 0; i < placed.length; i++) keys[placed[i].formId] = this.key(info[placed[i].formId].skillLevel, ranks[placed[i].formId]);
        }

        out.before = total();
        if (!out.before) return out;
        var reach = this.UNTANGLE_REACH * spacing;
        for (var pass = 0; pass < this.UNTANGLE_PASSES; pass++) {
            // Only a spell with a crossing line can take a crossing away by moving
            var crossed = {};
            for (var e1 = 0; e1 < edges.length; e1++) {
                for (var e2 = e1 + 1; e2 < edges.length; e2++) {
                    if (!cross(edges[e1], edges[e2])) continue;
                    crossed[edges[e1].p.formId] = crossed[edges[e1].c.formId] = true;
                    crossed[edges[e2].p.formId] = crossed[edges[e2].c.formId] = true;
                }
            }
            var cells = {};
            for (i = 0; i < placed.length; i++) {
                var ck = Math.floor(placed[i].x / reach) + ',' + Math.floor(placed[i].y / reach);
                (cells[ck] = cells[ck] || []).push(placed[i]);
            }
            var trades = 0;
            for (i = 0; i < placed.length; i++) {
                var a = placed[i];
                if (a.isRoot || !crossed[a.formId]) continue;
                var cx = Math.floor(a.x / reach), cy = Math.floor(a.y / reach);
                var best = null, bestGain = 0;
                for (var gx = -1; gx <= 1; gx++) {
                    for (var gy = -1; gy <= 1; gy++) {
                        var cell = cells[(cx + gx) + ',' + (cy + gy)];
                        if (!cell) continue;
                        for (j = 0; j < cell.length; j++) {
                            var b = cell[j];
                            if (b === a || b.isRoot) continue;
                            var ddx = b.x - a.x, ddy = b.y - a.y;
                            if (ddx * ddx + ddy * ddy > reach * reach) continue;
                            if (keys) {
                                var ka = keys[a.formId], kb = keys[b.formId];
                                var ra = dist(a), rb = dist(b);
                                // After the trade a stands at rb and b at ra: out of order if the higher key ends up nearer
                                if (ka !== null && kb !== null && (ka - kb) * (rb - ra) < 0) continue;
                            }
                            var was = crossingsAt(a, b);
                            if (!was) continue;
                            var inWas = options.forwardOnly ? inwardAt(a, b) : 0;
                            this._swap(a, b);
                            var now = crossingsAt(a, b);
                            var ok = now < was && (!options.forwardOnly || inwardAt(a, b) <= inWas);
                            this._swap(a, b);
                            if (ok && was - now > bestGain) { bestGain = was - now; best = b; }
                        }
                    }
                }
                if (best) { this._swap(a, best); trades++; }
            }
            out.trades += trades;
            if (!trades) break;
        }
        out.after = total();
        return out;
    },
    _swap: function(a, b) {
        var x = a.x, y = a.y, g = a.gridIdx;
        a.x = b.x; a.y = b.y; a.gridIdx = b.gridIdx;
        b.x = x; b.y = y; b.gridIdx = g;
    },

    /**
     * The saved tree's last step under "forward only": no branch runs toward the
     * centre. Walks each school from its roots, parents before children, and moves a
     * child that is nearer (0,0) than its parent straight out along its own ray, as far
     * past its parent as it was short of it (at least FORWARD_STEP), and the branch below
     * it by the same distance, so that branch keeps its shape. Its angle is kept, so it
     * stays in its school's sector; a spell is only ever moved outward, and past the
     * heart (the globe and its clearance) when the ray crosses it. Runs after the
     * declutter (which moves spells without regard to their lines' direction) on the final
     * coordinates, in JS only, whichever declutter ran. O(spells).
     * Limit: it can put a spell on top of another; separateOnArcs moves those apart.
     * Flat and unturned layouts have no centre to grow away from: left as they are.
     * @param {Object} output - the tree being saved ({ schools: { name: { nodes } }, globe, layoutMode, noRotate })
     * @param {Object} [options] - { heartClearance: world units kept clear round the globe (LayoutDeclutter.HEART_CLEARANCE) }
     * @returns {{moved: number, left: number}} spells moved, branches still inward (a loop in the data)
     */
    pushOutward: function(output, options) {
        var result = { moved: 0, left: 0 };
        if (!this._radial(output)) return result;
        var heart = this._heart(output, options);
        // Distances and rays from the heart's centre, the one the viewer draws (globe x, y)
        var cx = heart.x, cy = heart.y;
        var self = this, eps = this.INWARD_EPS, step = this.FORWARD_STEP;
        var radius = function(n) { var dx = n.x - cx, dy = n.y - cy; return Math.sqrt(dx * dx + dy * dy); };
        var visit = function(nodes, sector) {
            var byId = {}, hasParent = {}, i;
            for (i = 0; i < nodes.length; i++) byId[nodes[i].formId] = nodes[i];
            for (i = 0; i < nodes.length; i++) {
                var kids = nodes[i].children || [];
                for (var k = 0; k < kids.length; k++) if (byId[kids[k]] && !byId[kids[k]].isRoot) hasParent[kids[k]] = true;
            }
            var queue = [], seen = {}, lift = {};
            var walk = function() {
                for (var q = 0; q < queue.length; q++) {
                    var parent = queue[q], rp = radius(parent);
                    var children = parent.children || [];
                    for (var c = 0; c < children.length; c++) {
                        var child = byId[children[c]];
                        if (!child || child.isRoot) continue;
                        if (seen[child.formId]) {
                            if (radius(child) < rp - eps) result.left++;
                            continue;
                        }
                        seen[child.formId] = true;
                        var rc = radius(child), carried = lift[parent.formId] || 0, extra = 0;
                        // A child on the centre has no ray: it takes its parent's (or its school's middle)
                        var ux, uy;
                        if (rc > eps) { ux = (child.x - cx) / rc; uy = (child.y - cy) / rc; }
                        else if (rp > eps) { ux = (parent.x - cx) / rp; uy = (parent.y - cy) / rp; }
                        else if (sector) { ux = Math.cos(sector.mid); uy = Math.sin(sector.mid); }
                        else { result.left++; lift[child.formId] = carried; queue.push(child); continue; }
                        var target = rc + carried;
                        if (target < rp) {
                            // As far past the parent as it was short of it (at least FORWARD_STEP):
                            // a row of children pushed out stays spread, not stacked on one ring
                            var mirrored = rp + Math.max(step, rp - target);
                            extra = mirrored - target;
                            target = mirrored;
                        }
                        // Out of the heart (its centre is this walk's centre: past its radius)
                        if (target < heart.r + step) { extra += heart.r + step - target; target = heart.r + step; }
                        if (Math.abs(target - rc) > 0.005) {
                            child.x = Math.round((cx + ux * target) * 100) / 100;
                            child.y = Math.round((cy + uy * target) * 100) / 100;
                            // Rounding may not pull it back inside its parent's distance
                            if (radius(child) < rp) {
                                child.x = Math.round((cx + ux * (target + 0.01)) * 100) / 100;
                                child.y = Math.round((cy + uy * (target + 0.01)) * 100) / 100;
                            }
                            result.moved++;
                        }
                        lift[child.formId] = carried + extra;
                        queue.push(child);
                    }
                }
            };
            for (i = 0; i < nodes.length; i++) {
                if (!hasParent[nodes[i].formId]) { queue.push(nodes[i]); seen[nodes[i].formId] = true; }
            }
            walk();
            // A loop with no way in from a root: start it at its innermost spell
            for (;;) {
                var start = null;
                for (i = 0; i < nodes.length; i++) {
                    if (!seen[nodes[i].formId] && (!start || radius(nodes[i]) < radius(start))) start = nodes[i];
                }
                if (!start) break;
                seen[start.formId] = true;
                queue = [start];
                walk();
            }
        };
        for (var name in output.schools) {
            if (!output.schools.hasOwnProperty(name)) continue;
            var school = output.schools[name];
            if (!school || school.forwardOnly !== true) continue;   // set per school by ClassicLayout (not for inward growth)
            visit((school && school.nodes) || [], this._sectorOf(school));
        }
        return result;
    },

    /**
     * After pushOutward: spells it put on top of each other (in one school or two), or
     * on another branch's line (closer than lineClear to a line of their school they are
     * not an end of - what the declutter had cleared), move round the heart's centre,
     * each keeping its distance from it, so no branch's direction changes. Roots stay; a
     * spell stays inside its school's sector and out of the heart. Spells and lines are
     * found through grids of cells, O(spells + lines) a round.
     * @param {Object} output - as pushOutward
     * @param {number} minDist - centres nearer than this touch (world units)
     * @param {Object} [options] - as pushOutward, and { lineClear: world units (LayoutDeclutter.LINE_CLEAR) }
     * @returns {number} pairs touching plus spells on a line after the last round
     */
    separateOnArcs: function(output, minDist, options) {
        if (!this._radial(output) || !(minDist > 0)) return 0;
        var heart = this._heart(output, options);
        var lineClear = options && options.lineClear > 0 ? options.lineClear : 0;
        var all = [], edges = [], name, i, j, k;
        for (name in output.schools) {
            if (!output.schools.hasOwnProperty(name)) continue;
            var school = output.schools[name];
            if (!school || school.forwardOnly !== true) continue;
            var sector = this._sectorOf(school);
            var nodes = (school && school.nodes) || [];
            var byId = {};
            for (i = 0; i < nodes.length; i++) {
                var item = { n: nodes[i], sector: sector, school: name };
                byId[nodes[i].formId] = item;
                all.push(item);
            }
            for (i = 0; i < nodes.length; i++) {
                var kids = nodes[i].children || [];
                for (k = 0; k < kids.length; k++) if (byId[kids[k]]) edges.push({ a: byId[nodes[i].formId], b: byId[kids[k]], school: name });
            }
        }
        var min2 = minDist * minDist, left = 0;
        var lineCell = lineClear * 2;
        for (var round = 0; round < this.ARC_ROUNDS; round++) {
            var cells = {};
            for (i = 0; i < all.length; i++) {
                var ck = Math.floor(all[i].n.x / minDist) + ',' + Math.floor(all[i].n.y / minDist);
                (cells[ck] = cells[ck] || []).push(i);
            }
            left = 0;
            var moved = false;
            for (i = 0; i < all.length; i++) {
                var a = all[i];
                var gx0 = Math.floor(a.n.x / minDist), gy0 = Math.floor(a.n.y / minDist);
                for (var gx = -1; gx <= 1; gx++) {
                    for (var gy = -1; gy <= 1; gy++) {
                        var cell = cells[(gx0 + gx) + ',' + (gy0 + gy)];
                        if (!cell) continue;
                        for (j = 0; j < cell.length; j++) {
                            if (cell[j] <= i) continue;
                            var b = all[cell[j]];
                            var dx = b.n.x - a.n.x, dy = b.n.y - a.n.y;
                            var d2 = dx * dx + dy * dy;
                            if (d2 >= min2) continue;
                            left++;
                            // b goes the way it already lies from a, round the centre (by index when on one ray)
                            var crossZ = (a.n.x - heart.x) * (b.n.y - heart.y) - (a.n.y - heart.y) * (b.n.x - heart.x);
                            var dir = Math.abs(crossZ) > 1e-6 ? (crossZ > 0 ? 1 : -1) : 1;
                            var need = (minDist - Math.sqrt(d2)) / 2 + 0.5;
                            if (!a.n.isRoot && this._turn(a.n, -dir * need, a.sector, heart)) moved = true;
                            if (!b.n.isRoot && this._turn(b.n, dir * need, b.sector, heart)) moved = true;
                        }
                    }
                }
            }
            if (lineClear > 0 && edges.length) {
                var lines = {};
                for (k = 0; k < edges.length; k++) {
                    var e = edges[k];
                    var x0 = Math.floor(Math.min(e.a.n.x, e.b.n.x) / lineCell), x1 = Math.floor(Math.max(e.a.n.x, e.b.n.x) / lineCell);
                    var y0 = Math.floor(Math.min(e.a.n.y, e.b.n.y) / lineCell), y1 = Math.floor(Math.max(e.a.n.y, e.b.n.y) / lineCell);
                    if ((x1 - x0 + 1) * (y1 - y0 + 1) > this.MAX_LINE_CELLS) continue;   // a line across the tree: left to the declutter's own cap
                    for (var lx = x0; lx <= x1; lx++) for (var ly = y0; ly <= y1; ly++) (lines[lx + ',' + ly] = lines[lx + ',' + ly] || []).push(e);
                }
                for (i = 0; i < all.length; i++) {
                    var s = all[i];
                    if (s.n.isRoot) continue;
                    var near = lines[Math.floor(s.n.x / lineCell) + ',' + Math.floor(s.n.y / lineCell)];
                    if (!near) continue;
                    for (k = 0; k < near.length; k++) {
                        var ln = near[k];
                        if (ln.school !== s.school || ln.a === s || ln.b === s) continue;
                        var dl = this._segDist(s.n.x, s.n.y, ln.a.n, ln.b.n);
                        if (dl >= lineClear) continue;
                        left++;
                        // Round the centre to whichever side leaves it farther from that line
                        var push = lineClear - dl + 0.5, ox = s.n.x, oy = s.n.y, best = 0, bestDist = dl;
                        for (var sign = -1; sign <= 1; sign += 2) {
                            if (!this._turn(s.n, sign * push, s.sector, heart)) continue;
                            var nd = this._segDist(s.n.x, s.n.y, ln.a.n, ln.b.n);
                            if (nd > bestDist) { bestDist = nd; best = sign; }
                            s.n.x = ox; s.n.y = oy;
                        }
                        if (best && this._turn(s.n, best * push, s.sector, heart)) moved = true;
                        break;
                    }
                }
            }
            if (!left || !moved) break;
        }
        return left;
    },

    /** Distance from (px, py) to the segment a-b (end points included). */
    _segDist: function(px, py, a, b) {
        var vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy;
        var tt = l2 > 0 ? ((px - a.x) * vx + (py - a.y) * vy) / l2 : 0;
        tt = tt < 0 ? 0 : (tt > 1 ? 1 : tt);
        var dx = px - (a.x + vx * tt), dy = py - (a.y + vy * tt);
        return Math.sqrt(dx * dx + dy * dy);
    },

    /** False for a layout with no centre to grow away from (flat, unturned) or no schools. */
    _radial: function(output) {
        return !!(output && output.schools && output.layoutMode !== 'flat' && output.noRotate !== true);
    },

    /** The globe and the room kept round it, as LayoutDeclutter keeps it ({x, y, r}). */
    _heart: function(output, options) {
        var g = (output && output.globe) || {};
        var num = function(v, fallback) { return typeof v === 'number' && isFinite(v) ? v : fallback; };
        var clearance = options && typeof options.heartClearance === 'number' ? options.heartClearance : 0;
        return { x: num(g.x, 0), y: num(g.y, 0), r: num(g.radius, 45) + clearance };
    },

    /** A school's sector in radians ({lo, span, mid}), or null without start/endAngle. */
    _sectorOf: function(school) {
        if (!school || typeof school.startAngle !== 'number' || typeof school.endAngle !== 'number') return null;
        var lo = school.startAngle * Math.PI / 180;
        var span = (school.endAngle - school.startAngle) * Math.PI / 180;
        var full = 2 * Math.PI;
        span = ((span % full) + full) % full;
        if (!(span > 0)) return null;
        return { lo: lo, span: span, mid: lo + span / 2 };
    },

    /**
     * Move a spell `arc` world units round the heart's centre (its distance from it kept),
     * clamped inside its sector; not into the heart. Returns whether it moved.
     */
    _turn: function(n, arc, sector, heart) {
        var cx = heart ? heart.x : 0, cy = heart ? heart.y : 0;
        var rx = n.x - cx, ry = n.y - cy;
        var r = Math.sqrt(rx * rx + ry * ry);
        if (!arc || r < 1) return false;
        var angle = Math.atan2(ry, rx) + arc / r;
        if (sector) {
            var full = 2 * Math.PI;
            var rel = (((angle - sector.lo) % full) + full) % full;
            if (rel > sector.span) {
                // Past one edge: to the nearer one
                rel = (rel - sector.span < full - rel) ? sector.span : 0;
            }
            angle = sector.lo + rel;
        }
        var x = Math.round((cx + Math.cos(angle) * r) * 100) / 100, y = Math.round((cy + Math.sin(angle) * r) * 100) / 100;
        if (heart && r < heart.r) return false;
        if (Math.abs(x - n.x) < 0.005 && Math.abs(y - n.y) < 0.005) return false;
        n.x = x;
        n.y = y;
        return true;
    }
};
if (typeof window !== 'undefined') window.ClassicRadialOrder = ClassicRadialOrder;
