/**
 * TreeBuilderSetting - the Classic builder options a player sets, shown in the
 * tree builder's settings (ClassicSettings.buildHTML) and saved with the other
 * settings in UnifiedConfig (settingsPanel.js: loadFrom, saveTo, reset).
 *
 *   Type grouping (settings.treeTypeGrouping, 0..2, default 1) - how strongly
 *   spells of one kind (bound weapons, runes) and one element (fire, frost,
 *   shock) stay on one branch; 0 builds as 1.2.0 did. Sent as the build
 *   config's "type_grouping" (C++ BuildConfig::typeGrouping, see
 *   docs/TREE_BUILDING_SYSTEM.md, "Type grouping").
 *
 *   Tiers by Magicka cost (settings.treeTiersByCost, default off) - each
 *   school's spells go into five tiers by Magicka cost rank instead of by their
 *   level (spells without a cost keep their level's tier). Sent as
 *   "tiers_by_cost" (BuildConfig::tiersByCost). The spells' levels - XP, the
 *   spell card - stay as they are.
 *
 *   Seed (settings.treeSeed, whole number, default 0) - 0: a new tree each build
 *   (the builder takes a time seed); any other number: the same tree from the same
 *   spells and settings, and the same locks (PreReqMaster seeds from the tree's seed).
 *   Sent as the build config's "seed" (BuildConfig::seed). Same tree means the same
 *   version of the mod with the same load order; another version may differ.
 *
 * Takes effect at the next build; a built tree does not change.
 *
 * Depends on: settings (state.js), treePreviewUtils.js (settingHTML, bindInput),
 *             i18n.js (t), autoSaveSettings (all optional at load)
 */

var TreeBuilderSetting = {

    DEFAULT_TYPE_GROUPING: 1,
    MAX_TYPE_GROUPING: 2,
    TYPE_GROUPING_STEP: 0.1,
    MAX_SEED: 2147483647,

    /** The saved strength, in range and on the step (a bad value gives the default). */
    typeGrouping: function() {
        var v = (typeof settings !== 'undefined') ? Number(settings.treeTypeGrouping) : NaN;
        if (!isFinite(v)) return this.DEFAULT_TYPE_GROUPING;
        v = Math.max(0, Math.min(this.MAX_TYPE_GROUPING, v));
        return Number((Math.round(v / this.TYPE_GROUPING_STEP) * this.TYPE_GROUPING_STEP).toFixed(1));
    },

    /** Whether the tiers go by Magicka cost (off unless saved true). */
    tiersByCost: function() {
        return typeof settings !== 'undefined' && settings.treeTiersByCost === true;
    },

    /** The saved seed: a whole number 1..MAX_SEED, or 0 (a new tree each build). */
    seed: function() {
        var raw = (typeof settings !== 'undefined') ? settings.treeSeed : undefined;
        if (typeof raw !== 'number' && typeof raw !== 'string') return 0;   // true would be 1
        var v = Number(raw);
        if (!isFinite(v) || v < 1) return 0;
        return Math.min(this.MAX_SEED, Math.floor(v));
    },

    /** Put the player's options into a build request's config. */
    applyTo: function(config) {
        config.type_grouping = this.typeGrouping();
        config.tiers_by_cost = this.tiersByCost();
        if (this.seed() > 0) config.seed = this.seed();
        else delete config.seed;
        return config;
    },

    /** The controls, for the Classic settings panel. */
    html: function() {
        return '' +
            '<div class="tree-preview-settings-grid">' +
                TreePreviewUtils.settingHTML(t('preview.classic.typeGrouping'), 'tgClassicTypeGrouping',
                    0, this.MAX_TYPE_GROUPING, this.TYPE_GROUPING_STEP, this.typeGrouping().toFixed(1)) +
            '</div>' +
            '<div class="tree-preview-hint">' +
                t('preview.classic.typeGroupingHint') +
            '</div>' +
            '<div class="tree-preview-option">' +
                '<label>' +
                    '<input type="checkbox" id="tgClassicTiersByCost"' + (this.tiersByCost() ? ' checked' : '') + '>' +
                    t('preview.classic.tiersByCost') +
                '</label>' +
            '</div>' +
            '<div class="tree-preview-hint">' +
                t('preview.classic.tiersByCostHint') +
            '</div>';
    },

    /** These options shape the C++ build, not the layout: the preview cannot follow them live, so say so. */
    _needsRebuild: function() {
        var built = typeof TreeGrowthClassic !== 'undefined' && TreeGrowthClassic._treeData;
        if (!built || typeof ClassicSettings === 'undefined') return;
        var msg = typeof tOr === 'function' ? tOr('preview.classic.rebuildNeeded', null, 'Build the tree again to see this setting') : 'Build the tree again to see this setting';
        ClassicSettings.setStatusText(msg, 'working', 'preview.classic.rebuildNeeded');
    },

    /** Wire the controls html() made. */
    bind: function() {
        var self = this;
        TreePreviewUtils.bindInput('tgClassicTypeGrouping', function(v) {
            settings.treeTypeGrouping = Number(Number(v).toFixed(1));
            var field = document.getElementById('tgClassicTypeGrouping');
            if (field) field.value = self.typeGrouping().toFixed(1);
            if (typeof autoSaveSettings === 'function') autoSaveSettings();
            self._needsRebuild();
        });
        var byCost = document.getElementById('tgClassicTiersByCost');
        if (byCost) {
            byCost.addEventListener('change', function() {
                settings.treeTiersByCost = this.checked;
                if (typeof autoSaveSettings === 'function') autoSaveSettings();
                self._needsRebuild();
            });
        }
    },

    /** Show the saved values on the controls (the config can arrive after the panel is built). */
    syncControls: function() {
        var field = typeof document !== 'undefined' ? document.getElementById('tgClassicTypeGrouping') : null;
        if (field) field.value = this.typeGrouping().toFixed(1);
        var byCost = typeof document !== 'undefined' ? document.getElementById('tgClassicTiersByCost') : null;
        if (byCost) byCost.checked = this.tiersByCost();
    },

    /** opts.keepSeed: a preset or the saved tree shape (scannerPresets.js) - the tree number stays the
     *  player's; only the saved config sets it (an old snapshot on disk can still hold a treeSeed). */
    loadFrom: function(data, opts) {
        settings.treeTypeGrouping = (data && data.treeTypeGrouping !== undefined) ?
            data.treeTypeGrouping : this.DEFAULT_TYPE_GROUPING;
        settings.treeTypeGrouping = this.typeGrouping();
        settings.treeTiersByCost = !!(data && data.treeTiersByCost === true);
        if (!(opts && opts.keepSeed) && data && data.treeSeed !== undefined) settings.treeSeed = data.treeSeed;
        settings.treeSeed = this.seed();
        this.syncControls();
    },

    saveTo: function(config) {
        config.treeTypeGrouping = this.typeGrouping();
        config.treeTiersByCost = this.tiersByCost();
        config.treeSeed = this.seed();
    },

    reset: function() {
        settings.treeTypeGrouping = this.DEFAULT_TYPE_GROUPING;
        settings.treeTiersByCost = false;
        settings.treeSeed = 0;
        this.syncControls();
    }
};
