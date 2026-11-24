/**
 * TreeShapeGoals - the goal buttons of the Tree shape section, one table for the panel and
 * for the offline measurement (tools/tree-metrics/measure-goals.js), so both use the same values.
 *
 * Every goal sets every key in KEYS, so the tree it gives does not depend on what was set
 * before. Keys: "classic.<k>" is TreeGrowthClassic.settings, "sun.<k>" TreePreviewSun.settings.
 * Values measured offline on 1427 spells, 3 seeds (lab/tree-settings-survey-2026-11-23.md).
 */

var TreeShapeGoals = {

    KEYS: [
        'classic.spread', 'classic.forwardOnly', 'classic.avoidCrossing', 'classic.tierZones',
        'sun.gridReference', 'sun.tierDensity', 'sun.gridType', 'sun.gridDensity',
        'sun.rootsPerSchool', 'sun.rootClumping', 'sun.invertGrowth'
    ],

    TIER_ZONES: {
        Novice:     { min: 0,  max: 40 },
        Apprentice: { min: 10, max: 55 },
        Adept:      { min: 30, max: 75 },
        Expert:     { min: 50, max: 90 },
        Master:     { min: 65, max: 100 }
    },

    /** The values of the shipped DEFAULT preset (SKSE/Plugins/SpellLearning/presets/scanner/DEFAULT.json). */
    base: function () {
        return {
            'classic.spread': 0, 'classic.forwardOnly': true, 'classic.avoidCrossing': false,
            'classic.tierZones': JSON.parse(JSON.stringify(this.TIER_ZONES)),
            'sun.gridReference': 550, 'sun.tierDensity': 5, 'sun.gridType': 'fibonacci', 'sun.gridDensity': 10,
            'sun.rootsPerSchool': 1, 'sun.rootClumping': 0, 'sun.invertGrowth': false
        };
    },

    /**
     * What each goal changes from base(); order = order of the buttons. Point spacing is the setting
     * that visibly changes the tree's size (offline, 3 seeds: 500 -> 12 % smaller, 650 -> 19 % larger,
     * crossings and spells on a line no worse than 550). 450 and 750 give more crossings; Avoid
     * crossing is in no goal (layout 0.47 s -> 3.9 s without a JIT).
     */
    CHANGES: {
        standard:  {},
        compact:   { 'sun.gridReference': 500 },
        spreadOut: { 'sun.gridReference': 650 },
        like110:   { 'classic.spread': 50, 'classic.forwardOnly': false, 'sun.gridReference': 400 }
    },

    /** The full value set of one goal (every key in KEYS), or null for an unknown name. */
    values: function (name) {
        if (!this.CHANGES.hasOwnProperty(name)) return null;
        var v = this.base(), c = this.CHANGES[name];
        for (var k in c) if (c.hasOwnProperty(k)) v[k] = JSON.parse(JSON.stringify(c[k]));
        return v;
    }
};

if (typeof module !== 'undefined' && module.exports) module.exports = TreeShapeGoals;
