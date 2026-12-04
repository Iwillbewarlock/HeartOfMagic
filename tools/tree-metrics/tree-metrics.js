#!/usr/bin/env node
/**
 * Measures a saved spell tree (spell_tree.json, the declutter's final coordinates):
 * how many branches cross, how many run toward the centre, and what is missing.
 *
 *   node tools/tree-metrics/tree-metrics.js <spell_tree.json> [--json]
 *
 * A branch is one parent -> child line taken from a node's `children` (what the
 * viewer draws). Locks and school bridges are not counted. Two branches cross when
 * they share no end point and their segments properly intersect or overlap on a
 * line. Only branches of one school are compared with each other, O(E^2) per school
 * (1,500 branches: about a million tests, well under a second).
 * A branch runs inward when the child is nearer the globe centre than its parent
 * (flat trees have no centre: reported as n/a).
 */
'use strict';

var fs = require('fs');

var EPS = 1e-6;
/** A child this much nearer the centre than its parent counts as inward (saved coordinates are rounded to 0.01) */
var INWARD_TOLERANCE = 0.02;
/** A spell this near a line of its school it is not an end of sits on that line (LayoutDeclutter.LINE_CLEAR) */
var LINE_CLEAR = 20;

function segDist(p, a, b) {
    var vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy;
    var t = l2 > 0 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

function orient(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a, b, p) {
    return Math.min(a.x, b.x) - EPS <= p.x && p.x <= Math.max(a.x, b.x) + EPS &&
           Math.min(a.y, b.y) - EPS <= p.y && p.y <= Math.max(a.y, b.y) + EPS;
}

/** Proper intersection, or a touch / overlap between branches that share no end point */
function segmentsCross(p1, p2, p3, p4) {
    var d1 = orient(p3, p4, p1), d2 = orient(p3, p4, p2);
    var d3 = orient(p1, p2, p3), d4 = orient(p1, p2, p4);
    if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
        ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
    if (Math.abs(d1) <= EPS && onSegment(p3, p4, p1)) return true;
    if (Math.abs(d2) <= EPS && onSegment(p3, p4, p2)) return true;
    if (Math.abs(d3) <= EPS && onSegment(p1, p2, p3)) return true;
    if (Math.abs(d4) <= EPS && onSegment(p1, p2, p4)) return true;
    return false;
}

function measureSchool(name, school, centre, flat) {
    var nodes = school.nodes || [];
    var byId = {};
    var duplicates = 0;
    nodes.forEach(function (n) {
        if (byId[n.formId]) duplicates++;
        byId[n.formId] = n;
    });

    var edges = [];
    var missingRefs = 0;
    nodes.forEach(function (parent) {
        (parent.children || []).forEach(function (cid) {
            var child = byId[cid];
            if (!child) { missingRefs++; return; }
            edges.push({ a: parent, b: child });
        });
    });
    nodes.forEach(function (n) {
        (n.prerequisites || []).forEach(function (pid) { if (!byId[pid]) missingRefs++; });
    });

    var crossings = 0;
    for (var i = 0; i < edges.length; i++) {
        var e = edges[i];
        for (var j = i + 1; j < edges.length; j++) {
            var f = edges[j];
            if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
            if (segmentsCross(e.a, e.b, f.a, f.b)) crossings++;
        }
    }

    var inward = null;
    if (!flat) {
        inward = 0;
        edges.forEach(function (e) {
            if (e.b.isRoot) return; // a root drawn as some spell's child (several roots per school)
            var rp = Math.hypot(e.a.x - centre.x, e.a.y - centre.y);
            var rc = Math.hypot(e.b.x - centre.x, e.b.y - centre.y);
            if (rc < rp - INWARD_TOLERANCE) inward++;
        });
    }

    // Spells sitting on another branch's line, O(spells x branches) per school
    var onLine = 0;
    nodes.forEach(function (n) {
        for (var k = 0; k < edges.length; k++) {
            var e = edges[k];
            if (e.a === n || e.b === n) continue;
            if (segDist(n, e.a, e.b) < LINE_CLEAR) { onLine++; return; }
        }
    });

    var roots = nodes.filter(function (n) { return n.isRoot; }).length;
    var startsNotRoot = nodes.filter(function (n) {
        return !n.isRoot && !(n.prerequisites || []).length;
    }).length;
    var childCounts = nodes.map(function (n) { return (n.children || []).length; });
    var hasParent = {};
    edges.forEach(function (e) { hasParent[e.b.formId] = true; });
    var rootDrawnAsChild = nodes.filter(function (n) { return n.isRoot && hasParent[n.formId]; }).length;

    return {
        school: name,
        spells: nodes.length,
        branches: edges.length,
        crossings: crossings,
        inward: inward,
        onLine: onLine,
        roots: roots,
        startsNotRoot: startsNotRoot,
        rootDrawnAsChild: rootDrawnAsChild,
        maxChildren: childCounts.length ? Math.max.apply(null, childCounts) : 0,
        missingRefs: missingRefs,
        duplicates: duplicates
    };
}

function measureTree(tree) {
    var flat = tree.layoutMode === 'flat' || tree.noRotate === true;
    var centre = { x: (tree.globe && tree.globe.x) || 0, y: (tree.globe && tree.globe.y) || 0 };
    var schools = Object.keys(tree.schools || {}).sort().map(function (name) {
        return measureSchool(name, tree.schools[name], centre, flat);
    });
    var total = { school: 'TOTAL' };
    ['spells', 'branches', 'crossings', 'onLine', 'roots', 'startsNotRoot', 'rootDrawnAsChild', 'missingRefs', 'duplicates']
        .forEach(function (k) { total[k] = schools.reduce(function (s, r) { return s + r[k]; }, 0); });
    total.inward = flat ? null : schools.reduce(function (s, r) { return s + r.inward; }, 0);
    total.maxChildren = schools.reduce(function (m, r) { return Math.max(m, r.maxChildren); }, 0);
    return { layoutMode: tree.layoutMode || null, seed: tree.seed || null, config: tree.config || null, schools: schools, total: total };
}

function printTable(result) {
    var cols = ['school', 'spells', 'branches', 'crossings', 'inward', 'onLine', 'roots', 'startsNotRoot',
                'rootDrawnAsChild', 'maxChildren', 'missingRefs', 'duplicates'];
    var rows = result.schools.concat([result.total]).map(function (r) {
        return cols.map(function (c) { return r[c] === null ? 'n/a' : String(r[c]); });
    });
    var widths = cols.map(function (c, i) {
        return Math.max(c.length, Math.max.apply(null, rows.map(function (r) { return r[i].length; })));
    });
    var line = function (cells) {
        return cells.map(function (s, i) { return i === 0 ? s.padEnd(widths[i]) : s.padStart(widths[i]); }).join('  ');
    };
    console.log('layoutMode=' + result.layoutMode + ' seed=' + result.seed + ' config=' + JSON.stringify(result.config));
    console.log(line(cols));
    rows.forEach(function (r) { console.log(line(r)); });
}

function main(argv) {
    var path = argv.filter(function (a) { return a.indexOf('--') !== 0; })[0];
    if (!path) {
        console.error('usage: node tree-metrics.js <spell_tree.json> [--json]');
        return 2;
    }
    var tree;
    try {
        tree = JSON.parse(fs.readFileSync(path, 'utf8'));
    } catch (e) {
        console.error('tree-metrics: cannot read "' + path + '" as a spell tree (' + e.message + '). Pass the saved spell_tree.json.');
        return 2;
    }
    if (!tree || typeof tree.schools !== 'object') {
        console.error('tree-metrics: "' + path + '" has no "schools" object, so it is not a saved spell tree.');
        return 2;
    }
    var result = measureTree(tree);
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(result, null, 2));
    else printTable(result);
    return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { measureTree: measureTree, segmentsCross: segmentsCross, printTable: printTable };
