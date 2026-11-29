/**
 * ScanModalsTest - node tests for BlacklistByPlugin, StartingSpellsModal,
 * ScanStage.startingSpellsLine, and the blacklist plugin preservation fix (run-tests.js).
 *
 * Covers normal, boundary, and failure/fallback cases:
 * - BlacklistByPlugin: candidate + blacklisted grouping, plugin search, spell search,
 *   plugin-disabled detection (case-insensitive fold), stable key blacklist matching.
 * - StartingSpellsModal: Novice-only default, automatic fallback when a school has 0
 *   Novice spells, all-tiers toggle, plugin name search, tier-first sorting,
 *   countFixedRoots (missing plugin ignored), selectSpell & clearSchool persistence.
 * - settingsPanel.js: loadBlacklistSpellSources preserves plugin & addToBlacklist saves
 *   stable plugin + localFormId (fixes empty plugin bug).
 * - ScanStage: startingSpellsLine auto vs fixed.
 */

var ScanModalsTest = {

    passed: 0,
    failed: 0,

    check: function(ok, name) {
        if (ok) { this.passed++; console.log('  [PASS] ' + name); }
        else { this.failed++; console.log('  [FAIL] ' + name); }
    },

    _load: function(g) {
        if (typeof require !== 'function') return false;
        var vm = require('vm'), fs = require('fs'), path = require('path');
        var files = [
            ['proceduralTreeBuilder.js', 'spellPluginName'],
            ['uiHelpers.js', 'findScanSpellForEntry'],
            ['blacklistByPlugin.js', 'BlacklistByPlugin'],
            ['startingSpellsModal.js', 'StartingSpellsModal'],
            ['scanStage.js', 'ScanStage'],
            ['settingsPanel.js', 'loadBlacklistSpellSources']
        ];
        for (var i = 0; i < files.length; i++) {
            if (typeof g[files[i][1]] !== 'undefined') continue;
            var file = path.join(__dirname, files[i][0]);
            vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
        }
        return typeof g.BlacklistByPlugin !== 'undefined' && typeof g.StartingSpellsModal !== 'undefined';
    },

    run: function() {
        var g = (typeof global !== 'undefined') ? global : window;
        this.passed = 0;
        this.failed = 0;
        try { this._load(g); } catch (e) { console.log('  load failed: ' + e.message); }
        if (typeof g.BlacklistByPlugin === 'undefined' || typeof g.StartingSpellsModal === 'undefined') {
            this.check(false, 'blacklistByPlugin.js and startingSpellsModal.js loaded');
            return { passed: this.passed, failed: this.failed };
        }

        var oldState = g.state, oldSettings = g.settings;
        var oldAutoSave = g.autoSaveSettings, oldUpdatePrimed = g.updatePrimedCount;
        var oldDoc = g.document, oldTreePreview = g.TreePreview;
        var savedCount = 0, dirtyCount = 0;
        try {
            g.autoSaveSettings = function() { savedCount++; };
            g.updatePrimedCount = function() {};
            g.TreePreview = { _markDirty: function() { dirtyCount++; } };
            g.document = {
                getElementById: function() { return null; },
                querySelector: function() { return null; },
                querySelectorAll: function() { return []; }
            };

            var sampleSpells = [
                { formId: '0x00012FCD', name: 'Flames', school: 'Destruction', skillLevel: 'Novice', plugin: 'Skyrim.esm', taughtByTome: true },
                { formId: '0x00012FCE', name: 'Frostbite', school: 'Destruction', skillLevel: 'Novice', plugin: 'Skyrim.esm', taughtByTome: true },
                { formId: '0x0001C789', name: 'Fireball', school: 'Destruction', skillLevel: 'Adept', plugin: 'Skyrim.esm', taughtByTome: true },
                { formId: '0x12000801', name: 'Summon Altano', school: 'Conjuration', skillLevel: 'Master', plugin: 'Vigilant.esm', taughtByTome: true },
                { formId: '0x12000802', name: 'Stendarr Blessing', school: 'Restoration', skillLevel: 'Apprentice', plugin: 'Vigilant.esm', taughtByTome: true },
                { formId: '0x12000803', name: 'NPC Script Spell', school: 'Conjuration', skillLevel: 'Novice', plugin: 'Vigilant.esm', taughtByTome: false },
                { formId: '0xFE001001', name: 'Arcane Surge', school: 'MysticCustom', skillLevel: 'Expert', persistentId: 'CustomPack.esl|0x000001', taughtByTome: true }
            ];

            g.state = { lastSpellData: { spells: sampleSpells } };
            g.settings = {
                spellBlacklist: [
                    { formId: '0x12000801', name: 'Summon Altano', school: 'Conjuration', plugin: 'Vigilant.esm', localFormId: '000801' }
                ],
                pluginWhitelist: [
                    { plugin: 'vigilant.esm', enabled: false }
                ],
                selectedRoots: {}
            };

            // 1. BlacklistByPlugin: grouping, candidate filtering, disabled state
            var BP = g.BlacklistByPlugin;
            var groups = BP.buildPluginIndex(sampleSpells, g.settings.spellBlacklist, g.settings.pluginWhitelist);
            this.check(groups.length === 3, 'buildPluginIndex groups spells into 3 plugins');
            var vig = groups.filter(function(x) { return x.plugin === 'Vigilant.esm'; })[0];
            this.check(vig && vig.totalCount === 2 && vig.excludedCount === 1 && vig.disabled === true,
                'Vigilant.esm skips non-tome spell, counts 1 excluded, detects disabled (case-folded)');
            this.check(vig && vig.spells[0].name === 'Summon Altano',
                'blacklisted spells sort to the top inside a plugin');

            var espHit = BP.filterPlugins(groups, 'vigil');
            this.check(espHit.length === 1 && espHit[0].plugin === 'Vigilant.esm',
                'filterPlugins matches ESP substring case-insensitively');
            this.check(BP.filterPlugins(groups, 'NoSuchMod').length === 0,
                'filterPlugins returns empty array when nothing matches');

            var inPlug = BP.filterPluginSpells(vig.spells, 'altano');
            this.check(inPlug.length === 1 && inPlug[0].formId === '0x12000801',
                'filterPluginSpells matches spell name inside selected plugin');

            // 2. settingsPanel.js: loadBlacklistSpellSources preserves plugin & addToBlacklist writes stable key
            var sources = g.loadBlacklistSpellSources();
            var altanoSrc = sources.filter(function(s) { return s.formId === '0x12000801'; })[0];
            var customSrc = sources.filter(function(s) { return s.formId === '0xFE001001'; })[0];
            this.check(altanoSrc && altanoSrc.plugin === 'Vigilant.esm',
                'loadBlacklistSpellSources preserves plugin from scan data');
            this.check(customSrc && customSrc.plugin === 'CustomPack.esl',
                'loadBlacklistSpellSources extracts plugin from persistentId for light plugins');

            var oldLog = console.log;
            console.log = function() {};
            try {
                g.addToBlacklist(customSrc, true);
            } finally {
                console.log = oldLog;
            }
            var added = g.settings.spellBlacklist.filter(function(e) { return e.formId === '0xFE001001'; })[0];
            this.check(added && added.plugin === 'CustomPack.esl' && added.localFormId === '001',
                'addToBlacklist stores stable plugin + localFormId instead of empty plugin');

            // 3. StartingSpellsModal: schools ordering, Novice-only default, zero-Novice fallback, all-tiers
            var SM = g.StartingSpellsModal;
            var schools = SM.schoolsFromSpells(sampleSpells);
            this.check(schools[0] === 'Destruction' && schools[1] === 'Restoration' && schools[schools.length - 1] === 'MysticCustom',
                'schoolsFromSpells puts standard schools first and custom schools after');

            var destSpells = sampleSpells.filter(function(s) { return s.school === 'Destruction'; });
            var novOnly = SM.filterSpells(destSpells, { noviceOnly: true, search: '' });
            this.check(novOnly.effectiveNoviceOnly === true && novOnly.autoFallback === false && novOnly.spells.length === 2,
                'filterSpells defaults to Novice-only when Novice spells exist');

            var allTiers = SM.filterSpells(destSpells, { noviceOnly: false, search: '' });
            this.check(allTiers.spells.length === 3 && allTiers.spells[2].name === 'Fireball',
                'filterSpells with noviceOnly=false shows all tiers sorted lowest tier first');

            var customOnly = sampleSpells.filter(function(s) { return s.school === 'MysticCustom'; });
            var fallback = SM.filterSpells(customOnly, { noviceOnly: true, search: '' });
            this.check(fallback.autoFallback === true && fallback.effectiveNoviceOnly === false && fallback.spells.length === 1,
                'filterSpells automatically falls back to all tiers when a school has 0 Novice spells');

            var byPlugin = SM.filterSpells(customOnly, { noviceOnly: false, search: 'custompack.esl' });
            this.check(byPlugin.spells.length === 1 && byPlugin.spells[0].formId === '0xFE001001',
                'StartingSpellsModal.filterSpells matches plugin name in search');

            // 4. StartingSpellsModal: selectSpell, countFixedRoots, clearSchool, ScanStage line
            savedCount = 0;
            SM.selectSpell('Destruction', sampleSpells[0]);
            this.check(g.settings.selectedRoots['Destruction:0'] &&
                g.settings.selectedRoots['Destruction:0'].plugin === 'Skyrim.esm' &&
                g.settings.selectedRoots['Destruction:0'].localFormId === '012fcd',
                'selectSpell writes Destruction:0 with stable plugin + localFormId');
            this.check(SM.countFixedRoots(g.settings.selectedRoots, true) === 1,
                'countFixedRoots counts 1 active fixed school');

            // Missing plugin root should not be counted when scan is present
            g.settings.selectedRoots['Illusion:0'] = {
                formId: '0x99000111', name: 'Gone', school: 'Illusion', rootIndex: 0,
                plugin: 'Removed.esp', localFormId: '000111'
            };
            this.check(SM.countFixedRoots(g.settings.selectedRoots, true) === 1,
                'countFixedRoots ignores fixed root whose plugin is no longer in scan');
            this.check(SM.countFixedRoots(g.settings.selectedRoots, false) === 2,
                'countFixedRoots counts saved entries before a scan runs');

            var lineAuto = g.ScanStage.startingSpellsLine(0);
            var lineFixed = g.ScanStage.startingSpellsLine(2);
            this.check(lineAuto[0] === 'scan.startingSpellsAuto' && lineFixed[0] === 'scan.startingSpellsFixed' && lineFixed[1].count === 2,
                'ScanStage.startingSpellsLine returns auto key for 0 and fixed key with count for >0');

            SM.clearSchool('Destruction');
            this.check(!g.settings.selectedRoots['Destruction:0'] && savedCount >= 2 && dirtyCount >= 2,
                'clearSchool deletes Destruction:0, marks TreePreview dirty, and triggers autoSaveSettings');

            // 5. Regression tests for review findings:
            // 5a. clearSchool removes secondary root indices (School:1) too
            g.settings.selectedRoots['Destruction:0'] = { formId: '0x00012FCD', name: 'Flames', school: 'Destruction', rootIndex: 0, plugin: 'Skyrim.esm', localFormId: '012fcd' };
            g.settings.selectedRoots['Destruction:1'] = { formId: '0x00012FCE', name: 'Frostbite', school: 'Destruction', rootIndex: 1, plugin: 'Skyrim.esm', localFormId: '012fce' };
            SM.clearSchool('Destruction');
            this.check(!g.settings.selectedRoots['Destruction:0'] && !g.settings.selectedRoots['Destruction:1'],
                'clearSchool removes all root indices (including School:1) for that school');

            // 5b. Blacklisted or plugin-disabled starting spell is not counted as active fixed root
            SM.selectSpell('Destruction', sampleSpells[0]); // Flames in Skyrim.esm
            this.check(SM.countFixedRoots(g.settings.selectedRoots, true) === 1,
                'active Flames root counts as 1 fixed before blacklisting');
            g.settings.spellBlacklist.push({
                formId: '0x00012FCD', name: 'Flames', school: 'Destruction',
                plugin: 'Skyrim.esm', localFormId: '012fcd'
            });
            this.check(SM.countFixedRoots(g.settings.selectedRoots, true) === 0,
                'blacklisted starting spell is not counted as an active fixed root');

            // 5c. Case-insensitive localFormId removal in removeFromBlacklist
            g.settings.spellBlacklist.push({
                formId: '0x00012FCE', name: 'Frostbite', school: 'Destruction',
                plugin: 'Skyrim.esm', localFormId: '012FCE'
            });
            var oldLog2 = console.log;
            console.log = function() {};
            try {
                g.removeFromBlacklist('Skyrim.esm', '012fce', '0x00012FCE');
            } finally {
                console.log = oldLog2;
            }
            var stillFrost = g.settings.spellBlacklist.some(function(e) { return e.formId === '0x00012FCE'; });
            this.check(!stillFrost, 'removeFromBlacklist matches localFormId case-insensitively');

            // 5d. Legacy non-ASCII lowered plugin whitelist entry is normalized and re-enabled
            g.settings.pluginWhitelist = [{ plugin: 'заклинания.esp', enabled: false }];
            this.check(BP.isPluginDisabled('Заклинания.esp', g.settings.pluginWhitelist) === true,
                'isPluginDisabled detects legacy non-ASCII lowered whitelist entry');
            g.updateWhitelistEntry('Заклинания.esp', true);
            this.check(BP.isPluginDisabled('Заклинания.esp', g.settings.pluginWhitelist) === false &&
                g.settings.pluginWhitelist.length === 1 &&
                g.settings.pluginWhitelist[0].plugin === 'Заклинания.esp',
                'updateWhitelistEntry normalizes and re-enables legacy non-ASCII lowered entry');
        } finally {
            g.state = oldState;
            g.settings = oldSettings;
            g.autoSaveSettings = oldAutoSave;
            g.updatePrimedCount = oldUpdatePrimed;
            g.document = oldDoc;
            g.TreePreview = oldTreePreview;
        }

        return { passed: this.passed, failed: this.failed };
    }
};

if (typeof window !== 'undefined') window.ScanModalsTest = ScanModalsTest;
if (typeof global !== 'undefined') global.ScanModalsTest = ScanModalsTest;
