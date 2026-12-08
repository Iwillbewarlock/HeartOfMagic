/**
 * SkillTierVisibilityTest - isolated Node tests for hideAboveSkillTier,
 * its combination with discoveryMode, SpellSearch filtering, and quick toggle sync.
 * Run: node modules/skillTierVisibilityTest.js
 */
var SkillTierVisibilityTest = {
    passed: 0,
    failed: 0,

    check: function(ok, name) {
        if (ok) { this.passed++; console.log('  [PASS] ' + name); }
        else { this.failed++; console.log('  [FAIL] ' + name); }
    },

    _makeToggleEl: function() {
        var classes = {}, attrs = {}, listeners = {};
        return {
            checked: false,
            classList: {
                add: function(c) { classes[c] = true; },
                remove: function(c) { delete classes[c]; },
                toggle: function(c, on) { if (on) classes[c] = true; else delete classes[c]; return !!on; },
                contains: function(c) { return !!classes[c]; }
            },
            setAttribute: function(k, v) { attrs[k] = String(v); },
            getAttribute: function(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
            addEventListener: function(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
            fire: function(type) {
                var list = listeners[type] || [];
                for (var i = 0; i < list.length; i++) list[i].call(this, { stopPropagation: function() {} });
            }
        };
    },

    _makeEnv: function() {
        var fs = require('fs'), vm = require('vm'), path = require('path');
        var els = {
            discoveryModeToggle: this._makeToggleEl(),
            hideAboveSkillTierToggle: this._makeToggleEl(),
            'discovery-mode-quick-btn': this._makeToggleEl(),
            'skill-tier-filter-quick-btn': this._makeToggleEl()
        };
        var counts = { saves: 0, canvasRefreshes: 0, smartRefreshes: 0, wheelRenders: 0 };
        var box = {
            console: { log: function() {}, warn: function() {}, error: function() {} },
            document: {
                getElementById: function(id) { return els[id] || null; },
                querySelector: function() { return null; },
                querySelectorAll: function() { return []; },
                addEventListener: function() {},
                documentElement: { style: { setProperty: function() {} } }
            },
            setTimeout: function() { return 1; },
            clearTimeout: function() {},
            t: function(k) { return k; },
            callCpp: function() {},
            WheelRenderer: { render: function() { counts.wheelRenders++; } },
            SmartRenderer: { refresh: function() { counts.smartRefreshes++; } },
            CanvasRenderer: {
                nodes: [],
                edges: [],
                _nodeMap: new Map(),
                _discoveryVisibleIds: null,
                _needsRender: false,
                refresh: function() { counts.canvasRefreshes++; this._buildDiscoveryVisibility(); }
            }
        };
        box.window = box;
        vm.createContext(box);
        ['constants.js', 'state.js', 'canvasRendererData.js', 'spellSearch.js', 'settingsPanel.js'].forEach(function(file) {
            var full = path.join(__dirname, file);
            vm.runInContext(fs.readFileSync(full, 'utf8'), box, { filename: full });
        });
        // Override autoSaveSettings after settingsPanel.js loads to count saves cleanly
        box.autoSaveSettings = function() { counts.saves++; };
        return { box: box, els: els, counts: counts };
    },

    _sampleTree: function() {
        var nodes = [
            { id: 'nov_root', formId: 'nov_root', name: 'Flames', school: 'Destruction', level: 'Novice', state: 'unlocked', x: 0, y: 0 },
            { id: 'app_avail', formId: 'app_avail', name: 'Firebolt', school: 'Destruction', level: 'Apprentice', state: 'available', x: 10, y: 0 },
            { id: 'adp_avail', formId: 'adp_avail', name: 'Fireball', school: 'Destruction', level: 'Adept', state: 'available', x: 20, y: 0 },
            { id: 'adp_lock', formId: 'adp_lock', name: 'Flame Cloak', school: 'Destruction', level: 'Adept', state: 'locked', x: 30, y: 0 },
            { id: 'exp_learn', formId: 'exp_learn', name: 'Incinerate', school: 'Destruction', level: 'Expert', state: 'learning', x: 40, y: 0 },
            { id: 'mas_unlk', formId: 'mas_unlk', name: 'Fire Storm', school: 'Destruction', level: 'Master', state: 'unlocked', x: 50, y: 0 },
            { id: 'exp_lock', formId: 'exp_lock', name: 'Wall of Flames', school: 'Destruction', level: 'Expert', state: 'locked', x: 60, y: 0 },
            { id: 'nov_lock', formId: 'nov_lock', name: 'Frostbite', school: 'Destruction', level: 'Novice', state: 'locked', x: 70, y: 0 },
            { id: 'custom_sch', formId: 'custom_sch', name: 'Void Bolt', school: 'Chronomancy', level: 'Master', state: 'available', x: 80, y: 0 },
            { id: 'unk_lvl', formId: 'unk_lvl', name: 'Mystery Ray', school: 'Destruction', level: 'Unknown', state: 'available', x: 90, y: 0 }
        ];
        var edges = [
            { from: 'nov_root', to: 'app_avail' },
            { from: 'nov_root', to: 'adp_lock' },    // 1-hop locked node above player skill (must stay hidden)
            { from: 'nov_root', to: 'nov_lock' },    // 1-hop locked node within player skill (must stay visible)
            { from: 'mas_unlk', to: 'exp_lock' }     // 1-hop locked node from unlocked high-tier spell (must stay hidden)
        ];
        var map = new Map();
        for (var i = 0; i < nodes.length; i++) map.set(nodes[i].id, nodes[i]);
        return { nodes: nodes, edges: edges, map: map };
    },

    _testSkillTierPredicate: function() {
        var env = this._makeEnv();
        var b = env.box;
        b.settings.hideAboveSkillTier = false;
        b.state.playerSkills = { Destruction: 30 };
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Master', state: 'locked' }),
            'Disabled filter never hides nodes');

        b.settings.hideAboveSkillTier = true;
        b.state.playerSkills = null;
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Master', state: 'locked' }),
            'Null playerSkills fallback never hides nodes');

        b.state.playerSkills = { Destruction: 30 };
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Novice', state: 'locked' }),
            'Novice (0) visible at skill 30');
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Apprentice', state: 'available' }),
            'Apprentice (25) visible at skill 30');
        this.check(b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Adept', state: 'available' }),
            'Adept (50) hidden at skill 30');
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Master', state: 'unlocked' }),
            'Unlocked spell stays visible above skill tier');
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Expert', state: 'learning' }),
            'Learning spell stays visible above skill tier');
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Chronomancy', level: 'Master', state: 'locked' }),
            'Custom school not in playerSkills is never hidden');
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Unknown', state: 'locked' }),
            'Unknown tier is never hidden');

        b.settings.cheatMode = true;
        this.check(!b.isNodeAbovePlayerSkillTier({ school: 'Destruction', level: 'Master', state: 'locked' }),
            'Cheat mode bypasses skill tier hiding');
    },

    _testCanvasVisibility: function() {
        var env = this._makeEnv();
        var b = env.box;
        var tree = this._sampleTree();
        b.CanvasRenderer.nodes = tree.nodes;
        b.CanvasRenderer.edges = tree.edges;
        b.CanvasRenderer._nodeMap = tree.map;
        b.state.playerSkills = { Destruction: 30 }; // Novice (0) + Apprentice (25) allowed

        // Both off -> null
        b.settings.discoveryMode = false;
        b.settings.hideAboveSkillTier = false;
        b.CanvasRenderer._buildDiscoveryVisibility();
        this.check(b.CanvasRenderer._discoveryVisibleIds === null, 'Both filters off leaves _discoveryVisibleIds null');

        // Skill tier only
        b.settings.hideAboveSkillTier = true;
        b.CanvasRenderer._buildDiscoveryVisibility();
        var vis = b.CanvasRenderer._discoveryVisibleIds;
        this.check(vis !== null && vis.has('nov_root') && vis.has('app_avail') && vis.has('nov_lock') &&
            vis.has('exp_learn') && vis.has('mas_unlk') && vis.has('custom_sch') && vis.has('unk_lvl'),
            'Skill tier only keeps in-tier, unlocked, learning, custom-school and unknown-tier nodes');
        this.check(!vis.has('adp_avail') && !vis.has('adp_lock') && !vis.has('exp_lock'),
            'Skill tier only hides available and locked nodes above skill tier');

        // Discovery + Skill tier combined (2nd-pass 1-hop locked nodes must respect skill tier!)
        b.settings.discoveryMode = true;
        b.CanvasRenderer._buildDiscoveryVisibility();
        vis = b.CanvasRenderer._discoveryVisibleIds;
        this.check(vis.has('nov_root') && vis.has('app_avail') && vis.has('nov_lock') &&
            vis.has('exp_learn') && vis.has('mas_unlk'),
            'Discovery + Skill tier shows unlocked/learning, in-tier available, and in-tier 1-hop locked');
        this.check(!vis.has('adp_avail') && !vis.has('adp_lock') && !vis.has('exp_lock'),
            'Discovery 2nd pass does not leak above-tier locked neighbors back in');

        // Cheat mode overrides both
        b.settings.cheatMode = true;
        b.CanvasRenderer._buildDiscoveryVisibility();
        this.check(b.CanvasRenderer._discoveryVisibleIds === null, 'Cheat mode clears visibility filter');
    },

    _testSpellSearch: function() {
        var env = this._makeEnv();
        var b = env.box;
        var tree = this._sampleTree();
        b.CanvasRenderer.nodes = tree.nodes;
        b.state.playerSkills = { Destruction: 30 };
        b.settings.discoveryMode = false;
        b.settings.hideAboveSkillTier = true;
        b.settings.cheatMode = false;

        var hits = b.SpellSearch.search(tree.nodes, '');
        var ids = hits.map(function(h) { return h.node.id; });
        this.check(ids.indexOf('app_avail') !== -1 && ids.indexOf('exp_learn') !== -1 && ids.indexOf('mas_unlk') !== -1,
            'SpellSearch includes in-tier and learned/learning spells when skill tier filter is on');
        this.check(ids.indexOf('adp_avail') === -1 && ids.indexOf('adp_lock') === -1 && ids.indexOf('exp_lock') === -1,
            'SpellSearch excludes spells hidden by skill tier filter');
    },

    _testQuickToggleSync: function() {
        var env = this._makeEnv();
        var b = env.box;
        b.state.treeData = { nodes: [] };
        b.setDiscoveryMode(true, false);
        this.check(b.settings.discoveryMode === true && env.els.discoveryModeToggle.checked === true &&
            env.els['discovery-mode-quick-btn'].classList.contains('active') &&
            env.els['discovery-mode-quick-btn'].getAttribute('aria-pressed') === 'true' &&
            env.counts.saves === 1,
            'setDiscoveryMode syncs checkbox, quick button active/aria-pressed and saves');

        b.setHideAboveSkillTier(true, false);
        this.check(b.settings.hideAboveSkillTier === true && env.els.hideAboveSkillTierToggle.checked === true &&
            env.els['skill-tier-filter-quick-btn'].classList.contains('active') &&
            env.els['skill-tier-filter-quick-btn'].getAttribute('aria-pressed') === 'true' &&
            env.counts.saves === 2,
            'setHideAboveSkillTier syncs checkbox, quick button active/aria-pressed and saves');

        b.setHideAboveSkillTier(false, true);
        this.check(b.settings.hideAboveSkillTier === false && env.els.hideAboveSkillTierToggle.checked === false &&
            !env.els['skill-tier-filter-quick-btn'].classList.contains('active') &&
            env.els['skill-tier-filter-quick-btn'].getAttribute('aria-pressed') === 'false' &&
            env.counts.saves === 2,
            'skipSave=true syncs UI without triggering autoSaveSettings');
    },

    _testReviewRegressions: function() {
        var fs = require('fs'), vm = require('vm'), path = require('path');
        var env = this._makeEnv();
        var b = env.box;
        ['hoverOverlay.js', 'bridgeView.js', 'canvasRendererNodes.js'].forEach(function(file) {
            var full = path.join(__dirname, file);
            vm.runInContext(fs.readFileSync(full, 'utf8'), b, { filename: full });
        });

        // 1. Skill tier filter alone must NOT turn locked in-tier spells into Discovery mystery nodes
        var tree = this._sampleTree();
        b.CanvasRenderer.nodes = tree.nodes;
        b.CanvasRenderer.edges = tree.edges;
        b.CanvasRenderer._nodeMap = tree.map;
        b.CanvasRenderer._nodesInBox = function() { return -1; };
        b.CanvasRenderer._backdrop = function() { return '#000'; };
        b.CanvasRenderer.rotation = 0;
        var mysteryCalls = 0, plainCalls = 0;
        b.CanvasRenderer._batchMysteryNode = function() { mysteryCalls++; };
        b.CanvasRenderer._batchPlainNode = function() { plainCalls++; return true; };
        b.NodeBatch = { begin: function() {}, flush: function() {}, useTurn: function() {} };
        b.state.playerSkills = { Destruction: 30 };
        b.settings.discoveryMode = false;
        b.settings.hideAboveSkillTier = true;
        b.settings.cheatMode = false;
        b.CanvasRenderer._buildDiscoveryVisibility();
        b.CanvasRenderer.renderNodes({}, -100, 200, -100, 200);
        this.check(mysteryCalls === 0 && plainCalls > 0 && !b.HoverOverlay._mysteryShown(b.CanvasRenderer),
            'Skill tier filter without Discovery Mode renders in-tier locked nodes normally, not as mystery');

        // 2. Hidden selected origin node must NOT draw BridgeView lines
        var strokes = 0;
        var fakeCtx = {
            save: function() {}, restore: function() {}, beginPath: function() {}, moveTo: function() {},
            quadraticCurveTo: function() {}, arc: function() {}, fill: function() {}, setLineDash: function() {},
            fillRect: function() {}, stroke: function() { strokes++; }
        };
        b.BridgeView.forNode = function() { return [{ other: 'nov_root', shared: 'element.fire' }]; };
        var hiddenNode = tree.map.get('adp_avail');
        b.BridgeView._renderBridgesOf(fakeCtx, b.CanvasRenderer, hiddenNode, 1);
        this.check(strokes === 0, 'BridgeView does not draw lines from a selected node hidden by skill tier filter');

        // 3. Simple LOD must NOT draw locked in-tier spells as mystery dim dots when Discovery Mode is off
        var simpleDimRects = 0, simpleNodeCalls = 0;
        var simpleCtx = {
            fillRect: function() { simpleDimRects++; },
            globalAlpha: 1, fillStyle: ''
        };
        b.CanvasRenderer._learningColor = function() { return '#fff'; };
        b.CanvasRenderer._getSchoolColor = function() { return '#f00'; };
        b.CanvasRenderer._renderNodeSimple = function() { simpleNodeCalls++; };
        b.CanvasRenderer.renderNodesSimple(simpleCtx, -100, 200, -100, 200);
        this.check(simpleDimRects === 0 && simpleNodeCalls > 0,
            'Simple LOD renders in-tier locked nodes normally without Discovery mystery dim dots');

        // 4. Minimal LOD must NOT highlight a selected node hidden by skill tier filter
        var minRects = 0;
        var minCtx = { fillRect: function() { minRects++; }, globalAlpha: 1, fillStyle: '' };
        b.CanvasRenderer.nodes = [hiddenNode];
        b.CanvasRenderer.selectedNode = hiddenNode;
        b.CanvasRenderer.hoveredNode = null;
        b.CanvasRenderer._getSchoolColor = function() { return '#f00'; };
        b.CanvasRenderer.renderNodesMinimal(minCtx, -100, 200, -100, 200);
        this.check(minRects === 0, 'Minimal LOD skips highlight dot for hidden selected node');

        // 5. Labels must NOT emit candidates for available nodes hidden by skill tier filter
        vm.runInContext(fs.readFileSync(path.join(__dirname, 'canvasRendererLabels.js'), 'utf8'), b);
        b.TreeStyle = {
            clipLabel: function(s) { return s; },
            tokens: { labelUnlocked: '#fff', labelAvailable: '#fff', labelLocked: '#888', labelHidden: '#666', labelMaxChars: 30 }
        };
        b.CanvasRenderer.nodes = tree.nodes;
        b.CanvasRenderer._width = 800; b.CanvasRenderer._height = 600;
        b.CanvasRenderer.zoom = 1; b.CanvasRenderer.panX = 0; b.CanvasRenderer.panY = 0;
        b.CanvasRenderer.LABEL_MIN_ZOOM = 0.2; b.CanvasRenderer.LABEL_FOCUS_ZOOM = 0.4; b.CanvasRenderer.MAX_LABELS_FOCUS = 20;
        b.CanvasRenderer._labelFontSize = function() { return 12; };
        b.CanvasRenderer._labelWorldBox = function() { return { l: -1000, r: 1000, t: -1000, b: 1000 }; };
        b.CanvasRenderer._labelTextOf = function(n) { return n.state === 'available' ? n.name : null; };
        b.CanvasRenderer._labelPriority = function() { return 2; };
        var candRes = b.CanvasRenderer._labelCandidates(400, 300, 1, 0, 0);
        var candIds = candRes.candidates.map(function(c) { return c.node.id; });
        this.check(candIds.indexOf('app_avail') !== -1 && candIds.indexOf('adp_avail') === -1,
            'Labels skip available nodes hidden by skill tier filter');
    },

    run: function() {
        this.passed = 0;
        this.failed = 0;
        console.log('[SkillTierVisibilityTest]');
        var self = this;
        ['_testSkillTierPredicate', '_testCanvasVisibility', '_testSpellSearch', '_testQuickToggleSync', '_testReviewRegressions'].forEach(function(name) {
            try { self[name](); }
            catch (e) { self.check(false, name + ' threw: ' + (e && e.stack ? e.stack : e)); }
        });
        console.log('[SkillTierVisibilityTest] ' + this.passed + ' passed, ' + this.failed + ' failed');
        return { passed: this.passed, failed: this.failed };
    }
};

if (typeof window !== 'undefined') window.SkillTierVisibilityTest = SkillTierVisibilityTest;
if (typeof module !== 'undefined') module.exports = SkillTierVisibilityTest;
if (typeof require === 'function' && require.main === module) {
    process.exitCode = SkillTierVisibilityTest.run().failed ? 1 : 0;
}
