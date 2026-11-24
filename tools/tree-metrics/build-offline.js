#!/usr/bin/env node
/**
 * Builds a spell tree outside the game, the way the panel's Build + Apply do, and
 * measures it (tree-metrics.js):
 *
 *   scan spells -> treebuilder-test.exe (the C++ classic builder) -> ClassicLayout
 *   -> ClassicTreeOutput -> SchoolBridges -> LayoutDeclutter (the JS twin) -> metrics
 *
 *   node tools/tree-metrics/build-offline.js --scan <spell_scan_output.json>
 *        [--like <spell_tree.json>]   only the spells that tree holds (the game's scan filters)
 *        [--preset <scanner preset>]  default SKSE/Plugins/SpellLearning/presets/scanner/DEFAULT.json
 *        [--set key=value ...]        classic.<k>, sun.<k>, flat.<k>, builder.<k>, mode=sun|flat,
 *                                     globeX, globeY, globeRadius, gridReference  (value: JSON, or a bare word)
 *        [--seed <n>]                 C++ seed, default 42 (0 would be a time seed)
 *        [--size <px>]                the preview canvas the grid is worked out on, default 400
 *                                     (TreePreviewHidden.FALLBACK_SIZE: the build at game start)
 *        [--stages]                   also measure after placing (no trades) and after the trades (no declutter)
 *        [--cppOut <file>]            also save the C++ builder's tree (before the layout)
 *        [--out <tree.json>] [--json] [--quiet]
 *
 * Not the game's path in three known ways, so compare runs of this tool with each
 * other, not with a tree saved by the game: the declutter is the JS twin (the game
 * asks C++ first), PreReqMaster's locks are not run, and the scan filters are only
 * reproduced through --like.
 */
'use strict';

var fs = require('fs');
var os = require('os');
var path = require('path');
var vm = require('vm');
var childProcess = require('child_process');
var metrics = require('./tree-metrics.js');

var REPO = path.resolve(__dirname, '..', '..');
var PANEL = path.join(REPO, 'PrismaUI', 'views', 'SpellLearning', 'SpellLearningPanel');
var BUILDER_EXE = path.join(REPO, 'build', 'tools', 'Release', 'treebuilder-test.exe');
var DEFAULT_PRESET = path.join(REPO, 'SKSE', 'Plugins', 'SpellLearning', 'presets', 'scanner', 'DEFAULT.json');
var DEFAULT_SEED = 42;
var DEFAULT_CANVAS = 400;
var BUILDER_TIMEOUT_MS = 10 * 60 * 1000;

/** In index.html's order; only what the build path needs */
var MODULES = [
    'modules/constants.js', 'modules/colorUtils.js', 'modules/treePreviewUtils.js',
    'modules/sunGridLinear.js', 'modules/sunGridEqualArea.js', 'modules/sunGridFibonacci.js', 'modules/sunGridSquare.js',
    'modules/treePreviewSun.js', 'modules/treePreviewFlat.js', 'modules/treePreview.js', 'modules/treePreviewHidden.js',
    'modules/schoolBridges.js', 'modules/layoutLineClear.js', 'modules/layoutLineGrid.js', 'modules/layoutDeclutter.js',
    'modules/treeCore.js',
    'modules/classic/classicThemeEngine.js', 'modules/classic/classicRadialOrder.js', 'modules/classic/classicLayout.js',
    'modules/classic/classicBuildRequest.js', 'modules/classic/classicTreeOutput.js'
];

function fail(message) {
    console.error('build-offline: ' + message);
    process.exit(2);
}

