/**
 * TreeShapePanel - the "Tree shape" section at the top of the Scan page's Complex mode (1.11.0)
 *
 * The one place for the settings that decide how the tree is laid out: branch rules, spacing,
 * the Sun grid, grouping and the tree number. Each row writes the existing settings object
 * (TreeGrowthClassic.settings, TreePreviewSun.settings, the global settings), then the preview
 * follows (TreeGrowthClassic live preview) and the config is saved (autoSaveSettings).
 * The old controls for these settings are gone from the Root Base and Classic panels.
 *
 * sync() puts the settings on the controls; scannerPresets.js (applyScannerSettings) and
 * TreeBuilderSetting.syncControls call it after a preset, the startup restore or the config.
 *
 * Ranges come from offline measurements (lab/tree-settings-survey-2026-11-23.md): point spacing
 * 400-700 (750 gives twice the crossings); ring spacing kept to 5-8 (10 and up give ~11000
 * crossings); the crowding limit sits under "More" (0-30 change nothing, 60+ only add crossings).
 *
 * Depends on: treePreviewSun.js, classic/classicMain.js, classic/treeBuilderSetting.js,
 *   scannerPresets.js (scannerPresets, _activeScannerPreset), i18n.js (tOr), settingsPanel.js
 *   (autoSaveSettings) - all looked up when used
 */

