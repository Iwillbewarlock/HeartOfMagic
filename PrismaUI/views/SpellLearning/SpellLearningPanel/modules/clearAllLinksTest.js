/**
 * ClearAllLinksTest - isolated Node tests for EditMode's bulk link removal.
 * Run: node -e "var r=require('./clearAllLinksTest.js').run();process.exitCode=r.failed?1:0"
 * Loads the real editMode.js and resetConfirm.js with page globals in a VM,
 * following panelRefreshTest.js's check/run and CommonJS export convention.
 */
var ClearAllLinksTest = {
    passed: 0,
    failed: 0,

    check: function(ok, name) {
        if (ok) { this.passed++; console.log('  [PASS] ' + name); }
        else { this.failed++; console.log('  [FAIL] ' + name); }
    },

    _copy: function(value) { return JSON.parse(JSON.stringify(value)); },
    _equal: function(a, b) { return JSON.stringify(a) === JSON.stringify(b); },

    _button: function() {
        var attrs = {}, classes = {};
        return {
            listeners: {}, style: {},
            addEventListener: function(event, fn) { this.listeners[event] = fn; },
            getAttribute: function(key) { return attrs[key] || null; },
            setAttribute: function(key, value) { attrs[key] = value; },
            removeAttribute: function(key) { delete attrs[key]; },
            querySelector: function() { return null; },
            classList: {
                add: function(key) { classes[key] = true; },
                remove: function(key) { delete classes[key]; },
                contains: function(key) { return !!classes[key]; }
            }
        };
    },

    _env: function(sharedEdges) {
        var fs = require('fs'), vm = require('vm'), path = require('path');
        var nodes = [
            { id: 'P', formId: 'P', x: 0, y: 0, isRoot: true, prerequisites: [], hardPrereqs: [], softPrereqs: [], softNeeded: 0, children: ['S', 'T'] },
            { id: 'X', formId: 'X', x: 25, y: 40, isRoot: true, prerequisites: [], hardPrereqs: [], softPrereqs: [], softNeeded: 0, children: ['S'] },
            { id: 'S', formId: 'S', x: 50, y: 80, isRoot: false, prerequisites: ['P', 'X', 'T'], hardPrereqs: ['P'], softPrereqs: ['X', 'T'], softNeeded: 2, children: [] },
            { id: 'T', formId: 'T', x: 75, y: 120, isRoot: false, prerequisites: ['P'], hardPrereqs: ['P'], softPrereqs: [], softNeeded: 0, children: ['S'] }
        ];
        var rawNodes = this._copy(nodes);
        delete rawNodes[0].x;
        delete rawNodes[0].y;
        rawNodes[1].spellId = 'X';
        delete rawNodes[1].formId;
        delete rawNodes[1].id;
        rawNodes[1].x = null;
        rawNodes[1].y = 999;
        rawNodes[2].x = 500;
        rawNodes[2].y = 800;
        rawNodes[3].y = null;
        var edges = [{ from: 'P', to: 'S' }, { from: 'X', to: 'S' }, { from: 'T', to: 'S' }, { from: 'P', to: 'T' }];
        var raw = { schools: { Destruction: { nodes: [rawNodes[0], rawNodes[2], rawNodes[3]] }, Alteration: { nodes: [rawNodes[1]] } } };
        var env = { nodes: nodes, rawNodes: rawNodes, raw: raw, saves: 0, details: [], statuses: [], now: 1000, stopped: 0, timers: {} };
        var buttons = {};
        var self = this;
        ['edit-tree-btn', 'edit-tool-move', 'edit-tool-pen', 'edit-tool-eraser', 'edit-tool-clear-links', 'edit-tools'].forEach(function(id) {
            buttons[id] = self._button();
        });
        env.buttons = buttons;
        var box = {
            console: { log: function() {}, warn: function() {} },
            document: {
                readyState: 'loading',
                getElementById: function(id) { return buttons[id] || null; },
                querySelectorAll: function() { return []; },
                addEventListener: function() {}, removeEventListener: function() {}
            },
            addEventListener: function() {},
            setTimeout: function(fn) { var id = ++env.nextTimer; env.timers[id] = fn; return id; },
            clearTimeout: function(id) { delete env.timers[id]; },
            setI18n: function() {},
            t: function(key) { return key; },
            setTreeStatus: function() {},
            setTreeStatusKey: function(key, params, fallback) { env.statuses.push({ key: key, params: params, fallback: fallback }); },
            saveTreeToFile: function() { env.saves++; return true; },
            showSpellDetails: function(node) { env.details.push(node); },
            state: { treeData: { nodes: nodes, edges: sharedEdges ? edges : this._copy(edges), rawData: raw }, selectedNode: nodes[2] },
            CanvasRenderer: {
                nodes: nodes, edges: edges,
                _nodeMap: new Map(nodes.map(function(node) { return [node.formId, node]; })),
                _cullDirty: false, _needsRender: false,
                _buildDiscoveryVisibility: function() {}
            }
        };
        env.nextTimer = 0;
        box.window = box;
        vm.createContext(box);
        ['resetConfirm.js', 'editMode.js'].forEach(function(name) {
            var file = path.join(__dirname, name);
            vm.runInContext(fs.readFileSync(file, 'utf8'), box, { filename: file });
        });
        box.ResetConfirm._now = function() { return env.now; };
        env.box = box;
        env.edit = box.EditMode;
        env.canvas = box.CanvasRenderer;
        env.edit.isActive = true;
        env.edit.init();
        env.click = function() {
            buttons['edit-tool-clear-links'].listeners.click({ stopPropagation: function() { env.stopped++; } });
        };
        env.lastStatus = function() { return env.statuses[env.statuses.length - 1]; };
        return env;
    },

    _empty: function(env) {
        env.nodes.forEach(function(node) {
            node.prerequisites = []; node.hardPrereqs = []; node.softPrereqs = [];
            node.softNeeded = 0; node.children = [];
        });
        env.canvas.edges.length = 0;
        env.box.state.treeData.edges.length = 0;
    },

    _listsEmpty: function(nodes) {
        return nodes.every(function(node) {
            return node.prerequisites.length === 0 && node.hardPrereqs.length === 0 &&
                node.softPrereqs.length === 0 && node.children.length === 0 && node.softNeeded === 0;
        });
    },

    _testEmpty: function() {
        var env = this._env();
        this._empty(env);
        var before = JSON.stringify(env.raw);
        this.check(env.edit.clearAllLinks() === 0 && env.edit.undoStack.length === 0 && env.saves === 0,
            'No links: returns zero without an undo or save');
        this.check(env.lastStatus().key === 'editMode.noLinksToClear' && JSON.stringify(env.raw) === before &&
            !env.canvas._cullDirty && !env.edit._prereqsChanged, 'No links: status only, tree and dirty flags unchanged');
        env.canvas.nodes = null;
        this.check(env.edit.clearAllLinks() === 0, 'Missing canvas nodes: safe no-op');
        env.canvas.nodes = env.nodes;
        env.canvas.edges = null;
        this.check(env.edit.clearAllLinks() === 0, 'Missing canvas edges: safe no-op');
        delete env.box.CanvasRenderer;
        this.check(env.edit.clearAllLinks() === 0, 'Missing renderer: safe no-op');
    },

    _testRoundTrip: function() {
        var self = this;
        [false, true].forEach(function(shared) {
            ['absent', false, true].forEach(function(trust) {
                var env = self._env(shared), label = ' (shared=' + shared + ', trust=' + trust + ')';
                if (trust !== 'absent') env.raw.trustPrereqs = trust;
                var before = self._copy(env.nodes), edges = self._copy(env.canvas.edges);
                var canvasEdges = env.canvas.edges, treeEdges = env.box.state.treeData.edges;
                var originalChildren = env.nodes[0].children, originalSoft = env.nodes[2].softPrereqs, originalEdge = canvasEdges[0];
                self.check(env.edit._countAllLinks() === 4 && env.edit.clearAllLinks() === 4,
                    'Counts unique links across every list' + label);
                var action = env.edit.undoStack[0];
                self.check(env.edit.undoStack.length === 1 && action.type === 'clearAllLinks' &&
                    self._equal(action.data.nodes.S.softPrereqs, ['X', 'T']) &&
                    action.data.nodes.S.softNeeded === 2 && self._equal(action.data.edges, edges),
                    'One undo snapshot contains all node requirements and edges' + label);
                self.check(action.data.nodes.P.children !== originalChildren && action.data.nodes.S.softPrereqs !== originalSoft &&
                    action.data.edges[0] !== originalEdge &&
                    action.data.hadTrustPrereqs === (trust !== 'absent') &&
                    (trust === 'absent' || action.data.prevTrustPrereqs === trust),
                    'Snapshot copies arrays and edges and records prior trust property existence and value' + label);
                self.check(self._listsEmpty(env.nodes) && self._listsEmpty(env.rawNodes) &&
                    canvasEdges.length === 0 && treeEdges.length === 0 &&
                    env.canvas.edges === canvasEdges && env.box.state.treeData.edges === treeEdges,
                    'All lists and both edge arrays cleared in place, raw data synchronized' + label);
                self.check(env.nodes.every(function(node, i) {
                    return node.isRoot === before[i].isRoot && node.x === before[i].x && node.y === before[i].y;
                }), 'Roots and live coordinates retained' + label);
                self.check(env.rawNodes[0].x === 0 && env.rawNodes[0].y === 0 &&
                    env.rawNodes[1].x === 25 && env.rawNodes[1].y === 40 &&
                    env.rawNodes[3].x === 75 && env.rawNodes[3].y === 120 &&
                    env.rawNodes[2].x === 500 && env.rawNodes[2].y === 800,
                    'Missing/null coordinates backfilled across schools, complete coordinates retained' + label);
                self.check(env.raw.trustPrereqs === true && env.canvas._cullDirty === true &&
                    env.canvas._needsRender === true && env.edit._prereqsChanged === true &&
                    env.saves === 1 && env.details[0] === env.nodes[2] &&
                    env.lastStatus().key === 'editMode.clearedAllLinks' && env.lastStatus().params.count === 4,
                    'Clear saves, invalidates rendering and prerequisites, refreshes the selected card and status' + label);
                self.check(env.edit.clearAllLinks() === 0 && env.edit.undoStack.length === 1 && env.saves === 1,
                    'Repeated clear adds no empty undo' + label);
                env.canvas._cullDirty = false;
                env.canvas._needsRender = false;
                env.edit._prereqsChanged = false;
                env.edit.undo();
                self.check(self._equal(env.nodes, before) && self._equal(canvasEdges, edges) &&
                    self._equal(treeEdges, edges) && env.edit.undoStack.length === 0,
                    'Undo restores all links, softNeeded and both edge arrays' + label);
                self.check(trust === 'absent' ? !Object.prototype.hasOwnProperty.call(env.raw, 'trustPrereqs') :
                    env.raw.trustPrereqs === trust, 'Undo restores trustPrereqs existence and value' + label);
                self.check(env.rawNodes.every(function(raw, i) {
                    return ['prerequisites', 'hardPrereqs', 'softPrereqs', 'children', 'softNeeded'].every(function(key) {
                        return self._equal(raw[key], before[i][key]);
                    });
                }) && env.rawNodes[2].softPrereqs !== env.nodes[2].softPrereqs &&
                    env.nodes[2].softPrereqs !== action.data.nodes.S.softPrereqs,
                    'Undo syncs raw lists without aliasing the snapshot or live lists' + label);
                self.check(env.saves === 2 && env.details.length === 2 && env.canvas._cullDirty &&
                    env.canvas._needsRender && env.edit._prereqsChanged,
                    'Undo saves and refreshes rendering, prerequisites and selected card' + label);
            });
        });
    },

    _testDeletedNode: function() {
        var env = this._env(), self = this;
        env.edit.clearAllLinks();
        var removed = env.nodes.splice(3, 1)[0];
        env.canvas._nodeMap.delete('T');
        env.raw.schools.Destruction.nodes.pop();
        env.edit.undo();
        this.check(this._listsEmpty([removed]), 'Undo leaves a removed node object untouched');
        this.check(env.nodes.every(function(node) {
            return ['prerequisites', 'hardPrereqs', 'softPrereqs', 'children'].every(function(key) {
                return node[key].indexOf('T') === -1;
            });
        }) && env.raw.schools.Destruction.nodes.every(function(node) {
            return node.children.indexOf('T') === -1 && node.prerequisites.indexOf('T') === -1;
        }), 'Deleted node excluded from every restored list and raw data');
        this.check(this._equal(env.nodes[2].softPrereqs, ['X']) && env.nodes[2].softNeeded === 1 &&
            env.rawNodes[2].softNeeded === 1, 'softNeeded clamped to surviving soft prerequisites');
        var expected = [{ from: 'P', to: 'S' }, { from: 'X', to: 'S' }];
        this.check(this._equal(env.canvas.edges, expected) && this._equal(env.box.state.treeData.edges, expected),
            'Edges to and from deleted nodes excluded in both edge arrays');
        this.check(!Object.prototype.hasOwnProperty.call(env.raw, 'trustPrereqs') && env.saves === 2,
            'Deletion-safe undo restores absent trust flag and saves');

        env = this._env();
        env.edit.clearAllLinks();
        // Remove the dependent node from the authoritative map only: stale arrays must not restore it.
        var deletedDependent = env.nodes[2];
        env.canvas._nodeMap.delete('S');
        env.edit.undo();
        this.check(this._listsEmpty([deletedDependent]) && env.nodes.every(function(node) {
            return node.children.indexOf('S') === -1;
        }) && env.canvas.edges.every(function(edge) { return edge.from !== 'S' && edge.to !== 'S'; }),
            'The current node map governs restoration, even when nodes array retains a deleted object');

        ['prerequisites', 'hardPrereqs', 'softPrereqs', 'children'].forEach(function(key) {
            env = self._env();
            self._empty(env);
            env.nodes[2][key] = ['P'];
            if (key === 'softPrereqs') env.nodes[2].softNeeded = 1;
            self.check(env.edit.clearAllLinks() === 1 && self._listsEmpty(env.nodes),
                'Undrawn ' + key + ' link is counted and cleared');
        });
    },

    _testConfirmation: function() {
        var env = this._env(), R = env.box.ResetConfirm, btn = env.buttons['edit-tool-clear-links'];
        env.click();
        this.check(env.stopped === 1 && R.isArmed(btn) && env.saves === 0 && env.edit.undoStack.length === 0 &&
            env.lastStatus().key === 'editMode.confirmClearLinks' && env.lastStatus().params.count === 4,
            'First click stops propagation, arms ResetConfirm, shows count and does not clear');
        env.now += R.MIN_CONFIRM_MS - 1;
        env.click();
        this.check(R.isArmed(btn) && env.saves === 0, 'Immediate double-click does not confirm');
        env.now++;
        env.click();
        this.check(!R.isArmed(btn) && env.saves === 1 && env.edit.undoStack.length === 1 &&
            env.lastStatus().key === 'editMode.clearedAllLinks', 'Second deliberate click clears exactly once');
        env.click();
        this.check(env.edit.undoStack.length === 1 && env.saves === 1 && !R.isArmed(btn) &&
            env.lastStatus().key === 'editMode.noLinksToClear', 'Click on empty tree shows no-links status without arming');

        env = this._env(); R = env.box.ResetConfirm; btn = env.buttons['edit-tool-clear-links'];
        env.click();
        this._empty(env);
        env.click();
        this.check(!R.isArmed(btn) && env.saves === 0 && env.edit.undoStack.length === 0 &&
            env.lastStatus().key === 'editMode.noLinksToClear', 'Links disappearing while armed disarms without empty undo');

        env = this._env(); R = env.box.ResetConfirm; btn = env.buttons['edit-tool-clear-links'];
        env.click();
        env.edit.selectTool('pen');
        this.check(!R.isArmed(btn) && env.edit.currentTool === 'pen' && Object.keys(env.timers).length === 0,
            'selectTool disarms pending clear and cancels its timer');
        env.now += R.MIN_CONFIRM_MS;
        env.click();
        this.check(R.isArmed(btn) && env.saves === 0, 'Click after tool switch starts a fresh confirmation');
        env.edit.deactivate();
        this.check(!R.isArmed(btn) && !env.edit.isActive && Object.keys(env.timers).length === 0,
            'deactivate disarms pending clear and cancels its timer');

        env = this._env(); R = env.box.ResetConfirm; btn = env.buttons['edit-tool-clear-links'];
        env.click();
        env.now += R.ARM_MS;
        env.timers[R._timer]();
        env.click();
        this.check(R.isArmed(btn) && env.saves === 0, 'Expired confirmation requires arming again');

        env = this._env();
        env.box.ResetConfirm = undefined;
        env.click();
        this.check(env.saves === 1 && env.edit.undoStack.length === 1 && env.stopped === 1,
            'Without ResetConfirm the click clears directly');
        env.edit.selectTool('move');
        env.edit.deactivate();
        this.check(!env.edit.isActive, 'Tool switch and deactivate tolerate absent ResetConfirm');
    },

    run: function() {
        this.passed = 0; this.failed = 0;
        console.log('[ClearAllLinksTest]');
        var self = this;
        ['_testEmpty', '_testRoundTrip', '_testDeletedNode', '_testConfirmation'].forEach(function(name) {
            try { self[name](); }
            catch (error) { self.check(false, name + ': ' + (error.stack || error.message)); }
        });
        console.log('[ClearAllLinksTest] ' + this.passed + ' passed, ' + this.failed + ' failed');
        return { passed: this.passed, failed: this.failed };
    }
};

if (typeof window !== 'undefined') window.ClearAllLinksTest = ClearAllLinksTest;
if (typeof module !== 'undefined') module.exports = ClearAllLinksTest;
if (typeof require === 'function' && require.main === module) {
    process.exitCode = ClearAllLinksTest.run().failed ? 1 : 0;
}