function parseArgs(argv) {
    var opts = { set: [], seed: DEFAULT_SEED, size: DEFAULT_CANVAS, preset: DEFAULT_PRESET };
    for (var i = 0; i < argv.length; i++) {
        var a = argv[i];
        if (a === '--json' || a === '--quiet' || a === '--stages') { opts[a.slice(2)] = true; continue; }
        var name = a.slice(2);
        if (a.indexOf('--') !== 0 || ['scan', 'like', 'preset', 'set', 'seed', 'size', 'out', 'cppOut'].indexOf(name) < 0) {
            fail('unknown argument "' + a + '". See the header of this file for the options.');
        }
        var value = argv[++i];
        if (value === undefined) fail('--' + name + ' needs a value.');
        if (name === 'set') opts.set.push(value);
        else if (name === 'seed' || name === 'size') {
            opts[name] = Number(value);
            if (!isFinite(opts[name]) || opts[name] <= 0) fail('--' + name + ' must be a number above 0, got "' + value + '".');
        } else opts[name] = value;
    }
    if (!opts.scan) fail('--scan <spell_scan_output.json> is required.');
    return opts;
}

function readJson(file, what) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        fail('cannot read ' + what + ' "' + file + '": ' + e.message);
    }
}

function parseValue(text) {
    try { return JSON.parse(text); } catch (e) { return text; }
}

/** The panel's globals, as far as the build path touches them */
function setUpGlobals(quiet) {
    global.window = global;
    global.document = {
        getElementById: function () { return null; },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
        addEventListener: function () {},
        createElement: function () { return { getContext: function () { return null; }, style: {} }; }
    };
    global.settings = { selectedRoots: {}, schoolColors: {} };
    global.state = { lastSpellData: null };
    global.t = function (key) { return key; };
    global.tOr = function (key, params, fallback) { return fallback; };
    if (quiet) {
        global.__log = console.log;
        console.log = function () {};
        console.warn = function () {};
    }
}

function loadModules() {
    MODULES.forEach(function (rel) {
        var file = path.join(PANEL, rel);
        vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
    });
    // `var X = {...}` at a script's top level is a global of this context; `const`/`let` are too, but not on `global`
    return vm.runInThisContext('({ TreePreview: TreePreview, TreePreviewSun: TreePreviewSun, TreePreviewFlat: TreePreviewFlat,' +
        ' TreePreviewHidden: TreePreviewHidden, TreeCore: TreeCore, ClassicLayout: ClassicLayout,' +
        ' ClassicRadialOrder: ClassicRadialOrder, ClassicBuildRequest: ClassicBuildRequest, ClassicTreeOutput: ClassicTreeOutput,' +
        ' SchoolBridges: SchoolBridges, LayoutDeclutter: LayoutDeclutter })');
}

function assign(target, source) {
    Object.keys(source || {}).forEach(function (k) { target[k] = source[k]; });
}

/** What scannerPresets.js applyScannerPreset sets, for the build path */
function applyPreset(P, preset, overrides) {
    var s = preset.settings || preset;
    var classic = {};
    assign(classic, s.classicSettings);
    assign(P.TreePreviewSun.settings, s.sunSettings);
    assign(P.TreePreviewFlat.settings, s.flatSettings);
    var mode = s.activeMode || 'sun';
    var core = { globeX: s.globeX || 0, globeY: s.globeY || 0, globeRadius: s.globeRadius || 45 };
    var builder = {};
    if (typeof s.treeTypeGrouping === 'number') builder.type_grouping = s.treeTypeGrouping;
    if (typeof s.treeTiersByCost === 'boolean') builder.tiers_by_cost = s.treeTiersByCost;

    overrides.forEach(function (pair) {
        var eq = pair.indexOf('=');
        if (eq < 1) fail('--set wants key=value, got "' + pair + '".');
        var key = pair.slice(0, eq), value = parseValue(pair.slice(eq + 1));
        var dot = key.indexOf('.');
        var group = dot < 0 ? '' : key.slice(0, dot), name = dot < 0 ? key : key.slice(dot + 1);
        if (group === 'classic') classic[name] = value;
        else if (group === 'sun') P.TreePreviewSun.settings[name] = value;
        else if (group === 'flat') P.TreePreviewFlat.settings[name] = value;
        else if (group === 'builder') builder[name] = value;
        else if (key === 'mode') mode = value;
        else if (key === 'gridReference') P.TreePreviewSun.GRID_REFERENCE_SIZE = value;   // experiments only: no setting of the panel's yet
        else if (key in core) core[key] = value;
        else fail('--set does not know "' + key + '" (classic.*, sun.*, flat.*, builder.*, mode, globeX, globeY, globeRadius).');
    });

    assign(P.TreeCore, core);
    P.TreePreview.activeMode = mode;
    return { classic: classic, builder: builder, mode: mode, core: core };
}

