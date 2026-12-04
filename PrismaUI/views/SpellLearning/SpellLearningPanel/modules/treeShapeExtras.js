/**
 * TreeShapeExtras - Slice 2 companions for TreeShapePanel:
 *  1) Fixed help bar with plain Low/High explanation and lightweight inline SVG diagrams
 *     (kept strictly separate from any data-i18n text spans so relabeling never wipes SVGs).
 *  2) Live layout/saved-tree metrics summary (crossings, inward, force-placed, placed/target)
 *     and per-school room bars powered by TreeShapeMetrics with generation-based cancellation.
 *  3) Share code panel (copy read-only code + paste via C++ GetClipboard or direct typing).
 *
 * Depends on: treeShapePanel.js, treeShapeMetrics.js, treeShapeShare.js, i18n.js (tOr),
 *   uiHelpers.js (escapeHtml, schoolText), classic/classicSettings.js (optional)
 */

var TreeShapeExtras = {

    _activeHelpKey: 'forwardOnly',
    _metricsGen: 0,
    _lastMetrics: null,
    _stale: false,
    _shareOpen: false,
    _shareStatus: '',
    _shareStatusTone: '',

    _t: function (key, fallback, params) {
        return typeof tOr === 'function' ? tOr(key, params || null, fallback) : fallback;
    },

    _esc: function (str) {
        if (typeof escapeHtml === 'function') return escapeHtml(str);
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },

    _schoolLabel: function (name) {
        if (typeof schoolText === 'function') return schoolText(name);
        return name;
    },

    // =========================================================================
    // HELP BAR + INLINE SVG BEFORE/AFTER DIAGRAMS
    // =========================================================================

    HELP_META: {
        forwardOnly:    { low: 'treeShape.help.forwardOnlyLow',    high: 'treeShape.help.forwardOnlyHigh',    lowFb: 'Off: branches may turn back inward',    highFb: 'On: every branch grows outward' },
        avoidCrossing:  { low: 'treeShape.help.avoidCrossingLow',  high: 'treeShape.help.avoidCrossingHigh',  lowFb: 'Off: fast layout, some crossings',      highFb: 'On: fewer crossings, slower layout' },
        gridReference:  { low: 'treeShape.help.gridReferenceLow',  high: 'treeShape.help.gridReferenceHigh',  lowFb: '400: compact wheel',                    highFb: '700: wide wheel with more reach' },
        tierDensity:    { low: 'treeShape.help.tierDensityLow',    high: 'treeShape.help.tierDensityHigh',    lowFb: 'Left: tighter rings',                   highFb: 'Right: wider space between spells' },
        gridType:       { low: 'treeShape.help.gridTypeLow',       high: 'treeShape.help.gridTypeHigh',       lowFb: 'Rings / Grid: ordered columns',         highFb: 'Spiral: organic spread' },
        rootsPerSchool: { low: 'treeShape.help.rootsLow',          high: 'treeShape.help.rootsHigh',          lowFb: '1: single root per school',             highFb: '2-5: split across starting points' },
        rootClumping:   { low: 'treeShape.help.clumpingLow',       high: 'treeShape.help.clumpingHigh',       lowFb: '0%: starting points spread evenly',     highFb: '100%: starting points pulled close' },
        invertGrowth:   { low: 'treeShape.help.invertLow',         high: 'treeShape.help.invertHigh',         lowFb: 'Outward: center to edge',               highFb: 'Inward: edge to center' },
        treeTypeGrouping:{ low: 'treeShape.help.groupingLow',      high: 'treeShape.help.groupingHigh',       lowFb: '0.0: mixed spell kinds',                highFb: '2.0: strongly grouped by kind' },
        spellMatching:  { low: 'treeShape.help.matchingLow',       high: 'treeShape.help.matchingHigh',       lowFb: 'Simple: fastest, distance only',        highFb: 'Thorough: strongest theme grouping' },
        treeSeed:       { low: 'treeShape.help.seedLow',           high: 'treeShape.help.seedHigh',           lowFb: '0: fresh layout each build',            highFb: 'Number: repeatable layout' },
        spread:         { low: 'treeShape.help.spreadLow',         high: 'treeShape.help.spreadHigh',         lowFb: '0: balanced spacing',                   highFb: '100: tightly packed, more crossings' },
        gridDensity:    { low: 'treeShape.help.spokeLow',          high: 'treeShape.help.spokeHigh',          lowFb: '5: few spots per ring',                 highFb: '40: many spots per ring' }
    },

    /** Lightweight thematic inline SVG showing low vs high effect (two 72x44 mini frames). */
    _svgFor: function (key, side) {
        var isHigh = side === 'high';
        var inner = '';
        if (key === 'forwardOnly') {
            inner = isHigh
                ? '<line x1="12" y1="36" x2="34" y2="24"/><line x1="34" y1="24" x2="58" y2="10"/><line x1="34" y1="24" x2="58" y2="30"/><circle cx="12" cy="36" r="3"/><circle cx="34" cy="24" r="2.5"/><circle cx="58" cy="10" r="2.5"/><circle cx="58" cy="30" r="2.5"/>'
                : '<line x1="12" y1="36" x2="48" y2="22"/><line x1="48" y1="22" x2="26" y2="12" class="ts-svg-warn"/><line x1="48" y1="22" x2="60" y2="32"/><circle cx="12" cy="36" r="3"/><circle cx="48" cy="22" r="2.5"/><circle cx="26" cy="12" r="2.5"/><circle cx="60" cy="32" r="2.5"/>';
        } else if (key === 'avoidCrossing') {
            inner = isHigh
                ? '<line x1="14" y1="14" x2="58" y2="12"/><line x1="14" y1="32" x2="58" y2="34"/><circle cx="14" cy="14" r="2.5"/><circle cx="58" cy="12" r="2.5"/><circle cx="14" cy="32" r="2.5"/><circle cx="58" cy="34" r="2.5"/>'
                : '<line x1="14" y1="12" x2="58" y2="34" class="ts-svg-warn"/><line x1="14" y1="34" x2="58" y2="12" class="ts-svg-warn"/><circle cx="14" cy="12" r="2.5"/><circle cx="58" cy="34" r="2.5"/><circle cx="14" cy="34" r="2.5"/><circle cx="58" cy="12" r="2.5"/>';
        } else if (key === 'gridReference' || key === 'tierDensity') {
            inner = isHigh
                ? '<circle cx="36" cy="22" r="4"/><circle cx="12" cy="10" r="2.5"/><circle cx="60" cy="10" r="2.5"/><circle cx="12" cy="34" r="2.5"/><circle cx="60" cy="34" r="2.5"/><line x1="36" y1="22" x2="12" y2="10"/><line x1="36" y1="22" x2="60" y2="10"/><line x1="36" y1="22" x2="12" y2="34"/><line x1="36" y1="22" x2="60" y2="34"/>'
                : '<circle cx="36" cy="22" r="3.5"/><circle cx="24" cy="15" r="2.3"/><circle cx="48" cy="15" r="2.3"/><circle cx="24" cy="29" r="2.3"/><circle cx="48" cy="29" r="2.3"/><line x1="36" y1="22" x2="24" y2="15"/><line x1="36" y1="22" x2="48" y2="15"/><line x1="36" y1="22" x2="24" y2="29"/><line x1="36" y1="22" x2="48" y2="29"/>';
        } else if (key === 'rootsPerSchool') {
            inner = isHigh
                ? '<circle cx="18" cy="34" r="3"/><circle cx="36" cy="34" r="3"/><circle cx="54" cy="34" r="3"/><line x1="18" y1="34" x2="16" y2="12"/><line x1="36" y1="34" x2="36" y2="12"/><line x1="54" y1="34" x2="56" y2="12"/><circle cx="16" cy="12" r="2.2"/><circle cx="36" cy="12" r="2.2"/><circle cx="56" cy="12" r="2.2"/>'
                : '<circle cx="36" cy="34" r="3.2"/><line x1="36" y1="34" x2="18" y2="14"/><line x1="36" y1="34" x2="36" y2="12"/><line x1="36" y1="34" x2="54" y2="14"/><circle cx="18" cy="14" r="2.2"/><circle cx="36" cy="12" r="2.2"/><circle cx="54" cy="14" r="2.2"/>';
        } else if (key === 'rootClumping') {
            inner = isHigh
                ? '<circle cx="29" cy="34" r="2.8"/><circle cx="36" cy="34" r="2.8"/><circle cx="43" cy="34" r="2.8"/><line x1="29" y1="34" x2="25" y2="12"/><line x1="36" y1="34" x2="36" y2="12"/><line x1="43" y1="34" x2="47" y2="12"/>'
                : '<circle cx="12" cy="34" r="2.8"/><circle cx="36" cy="34" r="2.8"/><circle cx="60" cy="34" r="2.8"/><line x1="12" y1="34" x2="12" y2="12"/><line x1="36" y1="34" x2="36" y2="12"/><line x1="60" y1="34" x2="60" y2="12"/>';
        } else if (key === 'invertGrowth') {
            inner = isHigh
                ? '<circle cx="36" cy="22" r="2.2"/><circle cx="12" cy="10" r="3"/><circle cx="60" cy="10" r="3"/><line x1="12" y1="10" x2="36" y2="22"/><line x1="60" y1="10" x2="36" y2="22"/>'
                : '<circle cx="36" cy="22" r="3.2"/><circle cx="12" cy="10" r="2.2"/><circle cx="60" cy="10" r="2.2"/><line x1="36" y1="22" x2="12" y2="10"/><line x1="36" y1="22" x2="60" y2="10"/>';
        } else {
            inner = isHigh
                ? '<circle cx="18" cy="14" r="2.5"/><circle cx="28" cy="14" r="2.5"/><circle cx="23" cy="24" r="2.5"/><circle cx="48" cy="22" r="2.5"/><circle cx="58" cy="22" r="2.5"/><circle cx="53" cy="32" r="2.5"/><line x1="18" y1="14" x2="28" y2="14"/><line x1="23" y1="24" x2="28" y2="14"/><line x1="48" y1="22" x2="58" y2="22"/><line x1="53" y1="32" x2="58" y2="22"/>'
                : '<circle cx="16" cy="14" r="2.5"/><circle cx="36" cy="12" r="2.5"/><circle cx="56" cy="16" r="2.5"/><circle cx="24" cy="32" r="2.5"/><circle cx="48" cy="32" r="2.5"/><line x1="16" y1="14" x2="36" y2="12"/><line x1="36" y1="12" x2="56" y2="16"/><line x1="36" y1="12" x2="24" y2="32"/><line x1="36" y1="12" x2="48" y2="32"/>';
        }
        return '<svg class="ts-help-svg" viewBox="0 0 72 44" width="72" height="44" aria-hidden="true">' + inner + '</svg>';
    },

    showHelp: function (rowKey) {
        if (!rowKey || !this.HELP_META[rowKey]) return;
        var box = typeof document !== 'undefined' ? document.getElementById('ts_helpBox') : null;
        if (this._activeHelpKey === rowKey && box && box.childNodes && box.childNodes.length > 0) return;
        this._activeHelpKey = rowKey;
        this.renderHelp();
    },

    renderHelp: function () {
        var box = typeof document !== 'undefined' ? document.getElementById('ts_helpBox') : null;
        if (!box || typeof TreeShapePanel === 'undefined') return;
        var key = this._activeHelpKey || 'forwardOnly';
        var row = TreeShapePanel._rowByKey(key);
        var meta = this.HELP_META[key];
        if (!row || !meta) return;

        var lowText = this._t(meta.low, meta.lowFb);
        var highText = this._t(meta.high, meta.highFb);
        box.innerHTML =
            '<div class="ts-help-head">' +
                '<span class="ts-help-title">' + this._esc(row.label) + '</span>' +
                '<span class="ts-help-desc">' + this._esc(row.desc) + '</span>' +
            '</div>' +
            '<div class="ts-help-pair">' +
                '<div class="ts-help-card">' + this._svgFor(key, 'low') + '<span class="ts-help-cap">' + this._esc(lowText) + '</span></div>' +
                '<div class="ts-help-card">' + this._svgFor(key, 'high') + '<span class="ts-help-cap">' + this._esc(highText) + '</span></div>' +
            '</div>';
    },

    // =========================================================================
    // METRICS SUMMARY + PER-SCHOOL ROOM BARS
    // =========================================================================

    markStale: function () {
        this._metricsGen++;
        this._stale = true;
        var box = typeof document !== 'undefined' ? document.getElementById('ts_metricsBox') : null;
        if (box && this._lastMetrics && box.childNodes && box.childNodes.length > 0) {
            box.classList.add('is-stale');
            return;
        }
        this.renderMetrics();
    },

    clearMetrics: function () {
        this._metricsGen++;
        this._lastMetrics = null;
        this._stale = false;
        this.renderMetrics();
    },

    scheduleMetrics: function (input, opts) {
        if (typeof TreeShapeMetrics === 'undefined' || !input) return;
        var gen = ++this._metricsGen;
        this._stale = true;
        var box = typeof document !== 'undefined' ? document.getElementById('ts_metricsBox') : null;
        if (box && this._lastMetrics && box.childNodes && box.childNodes.length > 0) {
            box.classList.add('is-stale');
        } else {
            this.renderMetrics();
        }
        var self = this;
        TreeShapeMetrics.measureAsync(
            input,
            opts,
            function () { return self._metricsGen === gen; },
            function (result) {
                if (self._metricsGen !== gen) return;
                self._lastMetrics = result;
                self._stale = false;
                self.renderMetrics();
            }
        );
    },

    renderMetrics: function () {
        var box = typeof document !== 'undefined' ? document.getElementById('ts_metricsBox') : null;
        if (!box) return;
        var m = this._lastMetrics;
        if (!m) {
            box.classList.add('hidden');
            box.innerHTML = '';
            return;
        }
        box.classList.remove('hidden');
        box.classList.toggle('is-stale', !!this._stale);

        var sourceLabel = m.source === 'saved'
            ? this._t('treeShape.metricsSaved', 'Saved tree')
            : this._t('treeShape.metricsPreview', 'Preview');
        var inwardStr = m.inward === null
            ? this._t('treeShape.metricsNa', 'n/a')
            : String(m.inward);
        var crossClass = m.crossings > 0 ? 'ts-metric-warn' : 'ts-metric-ok';
        var inwardClass = (typeof m.inward === 'number' && m.inward > 0) ? 'ts-metric-warn' : 'ts-metric-ok';
        var forceClass = m.forcePlaced > 0 ? 'ts-metric-warn' : 'ts-metric-ok';

        var summaryHTML =
            '<div class="ts-metrics-head">' +
                '<span class="ts-metrics-badge">' + this._esc(sourceLabel) + '</span>' +
                '<span class="ts-metrics-note">' + this._esc(this._t('treeShape.metricsStraightNote', 'Straight-line count (curved edges may differ slightly)')) + '</span>' +
            '</div>' +
            '<div class="ts-metrics-row">' +
                '<span class="ts-metric-item">' + this._esc(this._t('treeShape.metricsPlaced', 'Placed')) + ': <strong>' + m.placed + '/' + m.target + '</strong></span>' +
                '<span class="ts-metric-item ' + crossClass + '">' + this._esc(this._t('treeShape.metricsCrossings', 'Crossings')) + ': <strong>' + m.crossings + '</strong></span>' +
                '<span class="ts-metric-item ' + inwardClass + '">' + this._esc(this._t('treeShape.metricsInward', 'Inward')) + ': <strong>' + this._esc(inwardStr) + '</strong></span>' +
                '<span class="ts-metric-item ' + forceClass + '">' + this._esc(this._t('treeShape.metricsForced', 'Force-placed')) + ': <strong>' + m.forcePlaced + '</strong></span>' +
            '</div>';

        var roomHTML = '';
        if (!m.flat && m.schools && m.schools.length > 0) {
            var hasRoomData = m.schools.some(function (s) { return s.available > 0; });
            if (hasRoomData) {
                var bars = [];
                for (var i = 0; i < m.schools.length; i++) {
                    var s = m.schools[i];
                    var pct = s.available > 0 ? Math.min(100, Math.round((s.target / s.available) * 100)) : 100;
                    var tone = pct >= 90 ? 'ts-room-danger' : (pct >= 50 ? 'ts-room-warn' : 'ts-room-ok');
                    var extra = s.added > 0 ? (' (+' + s.added + ')') : '';
                    bars.push(
                        '<div class="ts-room-item">' +
                            '<span class="ts-room-name">' + this._esc(this._schoolLabel(s.name)) + '</span>' +
                            '<div class="ts-room-track"><div class="ts-room-fill ' + tone + '" style="width:' + pct + '%"></div></div>' +
                            '<span class="ts-room-val">' + s.target + '/' + s.available + this._esc(extra) + '</span>' +
                        '</div>'
                    );
                }
                roomHTML =
                    '<div class="ts-room-title">' + this._esc(this._t('treeShape.roomTitle', 'Grid room per school')) + '</div>' +
                    '<div class="ts-room-grid">' + bars.join('') + '</div>';
            }
        }

        box.innerHTML = summaryHTML + roomHTML;
    },

    // =========================================================================
    // SHARE CODE BAR
    // =========================================================================

    toggleShareBar: function () {
        this._shareOpen = !this._shareOpen;
        this._shareStatus = '';
        this._shareStatusTone = '';
        this.syncShareBar();
    },

    syncShareBar: function () {
        var bar = typeof document !== 'undefined' ? document.getElementById('ts_shareBar') : null;
        if (!bar) return;
        bar.classList.toggle('hidden', !this._shareOpen);
        if (!this._shareOpen) return;
        var outInput = document.getElementById('ts_shareOutput');
        if (outInput && typeof TreeShapeShare !== 'undefined') {
            var encoded = TreeShapeShare.encode();
            if (this._lastEncoded && this._lastEncoded !== encoded && this._shareStatusTone === 'ok') {
                this._shareStatus = '';
                this._shareStatusTone = '';
            }
            this._lastEncoded = encoded;
            outInput.value = encoded;
        }
        var statusEl = document.getElementById('ts_shareStatus');
        if (statusEl) {
            statusEl.textContent = this._shareStatus || '';
            statusEl.className = 'ts-share-status' + (this._shareStatusTone ? (' ' + this._shareStatusTone) : '');
        }
    },

    copyShareCode: function () {
        var outInput = typeof document !== 'undefined' ? document.getElementById('ts_shareOutput') : null;
        if (!outInput || typeof TreeShapeShare === 'undefined') return;
        var code = TreeShapeShare.encode();
        outInput.value = code;
        outInput.focus();
        outInput.select();
        var copied = false;
        // In game the plugin's SetClipboard writes it (raw text, UIManager::OnSetClipboard); the
        // view's own copy is still tried, for a browser (the dev harness mocks callCpp)
        if (typeof window !== 'undefined' && typeof window.callCpp === 'function') {
            window.callCpp('SetClipboard', code);
            copied = true;
        }
        try {
            if (typeof document.execCommand === 'function' && document.execCommand('copy')) copied = true;
        } catch (e) { /* no copy command in this view: SetClipboard above, or Ctrl+C */ }
        this._shareStatus = copied
            ? this._t('treeShape.shareCopied', 'Share code copied.')
            : this._t('treeShape.shareSelected', 'Code selected - press Ctrl+C to copy.');
        this._shareStatusTone = 'ok';
        this.syncShareBar();
    },

    pasteFromClipboard: function () {
        if (typeof state !== 'undefined') state.pasteTarget = 'ts_shareInput';
        if (typeof window !== 'undefined' && typeof window.callCpp === 'function') {
            window.callCpp('GetClipboard', '');
        }
    },

    applyShareCode: function () {
        var inp = typeof document !== 'undefined' ? document.getElementById('ts_shareInput') : null;
        if (!inp || typeof TreeShapeShare === 'undefined') return;
        var decoded = TreeShapeShare.decode(inp.value);
        if (!decoded.ok) {
            this._shareStatus = this._t('treeShape.shareInvalid', 'Invalid share code. Paste a code starting with HOM1|');
            this._shareStatusTone = 'err';
            this.syncShareBar();
            return;
        }
        var applied = TreeShapeShare.applyDecoded(decoded);
        if (applied.ok) {
            this._afterBulkApply(applied.needsRebuild);
            this._shareStatus = applied.needsRebuild
                ? this._t('treeShape.shareAppliedRebuild', 'Applied. Click Build again for grouping/seed changes.')
                : this._t('treeShape.shareApplied', 'Tree shape settings applied.');
            this._shareStatusTone = 'ok';
            this.syncShareBar();
        }
    },

    /** Refresh controls, tier chart, preview and config after a goal chip or share code apply. */
    _afterBulkApply: function (needsRebuild) {
        if (typeof ClassicSettings !== 'undefined' && ClassicSettings.refreshTierChart) {
            ClassicSettings.refreshTierChart();
        }
        if (typeof document !== 'undefined' && typeof TreeGrowthClassic !== 'undefined') {
            var cmEl = document.getElementById('tgClassicCenterMask');
            if (cmEl && TreeGrowthClassic.settings.centerMask !== undefined) {
                cmEl.value = String(TreeGrowthClassic.settings.centerMask);
                var cmVal = document.getElementById('tgClassicCenterMaskVal');
                if (cmVal) cmVal.textContent = String(TreeGrowthClassic.settings.centerMask) + ' ' +
                    this._t('preview.classic.tiersUnit', 'tiers');
            }
        }
        if (typeof TreePreview !== 'undefined') TreePreview._markDirty();
        if (typeof TreeGrowthClassic !== 'undefined' && TreeGrowthClassic._relayoutSoon) TreeGrowthClassic._relayoutSoon();
        if (typeof TreeGrowth !== 'undefined') TreeGrowth._markDirty();
        if (needsRebuild && typeof TreeBuilderSetting !== 'undefined' && TreeBuilderSetting._needsRebuild) {
            TreeBuilderSetting._needsRebuild();
        }
        if (typeof autoSaveSettings === 'function') autoSaveSettings();
        if (typeof TreeShapePanel !== 'undefined') TreeShapePanel.sync();
    }
};

if (typeof module !== 'undefined' && module.exports) module.exports = TreeShapeExtras;