var TreeShapePanel = {

    SECTION_ID: 'treeShapeSection',
    WORKSPACE_ID: 'treeShapeWorkspace',
    WIDE_MIN_PX: 880,
    SHORT_MAX_PX: 520,
    RING_MIN: 5,          // tierDensity: rings 40 apart (min(40, 250 / v)); smaller values give the same grid
    RING_MAX: 8,          // 31 apart; 10 and up tangle the tree (measured)
    SPACING_MIN: 400,
    SPACING_MAX: 700,

    GRID_TYPES: ['naive', 'linear', 'equalArea', 'fibonacci', 'square'],
    GRID_LABEL_KEYS: { naive: 'treeShape.gridNaive', linear: 'treeShape.gridLinear', equalArea: 'treeShape.gridEqualArea',
        fibonacci: 'treeShape.gridFibonacci', square: 'treeShape.gridSquare' },

    GRID_FALLBACK: { naive: 'Rings', linear: 'Even rings', equalArea: 'Even spacing', fibonacci: 'Spiral', square: 'Grid' },

    _bound: false,
    _layoutWatched: false,
    _ro: null,
    _lastWide: null,
    _lastShort: null,
    _resizeRaf: null,
    _rowsCache: null,
    _rowMapCache: null,
    _rowsCacheLocale: null,
    _saveTimer: null,

    _t: function (key, fallback, params) {
        return typeof tOr === 'function' ? tOr(key, params || null, fallback) : fallback;
    },

    _sun: function () { return typeof TreePreviewSun !== 'undefined' ? TreePreviewSun.settings : {}; },
    _classic: function () { return typeof TreeGrowthClassic !== 'undefined' ? TreeGrowthClassic.settings : {}; },
    _flat: function () { return typeof TreePreview !== 'undefined' && TreePreview.activeMode === 'flat'; },

    _invalidateRowsCache: function () {
        this._rowsCache = null;
        this._rowMapCache = null;
        this._rowsCacheLocale = null;
    },

    /**
     * Rows: key, group, the settings object it lives in (scope), its control and how it reads.
     * Cached per locale so slider drags do not rebuild row arrays and re-lookup 200+ i18n keys.
     */
    _rows: function () {
        var curLoc = (typeof getLocale === 'function') ? getLocale() : '';
        if (this._rowsCache && this._rowsCacheLocale === curLoc) {
            return this._rowsCache;
        }
        var self = this;
        var list = [
            { key: 'forwardOnly', scope: 'classic', group: 'rules', type: 'pair',
              label: this._t('treeShape.forwardOnly', 'Grow outward only'),
              desc: this._t('treeShape.forwardOnlyDesc', 'Branches never run back toward the centre.'),
              options: [[true, this._t('treeShape.on', 'On')], [false, this._t('treeShape.off', 'Off')]] },
            { key: 'avoidCrossing', scope: 'classic', group: 'rules', type: 'pair',
              label: this._t('treeShape.avoidCrossing', 'Avoid crossing branches'),
              desc: this._t('treeShape.avoidCrossingDesc', 'Fewer branches cross, but every layout takes several times longer.'),
              options: [[true, this._t('treeShape.on', 'On')], [false, this._t('treeShape.off', 'Off')]] },

            { key: 'gridReference', scope: 'sun', group: 'spacing', type: 'slider', sunOnly: true,
              min: this.SPACING_MIN, max: this.SPACING_MAX, step: 25,
              label: this._t('treeShape.pointSpacing', 'Tree size'),
              desc: this._t('treeShape.pointSpacingDesc', 'Higher makes the whole tree larger.'),
              text: function (v) { return String(v); } },
            { key: 'tierDensity', scope: 'sun', group: 'spacing', type: 'slider', sunOnly: true,
              min: 0, max: this.RING_MAX - this.RING_MIN, step: 1,
              toSlider: function (v) { return self.RING_MAX - Math.max(self.RING_MIN, Math.min(self.RING_MAX, v)); },
              fromSlider: function (s) { return self.RING_MAX - s; },
              label: this._t('treeShape.ringSpacing', 'Spell spacing'),
              desc: this._t('treeShape.ringSpacingDesc', 'The distance between neighbouring spells. Right is wider.'),
              text: function (v) { return self._t('treeShape.apart', '{{n}}', { n: Math.round(Math.min(40, 250 / v)) }); } },

            { key: 'gridType', scope: 'sun', group: 'layout', type: 'choice', sunOnly: true,
              label: this._t('treeShape.gridType', 'Layout pattern'),
              desc: this._t('treeShape.gridTypeDesc', 'The pattern of spots that spells are placed on.'),
              options: this.GRID_TYPES.map(function (g) { return [g, self._t(self.GRID_LABEL_KEYS[g], self.GRID_FALLBACK[g])]; }) },
            { key: 'rootsPerSchool', scope: 'sun', group: 'layout', type: 'slider', sunOnly: true, min: 1, max: 5, step: 1,
              label: this._t('treeShape.startingPoints', 'Starting points per school'),
              desc: this._t('treeShape.startingPointsDesc', 'How many points each school starts growing from.'),
              text: function (v) { return String(v); } },
            { key: 'rootClumping', scope: 'sun', group: 'layout', type: 'slider', sunOnly: true, min: 0, max: 100, step: 5,
              label: this._t('treeShape.pullTogether', 'Pull starting points together'),
              desc: this._t('treeShape.pullTogetherDesc', 'Only applies with 2 or more starting points.'),
              text: function (v) { return v + '%'; } },
            { key: 'invertGrowth', scope: 'sun', group: 'layout', type: 'pair', sunOnly: true,
              label: this._t('treeShape.growDirection', 'Growth direction'),
              desc: this._t('treeShape.growthDirectionDesc', 'Inward starts at the edge and grows toward the centre.'),
              options: [[false, this._t('preview.sun.outward', 'Outward')], [true, this._t('preview.sun.inward', 'Inward')]] },

            { key: 'treeTypeGrouping', scope: 'global', group: 'grouping', type: 'slider', min: 0, max: 2, step: 0.1, rebuild: true,
              label: this._t('treeShape.typeGrouping', 'Group similar spells'),
              desc: this._t('treeShape.typeGroupingDesc', 'Higher puts similar spells on the same branch. Takes effect when the tree is built again.'),
              text: function (v) { return Number(v).toFixed(1); } },
            { key: 'spellMatching', scope: 'classic', group: 'grouping', type: 'choice',
              label: this._t('treeShape.spellMatching', 'Placement method'),
              desc: this._t('treeShape.spellMatchingDesc', 'How a spell chooses its spot.'),
              options: [['simple', this._t('treeShape.matchSimple', 'Simple')], ['layered', this._t('treeShape.matchLayered', 'By theme')],
                        ['smart', this._t('treeShape.matchSmart', 'Thorough')]] },

            { key: 'treeSeed', scope: 'global', group: 'seed', type: 'number', rebuild: true,
              label: this._t('treeShape.treeNumber', 'Tree number'),
              desc: this._t('treeShape.treeNumberDesc', 'The same number builds the same tree again. 0 builds a new tree each time.') },

            { key: 'spread', scope: 'classic', group: 'more', type: 'slider', min: 0, max: 100, step: 5,
              label: this._t('treeShape.crowding', 'Density'),
              desc: this._t('treeShape.crowdingDesc', 'Up to 30 the result is the same. Higher packs spells closer and adds crossing branches.'),
              text: function (v) { return String(v); } },
            { key: 'gridDensity', scope: 'sun', group: 'more', type: 'slider', sunOnly: true, min: 5, max: 40, step: 5,
              label: this._t('treeShape.spokeDensity', 'Spots per ring'),
              desc: this._t('treeShape.spokeDensityDesc', 'How many spots one ring holds. Not used by the Grid pattern.'),
              text: function (v) { return String(v); } }
        ];
        var map = {};
        for (var i = 0; i < list.length; i++) map[list[i].key] = list[i];
        this._rowsCache = list;
        this._rowMapCache = map;
        this._rowsCacheLocale = curLoc;
        return list;
    },

    /** Columns of groups: the short groups share a column so no column is left mostly empty; one column
     *  on a narrow panel reads them in this order. */
    COLUMNS: [
        [['rules', 'treeShape.groupRules', 'Branch rules'], ['spacing', 'treeShape.groupSpacing', 'Size and spacing']],
        [['layout', 'treeShape.groupLayout', 'Layout and starting points']],
        [['grouping', 'treeShape.groupGrouping', 'Grouping'], ['seed', 'treeShape.groupSeed', 'Same tree again']]
    ],

    // ---- Values ----------------------------------------------------------------

    _get: function (row) {
        if (row.key === 'treeTypeGrouping') return typeof TreeBuilderSetting !== 'undefined' ? TreeBuilderSetting.typeGrouping() : 1;
        if (row.key === 'treeSeed') return typeof TreeBuilderSetting !== 'undefined' ? TreeBuilderSetting.seed() : 0;
        return row.scope === 'sun' ? this._sun()[row.key] : this._classic()[row.key];
    },

    /** The active preset's value for a row, or undefined (no preset, or the preset lacks it). */
    _presetValue: function (row) {
        if (row.key === 'treeSeed') return 0;
        var p = (typeof scannerPresets !== 'undefined' && typeof _activeScannerPreset !== 'undefined')
            ? scannerPresets[_activeScannerPreset] : null;
        var s = p && p.settings;
        if (!s) return undefined;
        if (row.scope === 'global') return s[row.key];
        var block = row.scope === 'sun' ? s.sunSettings : s.classicSettings;
        return block ? block[row.key] : undefined;
    },

    _flushDeferredSave: function () {
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
            if (typeof autoSaveSettings === 'function') autoSaveSettings();
        }
    },

    _set: function (row, value, deferSave) {
        if (row.key === 'treeTypeGrouping') {
            settings.treeTypeGrouping = Number(Number(value).toFixed(1));
            settings.treeTypeGrouping = TreeBuilderSetting.typeGrouping();
        } else if (row.key === 'treeSeed') {
            settings.treeSeed = value;
            settings.treeSeed = TreeBuilderSetting.seed();
        } else if (row.scope === 'sun') {
            this._sun()[row.key] = value;
        } else {
            this._classic()[row.key] = value;
        }
        if (row.rebuild) {
            if (typeof TreeBuilderSetting !== 'undefined') TreeBuilderSetting._needsRebuild();
        } else {
            if (row.scope === 'sun' && typeof TreePreview !== 'undefined') TreePreview._markDirty();
            if (typeof TreeGrowthClassic !== 'undefined' && TreeGrowthClassic._relayoutSoon) TreeGrowthClassic._relayoutSoon();
            if (typeof TreeGrowth !== 'undefined') TreeGrowth._markDirty();
        }
        if (deferSave) {
            var self = this;
            if (this._saveTimer) clearTimeout(this._saveTimer);
            this._saveTimer = setTimeout(function () {
                self._saveTimer = null;
                if (typeof autoSaveSettings === 'function') autoSaveSettings();
            }, 250);
        } else {
            if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
            if (typeof autoSaveSettings === 'function') autoSaveSettings();
        }
        this.sync(true);
    },

    // ---- HTML ------------------------------------------------------------------

    _rowHTML: function (row) {
        var id = 'ts_' + row.key, ctl = '';
        if (row.type === 'slider') {
            ctl = '<div class="slider-container">' +
                '<input type="range" class="setting-slider" id="' + id + '" data-row="' + row.key + '" min="' + row.min +
                '" max="' + row.max + '" step="' + row.step + '">' +
                '<span class="slider-value" id="' + id + '_value"></span></div>';
        } else if (row.type === 'number') {
            ctl = '<div class="tree-shape-number"><input type="number" class="tree-shape-seed" id="' + id + '" data-row="' + row.key +
                '" min="0" max="2147483647" step="1"></div>';
        } else {
            ctl = '<div class="tree-preview-toggle-row">' + row.options.map(function (o, i) {
                return '<button type="button" class="tree-preview-toggle-btn" data-row="' + row.key + '" data-index="' + i + '">' +
                    o[1] + '</button>';
            }).join('') + '</div>';
        }
        var rebuild = row.rebuild ? '<button type="button" class="tree-shape-rebuild" data-rebuild="1">' +
            this._t('treeShape.buildAgain', 'Build again') + '</button>' : '';
        return '<div class="tree-shape-row" id="' + id + '_row" data-key="' + row.key + '" data-type="' + row.type + '">' +
            '<div class="setting-info"><span class="setting-label">' + row.label +
                '<span class="tree-shape-changed" id="' + id + '_changed">' + this._t('treeShape.changed', 'changed') + '</span></span>' +
                '<span class="setting-desc" id="' + id + '_desc">' + row.desc + '</span></div>' +
            '<div class="tree-shape-control">' + ctl + rebuild +
                '<button type="button" class="tree-shape-reset" data-reset="' + row.key + '" title="' +
                    this._t('treeShape.resetTitle', 'Back to the preset\'s value') + '">&#8634;</button></div>' +
        '</div>';
    },

    GOAL_ITEMS: [
        ['standard',  'treeShape.goalStandard',  'Standard',  false],
        ['compact',   'treeShape.goalCompact',   'Compact',   true],
        ['spreadOut', 'treeShape.goalSpreadOut', 'Spread out', true],
        ['like110',   'treeShape.goalLike110',   'Like 1.10', true]
    ],

    _html: function () {
        var rows = this._rows(), self = this;
        var groupHTML = function (g) {
            var inGroup = rows.filter(function (r) { return r.group === g[0]; });
            return '<div class="tree-shape-group" data-group="' + g[0] + '">' +
                '<div class="tree-preview-settings-title">' + self._t(g[1], g[2]) + '</div>' +
                inGroup.map(function (r) { return self._rowHTML(r); }).join('') + '</div>';
        };
        var goalsHTML = this.GOAL_ITEMS.map(function (g) {
            return '<button type="button" class="tree-preview-toggle-btn tree-shape-goal-btn" data-goal="' + g[0] + '"' +
                (g[3] ? ' data-sun-only="1"' : '') + '>' + self._t(g[1], g[2]) + '</button>';
        }).join('');
        var shareBarHTML =
            '<div class="tree-shape-share-bar hidden" id="ts_shareBar">' +
                '<div class="ts-share-note">' + this._t('treeShape.shareNote', 'Shares Tree shape settings (layout, grouping, seed).') + '</div>' +
                '<div class="ts-share-row">' +
                    '<input type="text" id="ts_shareOutput" class="tree-shape-share-input" readonly>' +
                    '<button type="button" class="tree-shape-rebuild" data-share-action="copy">' + this._t('treeShape.shareCopy', 'Copy code') + '</button>' +
                '</div>' +
                '<div class="ts-share-row">' +
                    '<input type="text" id="ts_shareInput" class="tree-shape-share-input" placeholder="' + this._t('treeShape.sharePlaceholder', 'Paste HOM1|... code here') + '">' +
                    '<button type="button" class="tree-shape-rebuild" data-share-action="paste">' + this._t('treeShape.sharePaste', 'Paste') + '</button>' +
                    '<button type="button" class="tree-shape-rebuild" data-share-action="apply">' + this._t('treeShape.shareApply', 'Apply') + '</button>' +
                '</div>' +
                '<div class="ts-share-status" id="ts_shareStatus"></div>' +
            '</div>';
        return '<div class="tree-preview-header tree-shape-header">' +
                '<div class="tree-preview-title">' + this._t('treeShape.title', 'Tree shape') + '</div>' +
                '<button type="button" class="tree-shape-rebuild" id="ts_shareToggle" data-share-action="toggle">' +
                    this._t('treeShape.shareBtn', 'Share code') + '</button>' +
            '</div>' +
            '<div class="tree-shape-intro">' + this._t('treeShape.intro', 'These settings decide how the tree is laid out. The preview below follows every change.') + '</div>' +
            '<div class="tree-shape-goals-row" id="ts_goalsRow">' +
                '<span class="tree-shape-goals-label">' + this._t('treeShape.goalsLabel', 'Quick presets') + '</span>' +
                '<div class="tree-preview-toggle-row">' + goalsHTML + '</div>' +
            '</div>' +
            shareBarHTML +
            '<div class="tree-shape-flat-note" id="ts_flatNote">' + this._t('treeShape.flatNote', 'Flat mode: the size, pattern and starting point rows apply to Sun mode only. Flat has its own settings in the Root Base section below.') + '</div>' +
            '<div class="tree-shape-help" id="ts_helpBox"></div>' +
            '<div class="tree-shape-metrics hidden" id="ts_metricsBox"></div>' +
            '<div class="tree-shape-groups">' + this.COLUMNS.map(function (col) {
                return '<div class="tree-shape-column">' + col.map(groupHTML).join('') + '</div>';
            }).join('') + '</div>' +
            '<details class="tree-shape-more"><summary>' + this._t('treeShape.more', 'More settings') + '</summary>' +
                '<div class="tree-shape-groups"><div class="tree-shape-column">' +
                    groupHTML(['more', 'treeShape.groupMore', 'Rarely needed']) + '</div></div></details>';
    },

    /** Build the section (again: a language switch) and show the current settings. */
    render: function () {
        this._invalidateRowsCache();
        var el = typeof document !== 'undefined' ? document.getElementById(this.SECTION_ID) : null;
        if (!el) return;
        var open = el.querySelector('details.tree-shape-more');
        var wasOpen = !!(open && open.open);
        var prevShareInput = document.getElementById('ts_shareInput');
        var savedInputVal = prevShareInput ? prevShareInput.value : '';
        el.innerHTML = this._html();
        if (wasOpen) el.querySelector('details.tree-shape-more').open = true;
        var newShareInput = document.getElementById('ts_shareInput');
        if (newShareInput && savedInputVal) newShareInput.value = savedInputVal;
        if (!this._bound) this._bind(el);
        this._watchLayout();
        this.sync();
        if (typeof TreeShapeExtras !== 'undefined') {
            TreeShapeExtras.renderHelp();
            TreeShapeExtras.renderMetrics();
            TreeShapeExtras.syncShareBar();
        }
    },

    /** Observe #treeShapeWorkspace width (ResizeObserver + window fallback) for the 880px split. */
    _watchLayout: function () {
        if (this._layoutWatched || typeof document === 'undefined') return;
        var ws = document.getElementById(this.WORKSPACE_ID);
        if (!ws) return;
        this._layoutWatched = true;
        var self = this;
        var scan = document.getElementById('contentSpellScan');
        if (typeof ResizeObserver !== 'undefined') {
            this._ro = new ResizeObserver(function (entries) {
                var w = 0;
                for (var i = 0; i < entries.length; i++) {
                    if (entries[i].target === ws && entries[i].contentRect) w = entries[i].contentRect.width;
                }
                self.layout(false, w > 0 ? w : undefined);
            });
            this._ro.observe(ws);
            if (scan) this._ro.observe(scan);
        }
        if (typeof window !== 'undefined' && window.addEventListener) {
            window.addEventListener('resize', function () { self.layout(true); });
        }
    },

    /** Apply wide (>=880 css px side-by-side) and short-height (disable sticky) classes. */
    layout: function (forceCanvasResize, measuredWidth) {
        if (typeof document === 'undefined') return;
        var ws = document.getElementById(this.WORKSPACE_ID);
        if (!ws) return;
        var w = (typeof measuredWidth === 'number' && measuredWidth > 0) ? measuredWidth : ws.clientWidth;
        if (!(w > 0)) return; // hidden tab or collapsed container: keep previous layout
        var scan = document.getElementById('contentSpellScan');
        var scanH = scan ? scan.clientHeight : 0;
        var wide = w >= this.WIDE_MIN_PX;
        var isShort = scanH > 0 && scanH < this.SHORT_MAX_PX;
        var changed = (wide !== this._lastWide) || (isShort !== this._lastShort);
        if (changed) {
            this._lastWide = wide;
            this._lastShort = isShort;
            ws.classList.toggle('is-wide', wide);
            ws.classList.toggle('is-short', isShort);
        }
        if ((changed || forceCanvasResize) && typeof TreeGrowth !== 'undefined' && typeof TreeGrowth._updateCanvasSize === 'function') {
            var self = this;
            if (this._resizeRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._resizeRaf);
            var doResize = function () {
                self._resizeRaf = null;
                if (typeof TreeGrowth !== 'undefined' && TreeGrowth._visible) TreeGrowth._updateCanvasSize();
            };
            if (typeof requestAnimationFrame === 'function') this._resizeRaf = requestAnimationFrame(doResize);
            else doResize();
        }
    },

    // ---- Events ----------------------------------------------------------------

    _rowByKey: function (key) {
        this._rows();
        return (this._rowMapCache && this._rowMapCache[key]) ? this._rowMapCache[key] : null;
    },

    _bind: function (el) {
        var self = this;
        this._bound = true;
        el.addEventListener('input', function (e) {
            var t = e.target;
            if (!t || !t.getAttribute || t.type !== 'range') return;
            var row = self._rowByKey(t.getAttribute('data-row'));
            if (!row) return;
            var s = Number(t.value);
            self._set(row, row.fromSlider ? row.fromSlider(s) : s, true);
        });
        el.addEventListener('change', function (e) {
            var t = e.target;
            if (!t) return;
            if (t.type === 'range') {
                self._flushDeferredSave();
                return;
            }
            if (t.type !== 'number') return;
            var row = self._rowByKey(t.getAttribute('data-row'));
            if (row) self._set(row, t.value, false);
        });
        el.addEventListener('click', function (e) {
            var t = e.target;
            if (!t || !t.getAttribute) return;
            var shareAction = t.getAttribute('data-share-action');
            if (shareAction && typeof TreeShapeExtras !== 'undefined') {
                if (shareAction === 'toggle') TreeShapeExtras.toggleShareBar();
                else if (shareAction === 'copy') TreeShapeExtras.copyShareCode();
                else if (shareAction === 'paste') TreeShapeExtras.pasteFromClipboard();
                else if (shareAction === 'apply') TreeShapeExtras.applyShareCode();
                return;
            }
            var goal = t.getAttribute('data-goal');
            if (goal && !t.disabled && typeof TreeShapeShare !== 'undefined') {
                if (TreeShapeShare.applyGoal(goal, null, null, { flat: self._flat() }) && typeof TreeShapeExtras !== 'undefined') {
                    TreeShapeExtras._afterBulkApply(false);
                } else {
                    self.sync();
                }
                return;
            }
            var resetKey = t.getAttribute('data-reset');
            if (resetKey && t.disabled) return;
            if (resetKey) {
                var rrow = self._rowByKey(resetKey), pv = rrow ? self._presetValue(rrow) : undefined;
                if (rrow && pv !== undefined) self._set(rrow, JSON.parse(JSON.stringify(pv)));
                return;
            }
            if (t.getAttribute('data-rebuild')) {
                if (typeof TreeGrowthClassic !== 'undefined') TreeGrowthClassic.buildTree();
                return;
            }
            var key = t.getAttribute('data-row'), idx = t.getAttribute('data-index');
            if (key === null || idx === null || t.disabled) return;
            var row = self._rowByKey(key);
            if (row && row.options && row.options[Number(idx)]) self._set(row, row.options[Number(idx)][0]);
        });
        // Enter in the share code field applies the pasted code, as its Apply button does
        el.addEventListener('keydown', function (e) {
            var t = e.target;
            if (!t || t.id !== 'ts_shareInput' || e.key !== 'Enter') return;
            e.preventDefault();
            if (typeof TreeShapeExtras !== 'undefined') TreeShapeExtras.applyShareCode();
        });
        var pickHelp = function (e) {
            var t = e.target;
            if (!t || typeof t.closest !== 'function') return;
            var rowEl = t.closest('.tree-shape-row');
            if (rowEl && typeof TreeShapeExtras !== 'undefined') {
                TreeShapeExtras.showHelp(rowEl.getAttribute('data-key'));
            }
        };
        el.addEventListener('mouseover', pickHelp);
        el.addEventListener('focusin', pickHelp);
    },

    // ---- Showing the settings ----------------------------------------------------

    _sameValue: function (a, b) { return JSON.stringify(a) === JSON.stringify(b); },

    /** Put every setting on its control; grey out what has no effect now, and say why. */
    sync: function (skipLayout) {
        var el = typeof document !== 'undefined' ? document.getElementById(this.SECTION_ID) : null;
        if (!el || !el.querySelector('.tree-shape-groups')) return;
        var rows = this._rows(), flat = this._flat(), self = this;
        var built = typeof TreeGrowthClassic !== 'undefined' && !!TreeGrowthClassic._treeData;
        rows.forEach(function (row) {
            var id = 'ts_' + row.key, v = self._get(row);
            var rowEl = document.getElementById(id + '_row');
            if (!rowEl) return;
            rowEl.style.display = (row.sunOnly && flat) ? 'none' : '';
            if (row.type === 'slider') {
                var input = document.getElementById(id), out = document.getElementById(id + '_value');
                if (input) {
                    input.value = row.toSlider ? row.toSlider(v) : v;
                    // The gold part of the track (styles-skyrim.css .setting-slider)
                    var pct = (Number(input.value) - row.min) / (row.max - row.min) * 100;
                    input.style.setProperty('--slider-fill', Math.max(0, Math.min(100, pct)) + '%');
                }
                if (out) out.textContent = row.text ? row.text(v) : String(v);
            } else if (row.type === 'number') {
                var num = document.getElementById(id);
                if (num && document.activeElement !== num) num.value = String(v);
            } else {
                var btns = rowEl.querySelectorAll('button[data-row]');
                for (var i = 0; i < btns.length; i++) {
                    var opt = row.options[Number(btns[i].getAttribute('data-index'))];
                    btns[i].classList.toggle('active', !!opt && self._sameValue(opt[0], v));
                }
            }
            var pv = self._presetValue(row);
            var diverged = pv !== undefined && !self._sameValue(pv, v);
            var changed = document.getElementById(id + '_changed');
            if (changed) changed.style.display = diverged ? '' : 'none';
            // Its reset only does something while the value differs from the preset's
            var resetBtn = rowEl.querySelector('button[data-reset]');
            if (resetBtn) resetBtn.disabled = !diverged;
            var rb = rowEl.querySelector('.tree-shape-rebuild');
            if (rb) rb.style.display = built ? '' : 'none';
        });
        this._syncDependencies(flat);
        this._syncGoals(flat);
        if (typeof TreeShapeExtras !== 'undefined') TreeShapeExtras.syncShareBar();
        var note = document.getElementById('ts_flatNote');
        if (note) note.style.display = flat ? '' : 'none';
        if (!skipLayout) this.layout(false);
    },

    /** Highlight the matching goal chip and hide Sun-only goals in Flat mode. */
    _syncGoals: function (flat) {
        var row = typeof document !== 'undefined' ? document.getElementById('ts_goalsRow') : null;
        if (!row) return;
        var btns = row.querySelectorAll('.tree-shape-goal-btn');
        for (var i = 0; i < btns.length; i++) {
            var b = btns[i];
            var sunOnly = b.getAttribute('data-sun-only') === '1';
            b.style.display = (sunOnly && flat) ? 'none' : '';
            b.disabled = !!(sunOnly && flat);
            var g = b.getAttribute('data-goal');
            var active = !b.disabled && typeof TreeShapeShare !== 'undefined' && TreeShapeShare.matchesGoal(g, null, null, { flat: flat });
            b.classList.toggle('active', !!active);
        }
    },

    /** Rows that do nothing in the current state: greyed with the reason in their description. */
    _syncDependencies: function (flat) {
        var sun = this._sun(), self = this;
        var grey = function (key, off, reason, normal) {
            var rowEl = document.getElementById('ts_' + key + '_row');
            if (!rowEl) return;
            rowEl.classList.toggle('tree-shape-off', !!off);
            var ctls = rowEl.querySelectorAll('input, button[data-row]');
            for (var i = 0; i < ctls.length; i++) ctls[i].disabled = !!off;
            var desc = document.getElementById('ts_' + key + '_desc');
            if (desc) desc.textContent = off ? reason : normal;
        };
        var fwd = this._rowByKey('forwardOnly');
        var fwdOff = flat || !!sun.invertGrowth;
        grey('forwardOnly', fwdOff, flat
            ? this._t('treeShape.forwardOnlyFlat', 'Not used in Flat mode.')
            : this._t('treeShape.forwardOnlyInward', 'Not used while the growth direction is inward.'), fwd.desc);
        var clump = this._rowByKey('rootClumping');
        grey('rootClumping', !(sun.rootsPerSchool >= 2), clump.desc, clump.desc);
        var spokes = this._rowByKey('gridDensity');
        grey('gridDensity', sun.gridType === 'square',
            this._t('treeShape.spokeDensitySquare', 'The Grid pattern does not use this.'), spokes.desc);
        // Spell matching: what the chosen mode does
        var matchDesc = document.getElementById('ts_spellMatching_desc'), mode = this._classic().spellMatching;
        if (matchDesc) matchDesc.textContent = mode === 'simple'
            ? this._t('treeShape.matchSimpleDesc', 'Ignores themes and places by distance and tier only. Fastest.')
            : mode === 'smart'
                ? this._t('treeShape.matchSmartDesc', 'Analyses themes again and groups them more strongly. Slower.')
                : this._t('treeShape.matchLayeredDesc', 'Places spells of the same theme in the same direction. The default.');
        // A ring spacing from before 1.11.0 above the range: kept, with a warning (the slider shows its left end)
        var ring = this._rowByKey('tierDensity'), ringDesc = document.getElementById('ts_tierDensity_desc');
        if (ringDesc) ringDesc.textContent = sun.tierDensity > self.RING_MAX
            ? this._t('treeShape.ringTooTight', 'Your saved value ({{v}}) is too dense, so branches tangle. Move the slider to fix it.', { v: sun.tierDensity })
            : ring.desc;
    }
};

if (typeof module !== 'undefined' && module.exports) module.exports = TreeShapePanel;
