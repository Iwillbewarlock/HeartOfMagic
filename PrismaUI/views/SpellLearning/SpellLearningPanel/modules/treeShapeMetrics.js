/**
 * TreeShapeMetrics - measures crossings, inward branches, placement coverage and per-school room
 * on both the Classic preview layout (_layoutData, parentFormId links) and the saved tree output
 * (output, children links), using one normalized representation and spatial-hashed segment checks.
 *
 * Crossings count straight parent->child segments across ALL schools (both within-school and
 * cross-school) that share no endpoint and properly intersect or overlap. School bridges and
 * locks are not counted. Curved edge rendering may look slightly different from straight segments.
 *
 * Pure JS (Node + Ultralight safe). Large trees can run incrementally across frames via
 * measureAsync() with generation cancellation so dragging sliders never blocks the UI thread.
 */

var TreeShapeMetrics = {

    EPS: 1e-6,
    INWARD_TOLERANCE: 0.01,   // matches ClassicRadialOrder.INWARD_EPS
    CELL_SIZE: 120,
    CHUNK_EDGES: 200,
    MAX_CELL_SPAN: 8,

    _orient: function (a, b, c) {
        return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    },

    _onSegment: function (a, b, p) {
        var eps = this.EPS;
        return Math.min(a.x, b.x) - eps <= p.x && p.x <= Math.max(a.x, b.x) + eps &&
               Math.min(a.y, b.y) - eps <= p.y && p.y <= Math.max(a.y, b.y) + eps;
    },

    /** Proper intersection or collinear overlap/touch between segments sharing no endpoint. */
    segmentsCross: function (p1, p2, p3, p4) {
        var eps = this.EPS;
        // Fast AABB reject
        if (Math.max(p1.x, p2.x) + eps < Math.min(p3.x, p4.x) ||
            Math.max(p3.x, p4.x) + eps < Math.min(p1.x, p2.x) ||
            Math.max(p1.y, p2.y) + eps < Math.min(p3.y, p4.y) ||
            Math.max(p3.y, p4.y) + eps < Math.min(p1.y, p2.y)) {
            return false;
        }
        var d1 = this._orient(p3, p4, p1);
        var d2 = this._orient(p3, p4, p2);
        var d3 = this._orient(p1, p2, p3);
        var d4 = this._orient(p1, p2, p4);
        if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
            ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) {
            return true;
        }
        if (Math.abs(d1) <= eps && this._onSegment(p3, p4, p1)) return true;
        if (Math.abs(d2) <= eps && this._onSegment(p3, p4, p2)) return true;
        if (Math.abs(d3) <= eps && this._onSegment(p1, p2, p3)) return true;
        if (Math.abs(d4) <= eps && this._onSegment(p1, p2, p4)) return true;
        return false;
    },

    /**
     * Normalize either a preview layout ({ schools: { S: { nodes: [{ formId, parentFormId, x, y }] } }, stats })
     * or a saved tree output ({ schools: { S: { nodes: [{ formId, children, x, y }] } }, globe, layoutMode })
     * into a single { source, edges, placed, target, forcePlaced, centre, flat, inwardMode, schools } object.
     */
    normalize: function (input, opts) {
        opts = opts || {};
        var source = opts.source === 'saved' ? 'saved' : 'preview';
        var stats = opts.stats || (input && input.stats) || null;
        var flat = !!(opts.flat || (stats && stats.flat) ||
            (input && (input.layoutMode === 'flat' || input.noRotate === true)));
        var inwardMode = !!(opts.inwardMode || (stats && stats.inwardMode));
        var globe = opts.centre || (input && input.globe) || { x: 0, y: 0 };
        var centre = {
            x: typeof globe.x === 'number' && isFinite(globe.x) ? globe.x : 0,
            y: typeof globe.y === 'number' && isFinite(globe.y) ? globe.y : 0
        };

        var edges = [];
        var placedTotal = 0;
        var targetTotal = 0;
        var forceTotal = 0;
        var schoolRows = [];
        var schoolsObj = (input && input.schools) || {};
        var schoolNames = Object.keys(schoolsObj).sort();

        for (var si = 0; si < schoolNames.length; si++) {
            var sName = schoolNames[si];
            var school = schoolsObj[sName] || {};
            var nodes = Array.isArray(school.nodes) ? school.nodes : [];
            var byId = {};
            var i;
            for (i = 0; i < nodes.length; i++) {
                var n = nodes[i];
                if (n && n.formId) byId[n.formId] = n;
            }

            // Detect edge format per school: saved trees carry children[], preview layouts carry parentFormId
            var hasChildren = false;
            for (i = 0; i < nodes.length; i++) {
                if (nodes[i] && Array.isArray(nodes[i].children) && nodes[i].children.length > 0) {
                    hasChildren = true;
                    break;
                }
            }

            var validPt = function (pt) {
                return pt && typeof pt.x === 'number' && typeof pt.y === 'number' && isFinite(pt.x) && isFinite(pt.y);
            };
            var seenEdge = {};
            if (hasChildren) {
                for (i = 0; i < nodes.length; i++) {
                    var parent = nodes[i];
                    if (!parent || !Array.isArray(parent.children)) continue;
                    for (var ci = 0; ci < parent.children.length; ci++) {
                        var cid = parent.children[ci];
                        var child = byId[cid];
                        if (!child || child === parent) continue;
                        if (!validPt(parent) || !validPt(child)) continue;
                        var ek = sName + '|' + parent.formId + '->' + child.formId;
                        if (seenEdge[ek]) continue;
                        seenEdge[ek] = true;
                        edges.push({ a: parent, b: child, school: sName });
                    }
                }
            } else {
                for (i = 0; i < nodes.length; i++) {
                    var node = nodes[i];
                    if (!node || !node.parentFormId) continue;
                    var par = byId[node.parentFormId];
                    if (!par || par === node) continue;
                    if (!validPt(par) || !validPt(node)) continue;
                    var ek2 = sName + '|' + par.formId + '->' + node.formId;
                    if (seenEdge[ek2]) continue;
                    seenEdge[ek2] = true;
                    edges.push({ a: par, b: node, school: sName });
                }
            }

            var st = (stats && stats.schools && stats.schools[sName]) || null;
            var placed = nodes.length;
            var target = st && typeof st.target === 'number' ? st.target : placed;
            var available = st && typeof st.availableGridPoints === 'number' ? st.availableGridPoints : 0;
            var added = st && typeof st.addedGridPoints === 'number' ? st.addedGridPoints : 0;
            var forced = st && typeof st.forcePlaced === 'number' ? st.forcePlaced : 0;

            placedTotal += placed;
            targetTotal += target;
            forceTotal += forced;

            schoolRows.push({
                name: sName,
                placed: placed,
                target: target,
                available: available,
                added: added,
                forcePlaced: forced,
                ratio: available > 0 ? (target / available) : (target > 0 ? 1 : 0)
            });
        }

        return {
            source: source,
            edges: edges,
            placed: placedTotal,
            target: targetTotal,
            forcePlaced: forceTotal,
            centre: centre,
            flat: flat,
            inwardMode: inwardMode,
            schools: schoolRows
        };
    },

    /** Count inward branches on normalized edges (null for Flat or Inward growth). */
    _countInward: function (norm) {
        if (norm.flat || norm.inwardMode) return null;
        var cx = norm.centre.x;
        var cy = norm.centre.y;
        var tol = this.INWARD_TOLERANCE;
        var inward = 0;
        for (var i = 0; i < norm.edges.length; i++) {
            var e = norm.edges[i];
            if (e.b.isRoot) continue;
            var rp = Math.hypot(e.a.x - cx, e.a.y - cy);
            var rc = Math.hypot(e.b.x - cx, e.b.y - cy);
            if (rc < rp - tol) inward++;
        }
        return inward;
    },

    /**
     * Build a spatial grid over ALL edges (no length cap so long edges are never missed).
     * Edges spanning more than MAX_CELL_SPAN cells in either axis go to an overflow bucket
     * that is tested against every other edge.
     */
    _buildSpatialIndex: function (edges) {
        var cell = this.CELL_SIZE;
        var maxSpan = this.MAX_CELL_SPAN;
        var buckets = {};
        var overflow = [];
        var edgeCells = new Array(edges.length);

        for (var i = 0; i < edges.length; i++) {
            var e = edges[i];
            var x0 = Math.floor(Math.min(e.a.x, e.b.x) / cell);
            var x1 = Math.floor(Math.max(e.a.x, e.b.x) / cell);
            var y0 = Math.floor(Math.min(e.a.y, e.b.y) / cell);
            var y1 = Math.floor(Math.max(e.a.y, e.b.y) / cell);
            if ((x1 - x0) > maxSpan || (y1 - y0) > maxSpan || !isFinite(x0) || !isFinite(y0)) {
                overflow.push(i);
                edgeCells[i] = null;
                continue;
            }
            var keys = [];
            for (var cx = x0; cx <= x1; cx++) {
                for (var cy = y0; cy <= y1; cy++) {
                    var k = cx + ',' + cy;
                    keys.push(k);
                    if (!buckets[k]) buckets[k] = [i];
                    else buckets[k].push(i);
                }
            }
            edgeCells[i] = keys;
        }
        return { buckets: buckets, overflow: overflow, edgeCells: edgeCells };
    },

    /** Count crossings for edge range [from, to) using the spatial index (deduped by j > i). */
    _countRange: function (edges, index, from, to, seenStamp) {
        var crossings = 0;
        var buckets = index.buckets;
        var overflow = index.overflow;
        var edgeCells = index.edgeCells;

        for (var i = from; i < to; i++) {
            var e = edges[i];
            var stamp = i + 1;
            var keys = edgeCells[i];

            if (keys === null) {
                // Overflow edge: test against every j > i
                for (var j = i + 1; j < edges.length; j++) {
                    var f = edges[j];
                    if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
                    if (this.segmentsCross(e.a, e.b, f.a, f.b)) crossings++;
                }
                continue;
            }

            // Test against edges sharing any grid cell (with j > i)
            for (var ki = 0; ki < keys.length; ki++) {
                var list = buckets[keys[ki]];
                if (!list) continue;
                for (var bi = 0; bi < list.length; bi++) {
                    var j2 = list[bi];
                    if (j2 <= i || seenStamp[j2] === stamp) continue;
                    seenStamp[j2] = stamp;
                    var f2 = edges[j2];
                    if (e.a === f2.a || e.a === f2.b || e.b === f2.a || e.b === f2.b) continue;
                    if (this.segmentsCross(e.a, e.b, f2.a, f2.b)) crossings++;
                }
            }

            // Also test against overflow edges with j > i
            for (var oi = 0; oi < overflow.length; oi++) {
                var oj = overflow[oi];
                if (oj <= i || seenStamp[oj] === stamp) continue;
                seenStamp[oj] = stamp;
                var f3 = edges[oj];
                if (e.a === f3.a || e.a === f3.b || e.b === f3.a || e.b === f3.b) continue;
                if (this.segmentsCross(e.a, e.b, f3.a, f3.b)) crossings++;
            }
        }
        return crossings;
    },

    /** Synchronous full measurement (Node tests and small trees). */
    measure: function (input, opts) {
        var norm = this.normalize(input, opts);
        var index = this._buildSpatialIndex(norm.edges);
        var seenStamp = new Int32Array(norm.edges.length);
        var crossings = this._countRange(norm.edges, index, 0, norm.edges.length, seenStamp);
        var inward = this._countInward(norm);
        return {
            source: norm.source,
            placed: norm.placed,
            target: norm.target,
            branches: norm.edges.length,
            crossings: crossings,
            inward: inward,
            forcePlaced: norm.forcePlaced,
            flat: norm.flat,
            inwardMode: norm.inwardMode,
            schools: norm.schools
        };
    },

    /**
     * Frame-sliced measurement so large trees (3000+ edges) never block Ultralight.
     * Cancels automatically if isCurrent() returns false before finishing.
     */
    measureAsync: function (input, opts, isCurrent, onDone) {
        var self = this;
        var norm = this.normalize(input, opts);
        if (norm.edges.length <= this.CHUNK_EDGES || typeof requestAnimationFrame !== 'function') {
            if (!isCurrent || isCurrent()) onDone(this.measure(input, opts));
            return;
        }
        var index = this._buildSpatialIndex(norm.edges);
        var seenStamp = new Int32Array(norm.edges.length);
        var cursor = 0;
        var crossings = 0;
        var inward = this._countInward(norm);

        function step() {
            if (isCurrent && !isCurrent()) return;
            var end = Math.min(norm.edges.length, cursor + self.CHUNK_EDGES);
            crossings += self._countRange(norm.edges, index, cursor, end, seenStamp);
            cursor = end;
            if (cursor < norm.edges.length) {
                requestAnimationFrame(step);
                return;
            }
            if (!isCurrent || isCurrent()) {
                onDone({
                    source: norm.source,
                    placed: norm.placed,
                    target: norm.target,
                    branches: norm.edges.length,
                    crossings: crossings,
                    inward: inward,
                    forcePlaced: norm.forcePlaced,
                    flat: norm.flat,
                    inwardMode: norm.inwardMode,
                    schools: norm.schools
                });
            }
        }
        requestAnimationFrame(step);
    }
};

if (typeof module !== 'undefined' && module.exports) module.exports = TreeShapeMetrics;
