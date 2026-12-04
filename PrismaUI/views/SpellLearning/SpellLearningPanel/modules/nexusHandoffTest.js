/**
 * NexusHandoffTest - unit tests for:
 *  1) TreeShapeMetrics (preview parentFormId vs saved children parity, cross-school crossings,
 *     long overflow edge crossings, placement stats, Flat/Inward n/a).
 *  2) TreeShapeShare (atomic 11-key goal apply & full match, share code encode/decode round trip,
 *     strict validation of invalid prefixes/numbers/enums/tierZones).
 *  3) SimilarSpellsFinder (cross-plugin matching, GPT MUST #4 same-plugin batch block, duplicateOf
 *     exclusion, Script/SummonCreature safety, tomeUnreachable keeper priority, symmetric 0/missing
 *     numeric checks, Unicode/Korean names, short Levenshtein guard).
 *  4) Camera focus off-branch onComplete + disabled dependency sync.
 */

var NexusHandoffTest = {

    passed: 0,
    failed: 0,

    check: function (ok, name) {
        if (ok) { this.passed++; console.log('  [PASS] ' + name); }
        else { this.failed++; console.log('  [FAIL] ' + name); }
    },

    run: function () {
        this.passed = 0;
        this.failed = 0;
        console.log('NexusHandoffTest');
        if (typeof require !== 'function') return { passed: 0, failed: 0 };

        var path = require('path');
        var fs = require('fs');
        var vm = require('vm');
        var modDir = __dirname;

        // ---- 1. TreeShapeMetrics ----
        var Metrics = require(path.join(modDir, 'treeShapeMetrics.js'));

        // Crossing pair inside one school + cross-school crossing + inward branch
        var previewLayout = {
            schools: {
                Destruction: {
                    nodes: [
                        { formId: 'r1', x: 0, y: 100, isRoot: true },
                        { formId: 'a1', x: 100, y: 200, parentFormId: 'r1' },
                        { formId: 'b1', x: 100, y: 100, parentFormId: 'r1' },
                        { formId: 'c1', x: 0, y: 200, parentFormId: 'b1' },     // crosses r1->a1
                        { formId: 'in1', x: 50, y: 50, parentFormId: 'a1' }     // inward (closer to 0,0 than a1)
                    ]
                },
                Restoration: {
                    nodes: [
                        { formId: 'r2', x: 0, y: 150, isRoot: true },
                        { formId: 'x2', x: 120, y: 150, parentFormId: 'r2' }    // crosses Destruction lines
                    ]
                }
            },
            stats: {
                flat: false,
                inwardMode: false,
                schools: {
                    Destruction: { target: 6, placed: 5, availableGridPoints: 10, addedGridPoints: 0, forcePlaced: 1, inwardMode: false },
                    Restoration: { target: 2, placed: 2, availableGridPoints: 8, addedGridPoints: 0, forcePlaced: 0, inwardMode: false }
                }
            }
        };

        var savedTree = {
            globe: { x: 0, y: 0 },
            schools: {
                Destruction: {
                    nodes: [
                        { formId: 'r1', x: 0, y: 100, isRoot: true, children: ['a1', 'b1'] },
                        { formId: 'a1', x: 100, y: 200, children: ['in1'] },
                        { formId: 'b1', x: 100, y: 100, children: ['c1'] },
                        { formId: 'c1', x: 0, y: 200, children: [] },
                        { formId: 'in1', x: 50, y: 50, children: [] }
                    ]
                },
                Restoration: {
                    nodes: [
                        { formId: 'r2', x: 0, y: 150, isRoot: true, children: ['x2'] },
                        { formId: 'x2', x: 120, y: 150, children: [] }
                    ]
                }
            }
        };

        var mPrev = Metrics.measure(previewLayout, { source: 'preview' });
        var mSaved = Metrics.measure(savedTree, { source: 'saved', stats: previewLayout.stats });
        this.check(mPrev.branches === 5 && mSaved.branches === 5,
            'TreeShapeMetrics: preview (parentFormId) and saved (children) produce identical edge counts');
        this.check(mPrev.crossings === mSaved.crossings && mPrev.crossings >= 3,
            'TreeShapeMetrics: counts both within-school and cross-school crossings equally (' + mPrev.crossings + ')');
        this.check(mPrev.inward === 1 && mSaved.inward === 1,
            'TreeShapeMetrics: counts inward branches identically');
        this.check(mPrev.placed === 7 && mPrev.target === 8 && mPrev.forcePlaced === 1,
            'TreeShapeMetrics: preserves placed/target and forcePlaced from layout stats');

        var mFlat = Metrics.measure(savedTree, { source: 'saved', flat: true });
        var mInwardMode = Metrics.measure(savedTree, { source: 'saved', inwardMode: true });
        this.check(mFlat.inward === null && mInwardMode.inward === null,
            'TreeShapeMetrics: inward is null (n/a) for Flat and Inward growth modes');

        // Overflow (very long edge) crossing check
        var longTree = {
            schools: {
                A: { nodes: [
                    { formId: 'p1', x: 0, y: 0, isRoot: true, children: ['p2'] },
                    { formId: 'p2', x: 20000, y: 20000, children: [] }
                ] },
                B: { nodes: [
                    { formId: 'q1', x: 5000, y: 0, isRoot: true, children: ['q2'] },
                    { formId: 'q2', x: 0, y: 5000, children: [] }
                ] }
            }
        };
        this.check(Metrics.measure(longTree).crossings === 1,
            'TreeShapeMetrics: long edges in overflow bucket still detect crossings');

        // ---- 2. TreeShapeShare ----
        var Goals = require(path.join(modDir, 'treeShapeGoals.js'));
        var shareBox = { TreeShapeGoals: Goals, module: { exports: {} } };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'treeShapeShare.js'), 'utf8'), shareBox, { filename: 'treeShapeShare.js' });
        var Share = shareBox.TreeShapeShare;

        var cs = { spread: 50, forwardOnly: false, avoidCrossing: true, tierZones: { Novice: { min: 0, max: 10 }, Apprentice: { min: 10, max: 20 }, Adept: { min: 20, max: 30 }, Expert: { min: 30, max: 40 }, Master: { min: 40, max: 50 } }, spellMatching: 'smart', centerMask: 5 };
        var ss = { gridReference: 400, tierDensity: 8, gridType: 'square', gridDensity: 20, rootsPerSchool: 3, rootClumping: 50, invertGrowth: true };
        var gs = { treeTypeGrouping: 1.8, treeTiersByCost: true, treeSeed: 12345 };

        Share.applyGoal('compact', cs, ss);
        this.check(Share.matchesGoal('compact', cs, ss) === true && Share.matchesGoal('standard', cs, ss) === false,
            'TreeShapeShare: applyGoal writes all 11 keys (incl. tierZones) and matchesGoal checks all 11');
        this.check(gs.treeTypeGrouping === 1.8 && gs.treeTiersByCost === true,
            'TreeShapeShare: applyGoal does not reset unrelated builder settings');
        cs.tierZones.Master.max = 95;
        this.check(Share.matchesGoal('compact', cs, ss) === false,
            'TreeShapeShare: matchesGoal detects a changed tierZone');

        var code = Share.encode(cs, ss, gs);
        var dec = Share.decode(code + '|unknownKey=999');
        this.check(dec.ok === true && dec.sun.gridReference === 500 && dec.global.treeTypeGrouping === 1.8 && dec.global.treeSeed === 12345 && dec.classic.tierZones.Master.max === 95,
            'TreeShapeShare: encode/decode round-trip succeeds and ignores unknown keys');
        this.check(Share.decode('BAD|gr=550').ok === false, 'TreeShapeShare: rejects bad prefix');
        this.check(Share.decode('HOM1|gr=NaN').ok === false, 'TreeShapeShare: rejects NaN numbers');
        this.check(Share.decode('HOM1|gt=hexagon').ok === false, 'TreeShapeShare: rejects unknown grid enum');
        this.check(Share.decode('HOM1|tz=50-10,10-55,30-75,50-90,65-100').ok === false, 'TreeShapeShare: rejects inverted tierZone');
        // B2: tierDensity clamped to slider max 8 (not 20 which tangles the tree)
        var decTight = Share.decode('HOM1|td=20');
        this.check(decTight.ok === true && decTight.sun.tierDensity === 8,
            'TreeShapeShare: clamps tierDensity to slider max 8 (prevents tangled trees)');
        this.check(Share.decode('HOM1|gr=').ok === false && Share.decode('HOM1|tz=-40,10-55,30-75,50-90,65-100').ok === false,
            'TreeShapeShare: rejects empty numeric tokens instead of coercing to 0');
        var flatSun = { gridReference: 675, tierDensity: 7, gridType: 'square', gridDensity: 25, rootsPerSchool: 4, rootClumping: 30, invertGrowth: true };
        Share.applyGoal('standard', cs, flatSun, { flat: true });
        this.check(flatSun.gridReference === 675 && Share.matchesGoal('standard', cs, flatSun, { flat: true }) === true,
            'TreeShapeShare: Flat mode applyGoal/matchesGoal leaves hidden sun settings untouched');

        // ---- 3. SimilarSpellsEngine / SimilarSpellsFinder ----
        var blMod = require(path.join(modDir, 'blacklistByPlugin.js'));
        var simBox = {
            BlacklistByPlugin: blMod,
            foldPluginName: function (s) { return String(s || '').toLowerCase(); },
            isTaughtByTome: function () { return true; },
            module: { exports: {} }
        };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'similarSpellsEngine.js'), 'utf8'), simBox, { filename: 'similarSpellsEngine.js' });
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'similarSpellsFinder.js'), 'utf8'), simBox, { filename: 'similarSpellsFinder.js' });
        var Sim = simBox.SimilarSpellsFinder;

        // Numeric boundary checks
        this.check(Sim.numbersClose(0, 0) === true && Sim.numbersClose(0, 50) === false && Sim.numbersClose(null, 50) === null,
            'SimilarSpellsFinder: numbersClose distinguishes 0 vs 0, 0 vs positive, and missing');
        this.check(Sim.numbersClose(100, 70) === true && Sim.numbersClose(70, 100) === true && Sim.numbersClose(100, 60) === false,
            'SimilarSpellsFinder: numbersClose is symmetric at 35% tolerance');

        // Short name Levenshtein guard ("Flames" vs "Frames" - 6 chars -> sim 0.833; 5-char "Flame" vs "Frame" blocked by MIN_LEV_LEN)
        var shortPair = Sim.findGroups([
            { formId: '0x01', name: 'Flame', school: 'Destruction', plugin: 'A.esp', skillLevel: 'Novice', magickaCost: 10 },
            { formId: '0x02', name: 'Frame', school: 'Destruction', plugin: 'B.esp', skillLevel: 'Novice', magickaCost: 10 }
        ], { mode: 'name', crossPluginOnly: true });
        this.check(shortPair.groups.length === 0,
            'SimilarSpellsFinder: short 5-char names do not false-match via Levenshtein');

        // Cross-plugin exact + function match, duplicateOf skipped, tomeUnreachable demoted
        var fireEff = [{ archetype: 'ValueModifier', primaryAV: 'Health', secondaryAV: 'None', resistance: 'ResistFire', delivery: 'Aimed', castingType: 'Fire and Forget', hostile: true, detrimental: true, magnitude: 40, duration: 0, area: 15 }];
        var spells = [
            { formId: '0x01000001', name: '화염구', school: 'Destruction', plugin: 'ModA.esp', skillLevel: 'Adept', magickaCost: 120, effects: fireEff, tomeUnreachable: true },
            { formId: '0x0001C789', name: '화염구', school: 'Destruction', plugin: 'Skyrim.esm', skillLevel: 'Adept', magickaCost: 130, effects: fireEff },
            { formId: '0x02000002', name: '화염구', school: 'Destruction', plugin: 'DupMod.esp', skillLevel: 'Adept', magickaCost: 130, effects: fireEff, duplicateOf: '0x0001C789' }
        ];
        var gRes = Sim.findGroups(spells, { mode: 'all', crossPluginOnly: true });
        this.check(gRes.duplicateMergedCount === 1 && gRes.groups.length === 1 && gRes.groups[0].members.length === 2,
            'SimilarSpellsFinder: skips duplicateOf and groups Korean exact+function matches');
        this.check(gRes.groups[0].members[0].plugin === 'Skyrim.esm' && gRes.groups[0].reason === 'both' && gRes.groups[0].canBatch === true,
            'SimilarSpellsFinder: reachable official spell is keeper (index 0) and batch is enabled');

        // Explicit rank suffixes (I vs II vs III) and one-sided rank suffix prevent false cross-rank name merges
        var rankSpells = [
            { formId: '0x11', name: 'Firebolt II', school: 'Destruction', plugin: 'A.esp', skillLevel: 'Adept', magickaCost: 50 },
            { formId: '0x12', name: 'Firebolt I', school: 'Destruction', plugin: 'B.esp', skillLevel: 'Novice', magickaCost: 20 },
            { formId: '0x13', name: 'Firebolt III', school: 'Destruction', plugin: 'B.esp', skillLevel: 'Expert', magickaCost: 90 },
            { formId: '0x17', name: 'Lightning Storm', school: 'Destruction', plugin: 'A.esp', skillLevel: 'Master', magickaCost: 200 },
            { formId: '0x18', name: 'Lightning Storm II', school: 'Destruction', plugin: 'B.esp', skillLevel: 'Master', magickaCost: 220 }
        ];
        var rankRes = Sim.findGroups(rankSpells, { mode: 'name', crossPluginOnly: true });
        this.check(rankRes.groups.length === 0,
            'SimilarSpellsEngine: conflicting or one-sided rank suffixes (I/II/III) do not falsely merge');

        // E1: name-only group blocks batch exclude (must exclude individually)
        var nameOnlyRes = Sim.findGroups([
            { formId: '0x31', name: 'Bound Sword', school: 'Conjuration', plugin: 'Skyrim.esm', skillLevel: 'Novice', magickaCost: 80 },
            { formId: '0x32', name: 'Bound Swords', school: 'Conjuration', plugin: 'ModX.esp', skillLevel: 'Novice', magickaCost: 80 }
        ], { mode: 'all', crossPluginOnly: true });
        this.check(nameOnlyRes.groups.length === 1 && nameOnlyRes.groups[0].canBatch === false && nameOnlyRes.groups[0].batchBlockReason === 'nameOnly',
            'SimilarSpellsEngine: name-only groups disable batch exclude');

        // GPT MUST #4 safety guard: when multiple spells from one mod enter a cross-plugin function group, block batch exclude
        var gptSpells = [
            { formId: '0x14', name: 'Firebolt Storm', school: 'Destruction', plugin: 'A.esp', skillLevel: 'Adept', magickaCost: 50, effects: fireEff },
            { formId: '0x15', name: 'Firebolt Storm', school: 'Destruction', plugin: 'B.esp', skillLevel: 'Adept', magickaCost: 50, effects: fireEff },
            { formId: '0x16', name: 'Firebolt Storms', school: 'Destruction', plugin: 'B.esp', skillLevel: 'Adept', magickaCost: 52, effects: fireEff }
        ];
        var gptRes = Sim.findGroups(gptSpells, { mode: 'all', crossPluginOnly: true });
        this.check(gptRes.groups.length === 1 && gptRes.groups[0].members.length === 3 &&
            gptRes.groups[0].canBatch === false && gptRes.groups[0].batchBlockReason === 'samePlugin',
            'SimilarSpellsEngine: blocks batch exclude when multiple spells from one mod enter a cross-plugin group');

        // E2: oversized function bucket (>140 spells) subdivides instead of being dropped
        var hugeSpells = [];
        for (var hi = 0; hi < 150; hi++) {
            hugeSpells.push({
                formId: '0x99' + String(hi).padStart(4, '0'),
                name: 'Unique Bolt ' + hi,
                school: 'Destruction',
                plugin: (hi < 2 ? ('Pack' + hi + '.esp') : ('Bulk' + hi + '.esp')),
                skillLevel: hi < 2 ? 'Adept' : 'Master',
                magickaCost: hi < 2 ? 120 : (500 + hi * 20),
                effects: fireEff
            });
        }
        var hugeRes = Sim.findGroups(hugeSpells, { mode: 'function', crossPluginOnly: true });
        this.check(hugeRes.groups.length >= 1,
            'SimilarSpellsEngine: oversized function bucket (>140) subdivides and still finds matches');

        // Script effects without MGEF form/editorId must NOT falsely merge; SummonCreature requires matching associatedForm
        var edgeFuncSpells = [
            { formId: '0x21', name: 'Teleport Home', school: 'Alteration', plugin: 'A.esp', skillLevel: 'Adept', magickaCost: 80,
              effects: [{ archetype: 'Script', primaryAV: 'None', delivery: 'Self', castingType: 'Fire and Forget', hostile: false, detrimental: false, magnitude: 0, duration: 0, area: 0 }] },
            { formId: '0x22', name: 'Open Chest', school: 'Alteration', plugin: 'B.esp', skillLevel: 'Adept', magickaCost: 80,
              effects: [{ archetype: 'Script', primaryAV: 'None', delivery: 'Self', castingType: 'Fire and Forget', hostile: false, detrimental: false, magnitude: 0, duration: 0, area: 0 }] },
            { formId: '0x23', name: 'Summon Wolf', school: 'Conjuration', plugin: 'A.esp', skillLevel: 'Novice', magickaCost: 60,
              effects: [{ archetype: 'SummonCreature', associatedForm: 'Skyrim.esm|0x000111', magnitude: 0, duration: 60, area: 0 }] },
            { formId: '0x24', name: 'Summon Bear', school: 'Conjuration', plugin: 'B.esp', skillLevel: 'Novice', magickaCost: 60,
              effects: [{ archetype: 'SummonCreature', associatedForm: 'Skyrim.esm|0x000222', magnitude: 0, duration: 60, area: 0 }] },
            { formId: '0x25', name: 'Flame Cloak', school: 'Destruction', plugin: 'A.esp', skillLevel: 'Adept', magickaCost: 150,
              effects: [{ archetype: 'Cloak', primaryAV: 'None', resistance: 'None', associatedForm: 'Skyrim.esm|0x03AE9F', magnitude: 8, duration: 60, area: 0 }] },
            { formId: '0x26', name: 'Frost Cloak', school: 'Destruction', plugin: 'B.esp', skillLevel: 'Adept', magickaCost: 150,
              effects: [{ archetype: 'Cloak', primaryAV: 'None', resistance: 'None', associatedForm: 'Skyrim.esm|0x03AEA2', magnitude: 8, duration: 60, area: 0 }] }
        ];
        var efRes = Sim.findGroups(edgeFuncSpells, { mode: 'function', crossPluginOnly: true });
        this.check(efRes.groups.length === 0,
            'SimilarSpellsEngine: generic Script, different SummonCreature and different Cloak associatedForms do not false-merge');

        // ---- 4. Camera focus off-branch onComplete & disabled dependency sync ----
        var completed = false;
        var selBox = {
            CanvasRenderer: { _buildSelectedPathToRoot: function () {}, rotateSchoolToTop: function () {} },
            TreeCamera: { focusNode: function () { throw new Error('must not focus when focusOnClick is false'); } },
            settings: { focusOnClick: false, focusRotate: false },
            console: { log: function () {} },
            CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
            window: { dispatchEvent: function () {} }
        };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'canvasRendererSelect.js'), 'utf8'), selBox, { filename: 'canvasRendererSelect.js' });
        selBox.CanvasRenderer.selectNodeAndFocus({ id: 'N1', name: 'Flames', school: 'Destruction' }, { onComplete: function () { completed = true; } });
        this.check(completed === true,
            'CanvasRenderer.selectNodeAndFocus: calls onComplete even when focusOnClick is off');

        var mkToggle = function () {
            var cls = {};
            var row = { classList: { toggle: function (c, on) { cls[c] = !!on; }, has: function (c) { return !!cls[c]; } } };
            return { disabled: false, checked: true, value: '1', _row: row, closest: function () { return row; } };
        };
        var els = { 'focus-zoom-on-click': mkToggle(), 'tree-focus-zoom': mkToggle() };
        var rsBox = {
            document: { getElementById: function (id) { return els[id] || null; } },
            settings: { focusOnClick: false, focusZoomOnClick: true },
            window: {}
        };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'renderSettings.js'), 'utf8'), rsBox, { filename: 'renderSettings.js' });
        rsBox.RenderSettings.syncCameraDependencies();
        this.check(els['focus-zoom-on-click'].disabled === true && els['tree-focus-zoom'].disabled === true &&
            els['focus-zoom-on-click']._row.classList.has('disabled-controls'),
            'RenderSettings.syncCameraDependencies: disabling Center on Click greys out Zoom on Click and Focus Zoom');
        rsBox.settings.focusOnClick = true;
        rsBox.settings.focusZoomOnClick = false;
        rsBox.RenderSettings.syncCameraDependencies();
        this.check(els['focus-zoom-on-click'].disabled === false && els['tree-focus-zoom'].disabled === true,
            'RenderSettings.syncCameraDependencies: disabling Zoom on Click greys out Focus Zoom only');

        // ---- 5. Magelight CSP-safe themes: manifest.js drift check + themeCssPath + onThemesFromCpp ----
        var themesDir = path.resolve(modDir, '..', 'themes');
        var manifestJson = JSON.parse(fs.readFileSync(path.join(themesDir, 'manifest.json'), 'utf8'));
        var manifestBox = { window: {} };
        vm.runInNewContext(fs.readFileSync(path.join(themesDir, 'manifest.js'), 'utf8'), manifestBox, { filename: 'manifest.js' });
        var preloaded = manifestBox.window._preloadedThemes || [];
        var idsMatch = manifestJson.themes.length === preloaded.length &&
            manifestJson.themes.every(function (id, idx) {
                var disk = JSON.parse(fs.readFileSync(path.join(themesDir, id + '.json'), 'utf8'));
                return preloaded[idx] && preloaded[idx].id === disk.id && preloaded[idx].cssFile === disk.cssFile;
            });
        this.check(idsMatch, 'Themes manifest.js stays in sync with themes/manifest.json + themes/*.json');

        var spSrc = fs.readFileSync(path.join(modDir, 'settingsPanel.js'), 'utf8');
        var cssFnStart = spSrc.indexOf('function themeCssPath(theme)');
        var cssFnEnd = spSrc.indexOf('function initializeThemeSelector()');
        var themeBox = {
            UI_THEMES: {},
            themesLoaded: false,
            DesignPresets: { _calls: 0, onThemesLoaded: function () { this._calls++; } },
            window: { _preloadedThemes: preloaded, _DEV_HARNESS: false },
            console: { log: function () {}, warn: function () {}, error: function () {} },
            fetch: function () { throw new Error('fetch must not be called outside dev-harness when preloaded'); },
            Promise: Promise
        };
        vm.runInNewContext(spSrc.slice(cssFnStart, cssFnEnd), themeBox, { filename: 'settingsPanel-themes.js' });
        this.check(themeBox.themeCssPath({ id: 'skyrim', cssFile: '../styles-skyrim.css' }) === 'styles-skyrim.css' &&
            themeBox.themeCssPath({ id: 'custom', cssFile: 'custom.css' }) === 'themes/custom.css' &&
            themeBox.themeCssPath({ id: 'bad', cssFile: '../../evil.css' }) === 'styles-skyrim.css' &&
            themeBox.themeCssPath({ id: 'bad2', cssFile: 'http://evil.com/a.css' }) === 'styles-skyrim.css' &&
            themeBox.themeCssPath({ id: 'bad3', cssFile: 'hack.js' }) === 'styles-skyrim.css' &&
            themeBox.themeCssPath({ id: 'bad4', cssFile: '%2e%2e/%2e%2e/outside.css' }) === 'styles-skyrim.css',
            'themeCssPath allows valid relative CSS and rejects traversal, URL-encoded %2e%2e, protocol and non-css paths');

        themeBox.window.onThemesFromCpp(JSON.stringify([
            { id: 'skyrim', name: 'Skyrim Edge', cssFile: '../styles-skyrim.css' },
            { id: 'parchment', name: 'Parchment', cssFile: 'parchment.css' }
        ]));
        // Late preload attempt must NOT overwrite live C++ disk themes
        themeBox.applyLoadedThemes(preloaded, false);
        this.check(!!themeBox.UI_THEMES.parchment && themeBox.UI_THEMES.parchment.file === 'themes/parchment.css' &&
            themeBox.DesignPresets._calls === 1,
            'onThemesFromCpp populates user themes, notifies DesignPresets, and outranks late preload');

        // ---- 6. Part 1 UI fixes (U1 similar spells, U2 edit undo key, U3 edges, U7 forced focus) ----
        this._runUiFixes(path, fs, vm, modDir, fireEff, blMod);

        return { passed: this.passed, failed: this.failed };
    },

    /** A minimal DOM element: children, listeners, classes, the properties the panel code sets. */
    _fakeEl: function (tag) {
        var cls = {};
        return {
            tagName: tag, children: [], listeners: {}, innerHTML: '', textContent: '', scrollTop: 0,
            disabled: false, title: '', className: '',
            classList: {
                add: function (c) { cls[c] = true; }, remove: function (c) { delete cls[c]; },
                toggle: function (c, on) { if (on === undefined ? !cls[c] : on) cls[c] = true; else delete cls[c]; },
                contains: function (c) { return !!cls[c]; }
            },
            appendChild: function (c) {
                if (c && c._isFrag) { for (var i = 0; i < c.children.length; i++) this.children.push(c.children[i]); }
                else this.children.push(c);
                return c;
            },
            addEventListener: function (t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
            setAttribute: function () {}, getAttribute: function () { return null; }
        };
    },

    _runUiFixes: function (path, fs, vm, modDir, fireEff, blMod) {
        var self = this;

        // ---- U1: a mixed group (name+function and name-only members) batch-excludes only the function matches ----
        var healEff = [{ archetype: 'ValueModifier', primaryAV: 'Health', secondaryAV: 'None', resistance: 'None', delivery: 'Self', castingType: 'Concentration', hostile: false, detrimental: false, magnitude: 20, duration: 0, area: 0 }];
        var mixedSpells = [
            { formId: '0x0001C789', name: 'Fireball', school: 'Destruction', plugin: 'Skyrim.esm', skillLevel: 'Adept', magickaCost: 130, effects: fireEff },
            { formId: '0x05000A01', name: 'Fireball', school: 'Destruction', plugin: 'ModA.esp', skillLevel: 'Adept', magickaCost: 125, effects: fireEff },
            { formId: '0x06000B02', name: 'Fireball', school: 'Destruction', plugin: 'ModB.esp', skillLevel: 'Adept', magickaCost: 130, effects: healEff }
        ];
        var uBox = {
            BlacklistByPlugin: {
                isPluginDisabled: blMod.isPluginDisabled,
                isSpellBlacklisted: function (sp, bl) {
                    if (!sp || !bl) return false;
                    for (var bi = 0; bi < bl.length; bi++) {
                        if (bl[bi] && bl[bi].formId === sp.formId) return true;
                    }
                    return false;
                }
            },
            foldPluginName: function (s) { return String(s || '').toLowerCase(); },
            isTaughtByTome: function () { return true; },
            module: { exports: {} }
        };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'similarSpellsEngine.js'), 'utf8'), uBox, { filename: 'similarSpellsEngine.js' });
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'similarSpellsFinder.js'), 'utf8'), uBox, { filename: 'similarSpellsFinder.js' });
        var Engine = uBox.SimilarSpellsEngine, Finder = uBox.SimilarSpellsFinder;

        var mixed = Engine.findGroups(mixedSpells, { mode: 'all', crossPluginOnly: true });
        var mg = mixed.groups[0];
        var byPlugin = {};
        if (mg) for (var mi = 0; mi < mg.members.length; mi++) byPlugin[mg.members[mi].plugin] = mg.members[mi];
        this.check(mixed.groups.length === 1 && mg.members.length === 3 && mg.members[0].plugin === 'Skyrim.esm' &&
            byPlugin['ModA.esp'].funcMatchWithKeeper === true && byPlugin['ModB.esp'].funcMatchWithKeeper === false &&
            mg.canBatch === true,
            'U1 SimilarSpellsEngine: mixed group marks funcMatchWithKeeper per member (function match true, name-only false)');

        // Keep first & exclude rest on that card: only ModA's spell goes to the blacklist
        var batched = null;
        uBox.document = {
            createElement: function (t) { return self._fakeEl(t); },
            createDocumentFragment: function () { var f = self._fakeEl('#frag'); f._isFrag = true; return f; },
            getElementById: function () { return null; },
            querySelectorAll: function () { return []; }
        };
        uBox.addSpellsToBlacklistBatch = function (list) { batched = list; };
        var card = Finder._buildCard(mg, []);
        var keepBtn = card.children[0].children[1];
        if (keepBtn && keepBtn.listeners.click) keepBtn.listeners.click[0]();
        this.check(!!batched && batched.length === 1 && batched[0].plugin === 'ModA.esp',
            'U1 SimilarSpellsFinder: "Keep first, exclude rest" never batch-excludes a name-only member');

        // A name-only neighbour alone (no function match with the keeper) keeps the batch button off
        var nameOnlyMix = Engine.findGroups([mixedSpells[0], mixedSpells[2]], { mode: 'all', crossPluginOnly: true });
        this.check(nameOnlyMix.groups.length === 1 && nameOnlyMix.groups[0].canBatch === false &&
            nameOnlyMix.groups[0].batchBlockReason === 'nameOnly',
            'U1 SimilarSpellsEngine: no member matching the keeper by function -> batch blocked (nameOnly)');

        // Exclude / Restore re-render from the cached grouping (no second findGroups pass)
        var listEl = this._fakeEl('div');
        listEl.scrollTop = 120;
        var summaryEl = this._fakeEl('div');
        uBox.document.getElementById = function (id) {
            if (id === 'blacklist-similar-list') return listEl;
            if (id === 'blacklist-similar-summary') return summaryEl;
            return null;
        };
        uBox.state = { lastSpellData: { spells: mixedSpells } };
        uBox.settings = { spellBlacklist: [], pluginWhitelist: [] };
        var computeCalls = 0;
        var realCompute = Engine.computeGroups;
        Engine.computeGroups = function (s, o) { computeCalls++; return realCompute.call(Engine, s, o); };
        Finder._cacheKey = '';
        Finder._cachedResult = null;
        Finder._resetScroll = false;
        Finder.render();
        uBox.settings.spellBlacklist.push({ formId: '0x05000A01' });   // Exclude ModA's spell
        Finder.render();
        var afterExclude = Finder._cachedResult;
        uBox.settings.spellBlacklist = [];                              // Restore
        Finder.render();
        this.check(computeCalls === 1 && afterExclude === Finder._cachedResult,
            'U1 SimilarSpellsFinder: Exclude/Restore re-render without recomputing the pairwise groups (' + computeCalls + ' pass)');
        this.check(listEl.scrollTop === 120,
            'U1 SimilarSpellsFinder: the list keeps its scroll position across a re-render');
        uBox.settings.spellBlacklist = [{ formId: '0x0001C789' }];     // keeper excluded -> batch off, still cached
        Finder.render();
        this.check(computeCalls === 1 && Finder._cachedResult.groups[0].canBatch === false &&
            Finder._cachedResult.groups[0].batchBlockReason === 'keeperExcluded',
            'U1 SimilarSpellsFinder: the keeper excluded turns the batch off from the cached grouping');
        Engine.computeGroups = realCompute;

        // ---- U2: Ctrl+Z in a text field (or with a dialog open) is not a tree undo ----
        var keyHandlers = [];
        var openModal = null;
        var emBox = {
            document: {
                readyState: 'complete',
                activeElement: { tagName: 'BODY' },
                addEventListener: function (t, f) { if (t === 'keydown') keyHandlers.push(f); },
                removeEventListener: function () {},
                querySelector: function (sel) { return sel === '.modal:not(.hidden)' ? openModal : null; },
                getElementById: function () { return null; }
            },
            window: { addEventListener: function () {} },
            state: { currentTab: 'spellTree' },
            settings: {},
            console: { log: function () {}, warn: function () {}, error: function () {} },
            setTimeout: function () { return 0; }
        };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'editMode.js'), 'utf8'), emBox, { filename: 'editMode.js' });
        var EM = emBox.EditMode;
        var undos = 0;
        EM.undo = function () { undos++; };
        EM.isActive = true;
        EM.installKeyboardHandler();
        var press = function () { var ev = { ctrlKey: true, key: 'z', preventDefault: function () {} }; keyHandlers[keyHandlers.length - 1](ev); };
        emBox.document.activeElement = { tagName: 'INPUT' };
        press();
        var inInput = undos;
        emBox.document.activeElement = { tagName: 'DIV', isContentEditable: true };
        press();
        var inEditable = undos;
        emBox.document.activeElement = { tagName: 'BODY' };
        openModal = {};
        press();
        var withModal = undos;
        openModal = null;
        emBox.state.currentTab = 'settings';
        press();
        var otherTab = undos;
        emBox.state.currentTab = 'spellTree';
        press();
        this.check(inInput === 0 && inEditable === 0 && withModal === 0 && otherTab === 0 && undos === 1,
            'U2 EditMode: Ctrl+Z ignored in INPUT / contentEditable / open modal / other tab, undoes on the tree');

        // ---- U3: showSelectionPath off keeps the selected path's lines; clear() drops the path sets ----
        var lineTos = 0, drawImages = 0;
        var fakeCtx = {
            beginPath: function () {}, moveTo: function () {}, lineTo: function () { lineTos++; },
            quadraticCurveTo: function () { lineTos++; }, stroke: function () {}, fill: function () {},
            setLineDash: function () {}, save: function () {}, restore: function () {},
            translate: function () {}, rotate: function () {}, drawImage: function () { drawImages++; },
            arcTo: function () {}, closePath: function () {}, lineTo2: null
        };
        var nA = { id: 'A', x: 0, y: 0, state: 'locked', school: 'Destruction' };
        var nB = { id: 'B', x: 50, y: 0, state: 'locked', school: 'Destruction' };
        var ix = { roots: [], from: [nA], to: [nB], keys: ['A->B'], vis: [], edgePick: [], maxSpan: 50, edgeCells: null };
        var edgeBox = {
            CanvasRenderer: {
                nodes: [], edges: [{ from: 'A', to: 'B' }], CURVE_BULGE: 0.2, _lodTier: 'full', zoom: 1,
                EDGE_GLOW_MIN_ZOOM: 1, _learningPathNodes: null, hoveredNode: null, _hoverPathEdges: null,
                selectedNode: null, _selectedPathEdges: new Set(['A->B']), _selectedPathNodes: new Set(['A', 'B']),
                _learningColor: function () { return '#0f0'; }, _cullIndex: function () { return ix; },
                _edgesInBox: function () { return -1; }, _getSchoolColor: function () { return '#abc'; },
                _backdrop: function () { return '#000'; }
            },
            TreeStyle: {
                tokens: { frontierEdgeAlpha: 0, lockedEdgeColor: '#555', lockedEdgeAlpha: 0.5, dimEdgeColor: '#333',
                    edgeBreaks: 0, selectedPathColor: '#fff', selectedPathWidth: 2, selectedPathAlpha: 1, hoverPathAlpha: 0.5,
                    edgeGlow: 0, unlockedEdgeWidth: 2, unlockedEdgeAlpha: 1 },
                bowBulge: function () { return 0; }, handAmount: function () { return 0; },
                inkStipple: function () { return null; }, inkDash: function () { return null; },
                edgeCutWidth: function () { return 0; }, edgeBow: function () { return 0; }, edgeBowFrom: function () { return 0; }
            },
            settings: { showSelectionPath: false, showBaseConnections: true },
            state: { treeData: {} },
            document: {
                createElement: function () {
                    return { width: 0, height: 0, getContext: function () { return fakeCtx; } };
                }
            },
            console: { log: function () {} }
        };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'canvasRendererEdges.js'), 'utf8'), edgeBox, { filename: 'canvasRendererEdges.js' });
        var CR = edgeBox.CanvasRenderer;
        CR.renderEdges(fakeCtx, -100, 100, -100, 100);
        var offLines = lineTos;
        lineTos = 0;
        edgeBox.settings.showSelectionPath = true;
        CR.renderEdges(fakeCtx, -100, 100, -100, 100);
        this.check(offLines === 1 && lineTos === 1,
            'U3 renderEdges: a selected path\'s line is still drawn with showSelectionPath off (off ' + offLines + ', on ' + lineTos + ')');

        // A chain to a hard prerequisite far off screen: only the links inside the view are drawn
        var far = { id: 'F', x: -5000, y: 0, state: 'locked', school: 'Destruction' };
        var sel = { id: 'S', x: 5000, y: 0, state: 'locked', school: 'Destruction', hardPrereqs: ['F'] };
        CR._nodeMap = new Map([['F', far]]);
        CR.selectedNode = sel;
        CR._selectedPathEdges = null;
        drawImages = 0;
        CR.renderEdges(fakeCtx, -100, 100, -100, 100);
        var tr = CR._clipSegmentT(-1000, 0, 2000, 0, -10, 10, -10, 10);
        this.check(drawImages > 0 && drawImages < 60 && tr && Math.abs(tr[0] - 0.495) < 1e-9 && Math.abs(tr[1] - 0.505) < 1e-9 &&
            CR._clipSegmentT(0, 50, 10, 0, -10, 10, -10, 10) === null,
            'U3 renderEdges: chain links clipped to the view (' + drawImages + ' of ~1739 drawn), _clipSegmentT exact');

        var v2Box = { window: {}, console: { log: function () {} } };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'canvasRendererV2.js'), 'utf8'), v2Box, { filename: 'canvasRendererV2.js' });
        var CR2 = v2Box.CanvasRenderer;
        CR2._selectedPathEdges = new Set(['A->B']);
        CR2._selectedPathNodes = new Set(['A']);
        CR2._hoverPathEdges = new Set(['A->B']);
        CR2._hoverPathNodes = new Set(['A']);
        CR2.clear();
        this.check(CR2._selectedPathEdges === null && CR2._selectedPathNodes === null &&
            CR2._hoverPathEdges === null && CR2._hoverPathNodes === null,
            'U3 CanvasRenderer.clear: drops the selected and hover path sets of the old tree');

        // ---- U7: a requested jump (forceFocus) moves the camera even with focusOnClick off ----
        var focused = 0;
        var fBox = {
            CanvasRenderer: { _buildSelectedPathToRoot: function () {}, rotateSchoolToTop: function () {} },
            TreeCamera: { focusNode: function () { focused++; } },
            settings: { focusOnClick: false, focusRotate: false },
            console: { log: function () {} },
            CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
            window: { dispatchEvent: function () {} }
        };
        vm.runInNewContext(fs.readFileSync(path.join(modDir, 'canvasRendererSelect.js'), 'utf8'), fBox, { filename: 'canvasRendererSelect.js' });
        fBox.CanvasRenderer.selectNodeAndFocus({ id: 'N1', school: 'Destruction' });
        var plainClick = focused;
        fBox.CanvasRenderer.selectNodeAndFocus({ id: 'N1', school: 'Destruction' }, { forceFocus: true });
        this.check(plainClick === 0 && focused === 1,
            'U7 selectNodeAndFocus: forceFocus moves the camera with focusOnClick off; a plain click does not');
    }
};

if (typeof window !== 'undefined') window.NexusHandoffTest = NexusHandoffTest;
if (typeof global !== 'undefined') global.NexusHandoffTest = NexusHandoffTest;
