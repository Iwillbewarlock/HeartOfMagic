/**
 * PanelHostSettingTest - node tests for Settings > UI Display > Panel Framework
 * (panelHostSetting.js, run-tests.js).
 *
 * Checks: PrismaUI by default, Magelight chosen and saved, save -> load round trip into
 * config.panelHost, an unknown or missing value back to PrismaUI.
 *
 * Depends on: panelHostSetting.js - under node this file runs it into the global scope
 * the way the page's script tag does. Swaps the globals `settings`, `document` and
 * `autoSaveSettings` for its own while it runs.
 */

var PanelHostSettingTest = {

    passed: 0,
    failed: 0,

    check: function(ok, name) {
        if (ok) { this.passed++; console.log('  [PASS] ' + name); }
        else { this.failed++; console.log('  [FAIL] ' + name); }
    },

    _load: function(g) {
        if (typeof g.PanelHostSetting !== 'undefined' || typeof require !== 'function') return;
        var vm = require('vm'), fs = require('fs'), path = require('path');
        var file = path.join(__dirname, 'panelHostSetting.js');
        vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
    },

    _el: function() {
        return {
            value: '',
            _listeners: {},
            addEventListener: function(type, fn) { this._listeners[type] = fn; },
            fire: function(type) { if (this._listeners[type]) this._listeners[type].call(this); }
        };
    },

    run: function() {
        var g = (typeof global !== 'undefined') ? global : window;
        this.passed = 0;
        this.failed = 0;
        try { this._load(g); } catch (e) { console.log('  load failed: ' + e.message); }
        if (typeof g.PanelHostSetting === 'undefined') {
            this.check(false, 'panelHostSetting.js loaded');
            return { passed: this.passed, failed: this.failed };
        }

        var oldSettings = g.settings, oldDocument = g.document, oldAutoSave = g.autoSaveSettings;
        var self = this;
        try {
            var noteEl = {
                textContent: '',
                _cls: { hidden: true },
                classList: {
                    add: function(c) { noteEl._cls[c] = true; },
                    remove: function(c) { delete noteEl._cls[c]; },
                    contains: function(c) { return !!noteEl._cls[c]; }
                }
            };
            var els = { panelHostSelect: this._el(), panelHostActive: noteEl };
            var saves = 0;
            g.document = { getElementById: function(id) { return els[id] || null; } };
            g.autoSaveSettings = function() { saves++; };
            g.settings = {};
            var PH = g.PanelHostSetting;
            PH.activeHost = '';

            PH.init();
            self.check(els.panelHostSelect.value === 'prismaui', 'no saved setting: PrismaUI');
            self.check(noteEl.classList.contains('hidden'), 'active note hidden before C++ reports activePanelHost');

            els.panelHostSelect.value = 'magelight';
            els.panelHostSelect.fire('change');
            self.check(g.settings.panelHost === 'magelight' && saves === 1, 'choosing Magelight saves it');

            var config = PH.saveTo({});
            self.check(config.panelHost === 'magelight' && config.activePanelHost === undefined, 'saved as config.panelHost without activePanelHost');

            g.settings = {};
            PH.loadFrom({ panelHost: 'magelight', activePanelHost: 'prismaui' });
            self.check(g.settings.panelHost === 'magelight' && els.panelHostSelect.value === 'magelight',
                'save -> load keeps Magelight');
            self.check(!noteEl.classList.contains('hidden') && noteEl.textContent.indexOf('PrismaUI') >= 0 && noteEl.textContent.indexOf('Magelight UI') >= 0,
                'active note shows running host and pending restart switch');

            PH.loadFrom({ panelHost: 'prismaui', activePanelHost: 'prismaui' });
            self.check(!noteEl.classList.contains('hidden') && noteEl.textContent.indexOf('PrismaUI') >= 0 && noteEl.textContent.indexOf('restart') < 0,
                'active note shows running host when matching selection');

            PH.loadFrom({ panelHost: 'ultralight' });
            self.check(g.settings.panelHost === 'prismaui' && els.panelHostSelect.value === 'prismaui',
                'an unknown value falls back to PrismaUI');

            PH.loadFrom({});
            self.check(g.settings.panelHost === 'prismaui', 'a config without it: PrismaUI');

            els.panelHostSelect.value = 'xx';
            els.panelHostSelect.fire('change');
            self.check(g.settings.panelHost === 'prismaui' && els.panelHostSelect.value === 'prismaui',
                'an unknown choice snaps back to PrismaUI');
        } finally {
            g.settings = oldSettings;
            g.document = oldDocument;
            g.autoSaveSettings = oldAutoSave;
        }
        return { passed: this.passed, failed: this.failed };
    }
};

if (typeof module !== 'undefined') module.exports = PanelHostSettingTest;
if (typeof window !== 'undefined') window.PanelHostSettingTest = PanelHostSettingTest;
