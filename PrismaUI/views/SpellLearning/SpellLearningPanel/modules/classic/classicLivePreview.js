/**
 * ClassicLivePreview - the Tree Growth preview follows a setting as it moves
 *
 * Mixed into TreeGrowthClassic (classicMain.js copies every key at load): the sample
 * layout drawn while a slider moves, the whole layout once it settles, the inputs a
 * layout was made from, and the grid worked out off screen for Build and Apply.
 *
 * Depends on: classicLayout.js (ClassicLayout), treePreview.js, treePreviewHidden.js,
 *   treeGrowth.js (TreeGrowth._markDirty)
 */

var ClassicLivePreview = {
    // ---- Live preview ---------------------------------------------------------
    // While a setting moves, the preview lays out a small sample of the tree (every
    // school's first SAMPLE_PER_SCHOOL spells from its root down: about 100 ms without a
    // JIT for 1427 spells, measured offline), at most once per SAMPLE_MIN_MS while a slider
    // is dragged (the last sample stays on screen meanwhile); LIVE_IDLE_MS after the last
    // change it lays out the whole tree once, as Build and Apply use it. The sample shows
    // the shape, not the final numbers: crowding and room depend on how many spells a school has.
    SAMPLE_PER_SCHOOL: 60,
    SAMPLE_MIN_MS: 180,
    LIVE_IDLE_MS: 450,
    _lastChange: 0,
    _sampleTree: null,
    _sampleLayout: null,
    _sampleStale: false,
    _sampleMadeAt: 0,
    _sampleTimer: null,
    _liveTimer: null,
    _gridSignature: '',

    /** A layout setting changed: drop the whole layout, redo the sample soon and the whole tree when it settles. */
    _relayoutSoon: function () {
        if (!this._treeData) return;
        var self = this;
        this._lastChange = this._now();
        this._layoutData = null;
        this._sampleStale = true;
        if (typeof TreeShapeExtras !== 'undefined' && TreeShapeExtras.markStale) TreeShapeExtras.markStale();
        if (!this._sampleTimer) {
            var wait = Math.max(0, this.SAMPLE_MIN_MS - (this._lastChange - this._sampleMadeAt));
            this._sampleTimer = setTimeout(function () {
                self._sampleTimer = null;
                if (typeof TreeGrowth !== 'undefined') TreeGrowth._markDirty();
            }, wait);
        }
        if (this._liveTimer) clearTimeout(this._liveTimer);
        this._liveTimer = setTimeout(function () {
            self._liveTimer = null;
            self._lastChange = 0;   // settled, whatever the clock says
            if (typeof TreeGrowth !== 'undefined') TreeGrowth._markDirty();
        }, this.LIVE_IDLE_MS + 20);
    },

    /** A clock that never goes back (performance.now when there is one). */
    _now: function () {
        return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    },

    /** Still moving: the last change is younger than LIVE_IDLE_MS. */
    _settling: function () {
        return this._lastChange > 0 && this._now() - this._lastChange < this.LIVE_IDLE_MS;
    },

    /** A new tree or none: nothing of the live preview carries over. */
    _resetLive: function () {
        if (this._liveTimer) clearTimeout(this._liveTimer);
        if (this._sampleTimer) clearTimeout(this._sampleTimer);
        this._liveTimer = null;
        this._sampleTimer = null;
        this._lastChange = 0;
        this._sampleLayout = null;
        this._sampleStale = false;
        this._sampleMadeAt = 0;
        this._sampleTree = null;
    },

    /**
     * Everything the layout reads besides the tree and the Classic settings: the preview
     * mode, its grid settings (Sun and Flat, the dot size aside) and the globe. A layout
     * made from other inputs is stale (_checkGrid, applyTree).
     */
    _layoutInputs: function () {
        var strip = function (o) {
            var c = {};
            for (var k in o) if (o.hasOwnProperty(k) && k !== 'nodeSize') c[k] = o[k];
            return c;
        };
        return JSON.stringify([
            typeof TreePreview !== 'undefined' ? TreePreview.activeMode : '',
            typeof TreePreviewSun !== 'undefined' ? strip(TreePreviewSun.settings) : null,
            typeof TreePreviewFlat !== 'undefined' ? strip(TreePreviewFlat.settings) : null,
            typeof TreeCore !== 'undefined' ? [TreeCore.globeX, TreeCore.globeY, TreeCore.globeRadius] : null
        ]);
    },

    /** The preview's grid worked out now from the current settings (not the last frame's), off screen. */
    _freshBaseData: function () {
        if (typeof TreePreview === 'undefined') return null;
        var mode = TreePreview.modes ? TreePreview.modes[TreePreview.activeMode] : null;
        if (mode && typeof mode.render === 'function' && typeof TreePreviewHidden !== 'undefined') {
            var w = TreePreview._width > 0 ? TreePreview._width : TreePreviewHidden.FALLBACK_SIZE;
            var h = TreePreview._height > 0 ? TreePreview._height : TreePreviewHidden.FALLBACK_SIZE;
            mode.render(TreePreviewHidden.nullContext(), w, h, TreePreview.schoolData || {});
        }
        return TreePreview.getOutput ? TreePreview.getOutput() : null;
    },

    /** Lay the whole tree out on baseData and note what it was made from. */
    _layoutWhole: function (baseData) {
        this._layoutData = ClassicLayout.layoutAllSchools(this._treeData, baseData, this.settings);
        this._layoutInputsUsed = this._layoutInputs();
        this._gridSignature = this._layoutInputsUsed;
        this._lastChange = 0;
        this._sampleLayout = null;
        this._sampleMadeAt = 0;   // the next change draws its sample at once
        if (typeof TreeShapeExtras !== 'undefined' && TreeShapeExtras.scheduleMetrics && this._layoutData) {
            TreeShapeExtras.scheduleMetrics(this._layoutData, { source: 'preview' });
        }
        return this._layoutData;
    },

    /** Every school cut to its first SAMPLE_PER_SCHOOL spells, root first, parents before children (cached per tree). */
    _sample: function () {
        // A fresh copy each time: ClassicLayout edits the tree it is given
        if (this._sampleTree && this._sampleTree.source === this._treeData) return JSON.parse(this._sampleTree.json);
        var data = this._treeData, out = { schools: {} }, limit = this.SAMPLE_PER_SCHOOL;
        for (var key in data) {
            if (data.hasOwnProperty(key) && key !== 'schools') out[key] = data[key];
        }
        for (var name in data.schools) {
            if (!data.schools.hasOwnProperty(name)) continue;
            var school = data.schools[name], nodes = school.nodes || [], byId = {}, i;
            for (i = 0; i < nodes.length; i++) byId[nodes[i].formId] = nodes[i];
            var keep = {}, order = [], queue = [school.root || (nodes[0] && nodes[0].formId)];
            while (queue.length && order.length < limit) {
                var id = queue.shift(), n = byId[id];
                if (!n || keep[id]) continue;
                keep[id] = true;
                order.push(n);
                var kids = n.children || [];
                for (var k = 0; k < kids.length; k++) queue.push(kids[k]);
            }
            var copy = {};
            for (var sk in school) if (school.hasOwnProperty(sk) && sk !== 'nodes') copy[sk] = school[sk];
            copy.nodes = order.map(function (n) {
                var c = {};
                for (var nk in n) if (n.hasOwnProperty(nk)) c[nk] = n[nk];
                c.children = (n.children || []).filter(function (cid) { return keep[cid]; });
                if (n.prerequisites) c.prerequisites = n.prerequisites.filter(function (pid) { return keep[pid]; });
                return c;
            });
            out.schools[name] = copy;
        }
        // A copy kept as text so ClassicLayout's edits never reach the real tree nor the cache
        var json = JSON.stringify(out);
        this._sampleTree = { source: this._treeData, json: json };
        return JSON.parse(json);
    },

    /** The preview's grid settings changed (Sun/Flat/globe): the layout on the old grid is stale. */
    _checkGrid: function () {
        var sig = this._layoutInputs();
        if (this._gridSignature && sig !== this._gridSignature) this._relayoutSoon();
        this._gridSignature = sig;
    },

    /** The sample's layout on baseData, made again at most once per SAMPLE_MIN_MS while a setting moves. */
    _sampleFor: function (baseData) {
        var now = this._now();
        if (!this._sampleLayout || this._sampleLayout.source !== this._treeData ||
            (this._sampleStale && now - this._sampleMadeAt >= this.SAMPLE_MIN_MS)) {
            this._sampleLayout = ClassicLayout.layoutAllSchools(this._sample(), baseData, this.settings);
            if (this._sampleLayout) this._sampleLayout.source = this._treeData;
            this._sampleStale = false;
            this._sampleMadeAt = now;
        } else if (this._sampleStale && !this._sampleTimer) {
            // Too soon to redo it and no redraw is due: ask for one when the wait is over
            var self = this;
            this._sampleTimer = setTimeout(function () {
                self._sampleTimer = null;
                if (typeof TreeGrowth !== 'undefined') TreeGrowth._markDirty();
            }, Math.max(0, this.SAMPLE_MIN_MS - (now - this._sampleMadeAt)));
        }
        return this._sampleLayout;
    },

    /** After render, outside the zoom (TreeGrowth.render): the sample's label at a fixed size. */
    renderScreen: function (ctx) {
        if (!this._showingSample) return;
        var english = 'Quick preview (part of the tree)';
        var text = typeof tOr === 'function' ? tOr('preview.classic.sampleShown', null, english) : english;
        ctx.save();
        ctx.font = '11px sans-serif';
        ctx.fillStyle = 'rgba(217, 164, 65, 0.85)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(text, 8, 8);
        ctx.restore();
    }
};