/** A spell's identity across load orders: plugin|local id when the scan has it, else the formId */
function spellKey(s) {
    return String(s.persistentId || s.formId).toLowerCase();
}

function schoolCounts(spells) {
    var counts = {};
    spells.forEach(function (s) { if (s.school) counts[s.school] = (counts[s.school] || 0) + 1; });
    return counts;
}

function runCppBuilder(spells, config, seed) {
    if (!fs.existsSync(BUILDER_EXE)) {
        fail('the C++ builder is not built: "' + BUILDER_EXE + '" is missing. Build the target treebuilder-test (tools/CMakeLists.txt).');
    }
    var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hom-tree-'));
    var inFile = path.join(dir, 'spells.json'), cfgFile = path.join(dir, 'config.json'), outFile = path.join(dir, 'tree.json');
    try {
        fs.writeFileSync(inFile, JSON.stringify({ spells: spells }));
        fs.writeFileSync(cfgFile, JSON.stringify(config));
        var run = childProcess.spawnSync(BUILDER_EXE,
            ['-i', inFile, '-o', outFile, '-t', 'classic', '-s', String(seed), '-c', cfgFile],
            { encoding: 'utf8', timeout: BUILDER_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
        if (run.error || run.status !== 0 || !fs.existsSync(outFile)) {
            fail('treebuilder-test failed (exit ' + run.status + (run.error ? ', ' + run.error.message : '') + '):\n' +
                String(run.stderr || run.stdout || '').slice(-2000));
        }
        return JSON.parse(fs.readFileSync(outFile, 'utf8'));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

function main() {
    var opts = parseArgs(process.argv.slice(2));
    var scan = readJson(opts.scan, 'the scan');
    var spells = Array.isArray(scan) ? scan : scan.spells;
    if (!Array.isArray(spells) || !spells.length) fail('"' + opts.scan + '" holds no spells (an array, or { spells: [...] }).');

    if (opts.like) {
        var like = readJson(opts.like, 'the --like tree');
        var keep = {};
        Object.keys(like.schools || {}).forEach(function (name) {
            (like.schools[name].nodes || []).forEach(function (n) { keep[spellKey(n)] = true; });
        });
        spells = spells.filter(function (s) { return keep[spellKey(s)]; });
        if (!spells.length) fail('no spell of the scan is in "' + opts.like + '" (neither persistentId nor formId matches).');
    }

    setUpGlobals(!!opts.quiet || !!opts.json);
    var P = loadModules();
    var applied = applyPreset(P, readJson(opts.preset, 'the preset'), opts.set);

    global.state.lastSpellData = { spells: spells };
    P.TreePreview.schoolData = schoolCounts(spells);
    P.TreePreview._width = opts.size;
    P.TreePreview._height = opts.size;
    var baseData = P.TreePreviewHidden.ensure(P.TreePreview);
    if (!baseData) fail('the preview grid could not be worked out (mode "' + applied.mode + '").');

    // The request ClassicBuildRequest.send puts together (classicBuildRequest.js:77-103)
    var config = {};
    assign(config, P.ClassicBuildRequest.BUILDER_CONFIG);
    assign(config, applied.builder);
    var schoolCount = baseData.schools ? baseData.schools.length : 0;
    config.grid_hint = {
        mode: baseData.mode || 'sun',
        schoolCount: schoolCount,
        avgPointsPerSchool: schoolCount ? Math.round(baseData.gridPoints.length / schoolCount) : 0
    };
    config.selected_roots = {};

    var started = Date.now();
    // In the game the request's config.seed is the seed (TreeBuilderSetting); the test exe's -s overrides it, so pass it there
    var treeData = runCppBuilder(spells, config, config.seed > 0 ? config.seed : opts.seed);
    var cppMs = Date.now() - started;

    var pristine = JSON.stringify(treeData);
    if (opts.cppOut) fs.writeFileSync(opts.cppOut, pristine);
    var layoutMs = 0, declutterMs = 0, forward = null, touching = null;
    /** One pass over a fresh copy of the C++ tree (ClassicLayout edits the tree it is given) */
    var pass = function (withRadialOrder, withDeclutter) {
        var data = JSON.parse(pristine);
        var realApply = P.ClassicRadialOrder.apply;
        if (!withRadialOrder) P.ClassicRadialOrder.apply = function () { return 0; };
        var t0 = Date.now();
        var layout;
        try {
            layout = P.ClassicLayout.layoutAllSchools(data, baseData, applied.classic);
        } finally {
            P.ClassicRadialOrder.apply = realApply;
        }
        layoutMs = Date.now() - t0;
        var b = P.ClassicTreeOutput.build(data, layout, baseData);
        P.SchoolBridges.applyToOutput(b.output, data);
        if (withDeclutter) {
            t0 = Date.now();
            P.LayoutDeclutter.apply(b.output);
            declutterMs = Date.now() - t0;
            // classicMain.js applyTree does the same after its declutter
            {
                var fwdOptions = { heartClearance: P.LayoutDeclutter.HEART_CLEARANCE, lineClear: P.LayoutDeclutter.LINE_CLEAR };
                forward = P.ClassicRadialOrder.pushOutward(b.output, fwdOptions);
                forward.touchingAfterPush = P.LayoutDeclutter._countOverlaps(P.LayoutDeclutter._collect(b.output, false).list);
                if (forward.moved) P.ClassicRadialOrder.separateOnArcs(b.output, 2 * P.LayoutDeclutter.TOUCH_RADIUS, fwdOptions);
            }
            touching = P.LayoutDeclutter._countOverlaps(P.LayoutDeclutter._collect(b.output, false).list);
        }
        return b;
    };

    var stages = null;
    if (opts.stages) {
        stages = {
            placed: metrics.measureTree(pass(false, false).output).total,
            swapped: metrics.measureTree(pass(true, false).output).total
        };
    }
    var built = pass(true, true);
    var output = built.output;
    if (global.__log) console.log = global.__log;
    var result = metrics.measureTree(output);
    result.input = { spells: spells.length, seed: opts.seed, canvas: opts.size, mode: applied.mode,
        gridPoints: baseData.gridPoints.length, classic: applied.classic, builder: applied.builder,
        sun: P.TreePreviewSun.settings, set: opts.set };
    result.placed = built.posCount;
    if (stages) result.stages = stages;
    result.forward = forward;
    result.touching = touching;
    result.unplaced = spells.length - result.total.spells;
    result.ms = { cpp: cppMs, layout: layoutMs, declutter: declutterMs };

    if (opts.out) fs.writeFileSync(opts.out, JSON.stringify(output));
    if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
    } else {
        metrics.printTable(result);
        console.log('input ' + spells.length + ' spells, placed ' + result.total.spells + ', unplaced ' + result.unplaced +
            ', grid points ' + baseData.gridPoints.length + ' | C++ ' + cppMs + ' ms, layout ' + layoutMs +
            ' ms, declutter ' + declutterMs + ' ms' + (opts.set.length ? ' | set ' + opts.set.join(' ') : ''));
        console.log('pairs of spells touching: ' + touching + (forward ? ' | pushed outward: ' + forward.moved + ', touching after the push: ' + forward.touchingAfterPush + ', still inward: ' + forward.left : ''));
        if (stages) {
            ['placed', 'swapped'].forEach(function (k) {
                console.log('stage ' + k + ': crossings ' + stages[k].crossings + ', inward ' + stages[k].inward);
            });
            console.log('stage final: crossings ' + result.total.crossings + ', inward ' + result.total.inward);
        }
    }
}

main();
