/**
 * TreeShapeShare - atomic goal application and "Tree shape" settings share codes (HOM1|...).
 *
 * Goals come from TreeShapeGoals (treeShapeGoals.js) and write all 11 keys atomically (including
 * classic.tierZones) without resetting unrelated scanner/builder keys like treeTypeGrouping or
 * treeTiersByCost.
 *
 * Share codes encode the Tree Shape settings (shape layout + grouping + seed; does not include
 * blacklist/whitelist or unrelated progression settings) into a short, human-pasteable line:
 *   HOM1|fwd=1|x=0|gr=550|td=5|gt=fibonacci|gd=10|rps=1|rc=0|inv=0|sp=0|sm=layered|tg=1.0|seed=0|cm=3|tz=...
 *
 * Pure JS (Node + Ultralight safe).
 */

var TreeShapeShare = {

    PREFIX: 'HOM1',

    VALID_GRIDS: ['naive', 'linear', 'equalArea', 'fibonacci', 'square'],
    VALID_MATCH: ['simple', 'layered', 'smart'],
    TIER_NAMES: ['Novice', 'Apprentice', 'Adept', 'Expert', 'Master'],

    /** Bounds matching TreeShapePanel / ClassicSettings sliders. */
    LIMITS: {
        gridReference: [400, 700],
        tierDensity: [5, 8],
        gridDensity: [5, 40],
        rootsPerSchool: [1, 5],
        rootClumping: [0, 100],
        spread: [0, 100],
        treeTypeGrouping: [0, 2],
        treeSeed: [0, 2147483647],
        centerMask: [0, 10]
    },

    _limitFor: function (prop) {
        if (typeof TreeShapePanel !== 'undefined') {
            if (prop === 'gridReference' && typeof TreeShapePanel.SPACING_MIN === 'number' && typeof TreeShapePanel.SPACING_MAX === 'number') {
                return [TreeShapePanel.SPACING_MIN, TreeShapePanel.SPACING_MAX];
            }
            if (prop === 'tierDensity' && typeof TreeShapePanel.RING_MIN === 'number' && typeof TreeShapePanel.RING_MAX === 'number') {
                return [TreeShapePanel.RING_MIN, TreeShapePanel.RING_MAX];
            }
        }
        return this.LIMITS[prop];
    },

    _clampNum: function (val, min, max) {
        if (val === '' || val === null || val === undefined || typeof val === 'boolean') return null;
        if (typeof val === 'string' && val.trim() === '') return null;
        var n = Number(val);
        if (!isFinite(n)) return null;
        if (n < min) return min;
        if (n > max) return max;
        return n;
    },

    _parseBool: function (raw) {
        if (raw === '1' || raw === 'true' || raw === true) return true;
        if (raw === '0' || raw === 'false' || raw === false) return false;
        return null;
    },

    _cloneZones: function (zones) {
        var fallback = (typeof TreeShapeGoals !== 'undefined' && TreeShapeGoals.TIER_ZONES)
            ? TreeShapeGoals.TIER_ZONES
            : {
                Novice: { min: 0, max: 40 },
                Apprentice: { min: 10, max: 55 },
                Adept: { min: 30, max: 75 },
                Expert: { min: 50, max: 90 },
                Master: { min: 65, max: 100 }
            };
        var src = zones || fallback;
        var out = {};
        for (var i = 0; i < this.TIER_NAMES.length; i++) {
            var k = this.TIER_NAMES[i];
            var z = src[k] || fallback[k];
            out[k] = { min: Number(z.min), max: Number(z.max) };
        }
        return out;
    },

    _zonesEqual: function (a, b) {
        if (!a || !b) return false;
        for (var i = 0; i < this.TIER_NAMES.length; i++) {
            var k = this.TIER_NAMES[i];
            if (!a[k] || !b[k]) return false;
            if (Number(a[k].min) !== Number(b[k].min) || Number(a[k].max) !== Number(b[k].max)) return false;
        }
        return true;
    },

    /** Whether current classic + sun settings match EVERY applicable key of a TreeShapeGoals goal. */
    matchesGoal: function (goalName, classicSettings, sunSettings, opts) {
        if (typeof TreeShapeGoals === 'undefined') return false;
        var vals = TreeShapeGoals.values(goalName);
        if (!vals) return false;
        var flatOnly = !!(opts && opts.flat);
        var cs = classicSettings || (typeof TreeGrowthClassic !== 'undefined' ? TreeGrowthClassic.settings : {});
        var ss = sunSettings || (typeof TreePreviewSun !== 'undefined' ? TreePreviewSun.settings : {});
        for (var i = 0; i < TreeShapeGoals.KEYS.length; i++) {
            var full = TreeShapeGoals.KEYS[i];
            var dot = full.indexOf('.');
            var scope = full.slice(0, dot);
            if (flatOnly && scope === 'sun') continue;
            var key = full.slice(dot + 1);
            var cur = scope === 'sun' ? ss[key] : cs[key];
            var want = vals[full];
            if (key === 'tierZones') {
                if (!this._zonesEqual(cur, want)) return false;
            } else if (cur !== want) {
                return false;
            }
        }
        return true;
    },

    /**
     * Atomically apply all applicable keys of a TreeShapeGoals preset to classic + sun settings.
     * In Flat mode (opts.flat), leaves hidden Sun keys untouched.
     * Leaves unrelated settings (treeTypeGrouping, treeTiersByCost, treeSeed) untouched.
     */
    applyGoal: function (goalName, classicSettings, sunSettings, opts) {
        if (typeof TreeShapeGoals === 'undefined') return false;
        var vals = TreeShapeGoals.values(goalName);
        if (!vals) return false;
        var flatOnly = !!(opts && opts.flat);
        var cs = classicSettings || (typeof TreeGrowthClassic !== 'undefined' ? TreeGrowthClassic.settings : null);
        var ss = sunSettings || (typeof TreePreviewSun !== 'undefined' ? TreePreviewSun.settings : null);
        if (!cs || (!flatOnly && !ss)) return false;

        for (var i = 0; i < TreeShapeGoals.KEYS.length; i++) {
            var full = TreeShapeGoals.KEYS[i];
            var dot = full.indexOf('.');
            var scope = full.slice(0, dot);
            if (flatOnly && scope === 'sun') continue;
            var key = full.slice(dot + 1);
            var target = scope === 'sun' ? ss : cs;
            target[key] = key === 'tierZones' ? this._cloneZones(vals[full]) : vals[full];
        }
        return true;
    },

    /** Encode current Tree Shape settings into a compact HOM1 share string. */
    encode: function (classicSettings, sunSettings, globalSettings) {
        var cs = classicSettings || (typeof TreeGrowthClassic !== 'undefined' ? TreeGrowthClassic.settings : {});
        var ss = sunSettings || (typeof TreePreviewSun !== 'undefined' ? TreePreviewSun.settings : {});
        var gs = globalSettings || (typeof settings !== 'undefined' ? settings : {});

        var zones = this._cloneZones(cs.tierZones);
        var tzParts = [];
        for (var i = 0; i < this.TIER_NAMES.length; i++) {
            var z = zones[this.TIER_NAMES[i]];
            tzParts.push(Math.round(z.min) + '-' + Math.round(z.max));
        }

        var parts = [
            this.PREFIX,
            'fwd=' + (cs.forwardOnly ? 1 : 0),
            'x=' + (cs.avoidCrossing ? 1 : 0),
            'gr=' + Math.round(ss.gridReference !== undefined ? ss.gridReference : 550),
            'td=' + Math.round(ss.tierDensity !== undefined ? ss.tierDensity : 5),
            'gt=' + (this.VALID_GRIDS.indexOf(ss.gridType) >= 0 ? ss.gridType : 'fibonacci'),
            'gd=' + Math.round(ss.gridDensity !== undefined ? ss.gridDensity : 10),
            'rps=' + Math.round(ss.rootsPerSchool !== undefined ? ss.rootsPerSchool : 1),
            'rc=' + Math.round(ss.rootClumping !== undefined ? ss.rootClumping : 0),
            'inv=' + (ss.invertGrowth ? 1 : 0),
            'sp=' + Math.round(cs.spread !== undefined ? cs.spread : 0),
            'sm=' + (this.VALID_MATCH.indexOf(cs.spellMatching) >= 0 ? cs.spellMatching : 'layered'),
            'tg=' + Number(gs.treeTypeGrouping !== undefined ? gs.treeTypeGrouping : 1).toFixed(1),
            'seed=' + Math.max(0, Math.floor(Number(gs.treeSeed) || 0)),
            'cm=' + Math.round(cs.centerMask !== undefined ? cs.centerMask : 3),
            'tz=' + tzParts.join(',')
        ];
        return parts.join('|');
    },

    /**
     * Strictly parse and validate a HOM1 share code.
     * Unknown keys are ignored; invalid types/ranges return { ok: false, error }.
     */
    decode: function (raw) {
        if (typeof raw !== 'string') return { ok: false, error: 'empty' };
        var text = raw.trim();
        if (!text) return { ok: false, error: 'empty' };

        var tokens = text.split('|');
        if (tokens[0] !== this.PREFIX) return { ok: false, error: 'prefix' };

        var map = {};
        for (var i = 1; i < tokens.length; i++) {
            var eq = tokens[i].indexOf('=');
            if (eq <= 0) continue;
            var k = tokens[i].slice(0, eq).trim();
            var v = tokens[i].slice(eq + 1).trim();
            if (k) map[k] = v;
        }

        var classic = {};
        var sun = {};
        var globalOut = {};
        var parsedCount = 0;

        var setBool = function (codeKey, target, prop) {
            if (!Object.prototype.hasOwnProperty.call(map, codeKey)) return true;
            var b = TreeShapeShare._parseBool(map[codeKey]);
            if (b === null) return false;
            target[prop] = b;
            parsedCount++;
            return true;
        };
        var setNum = function (codeKey, target, prop, lim, roundFn) {
            if (!Object.prototype.hasOwnProperty.call(map, codeKey)) return true;
            var n = TreeShapeShare._clampNum(map[codeKey], lim[0], lim[1]);
            if (n === null) return false;
            target[prop] = roundFn ? roundFn(n) : n;
            parsedCount++;
            return true;
        };

        if (!setBool('fwd', classic, 'forwardOnly')) return { ok: false, error: 'invalid:fwd' };
        if (!setBool('x', classic, 'avoidCrossing')) return { ok: false, error: 'invalid:x' };
        if (!setBool('inv', sun, 'invertGrowth')) return { ok: false, error: 'invalid:inv' };

        if (!setNum('gr', sun, 'gridReference', this._limitFor('gridReference'), Math.round)) return { ok: false, error: 'invalid:gr' };
        if (!setNum('td', sun, 'tierDensity', this._limitFor('tierDensity'), Math.round)) return { ok: false, error: 'invalid:td' };
        if (!setNum('gd', sun, 'gridDensity', this.LIMITS.gridDensity, Math.round)) return { ok: false, error: 'invalid:gd' };
        if (!setNum('rps', sun, 'rootsPerSchool', this.LIMITS.rootsPerSchool, Math.round)) return { ok: false, error: 'invalid:rps' };
        if (!setNum('rc', sun, 'rootClumping', this.LIMITS.rootClumping, Math.round)) return { ok: false, error: 'invalid:rc' };
        if (!setNum('sp', classic, 'spread', this.LIMITS.spread, Math.round)) return { ok: false, error: 'invalid:sp' };
        if (!setNum('cm', classic, 'centerMask', this.LIMITS.centerMask, Math.round)) return { ok: false, error: 'invalid:cm' };
        if (!setNum('tg', globalOut, 'treeTypeGrouping', this.LIMITS.treeTypeGrouping, function (v) { return Number(v.toFixed(1)); })) {
            return { ok: false, error: 'invalid:tg' };
        }
        if (!setNum('seed', globalOut, 'treeSeed', this.LIMITS.treeSeed, Math.floor)) return { ok: false, error: 'invalid:seed' };

        if (Object.prototype.hasOwnProperty.call(map, 'gt')) {
            if (this.VALID_GRIDS.indexOf(map.gt) < 0) return { ok: false, error: 'invalid:gt' };
            sun.gridType = map.gt;
            parsedCount++;
        }
        if (Object.prototype.hasOwnProperty.call(map, 'sm')) {
            if (this.VALID_MATCH.indexOf(map.sm) < 0) return { ok: false, error: 'invalid:sm' };
            classic.spellMatching = map.sm;
            parsedCount++;
        }

        if (Object.prototype.hasOwnProperty.call(map, 'tz')) {
            var segs = map.tz.split(',');
            if (segs.length !== this.TIER_NAMES.length) return { ok: false, error: 'invalid:tz' };
            var tz = {};
            for (var ti = 0; ti < this.TIER_NAMES.length; ti++) {
                var mm = segs[ti].split('-');
                if (mm.length !== 2) return { ok: false, error: 'invalid:tz' };
                var lo = this._clampNum(mm[0], 0, 100);
                var hi = this._clampNum(mm[1], 0, 100);
                if (lo === null || hi === null || lo > hi || (hi - lo) < 5) return { ok: false, error: 'invalid:tz' };
                tz[this.TIER_NAMES[ti]] = { min: Math.round(lo), max: Math.round(hi) };
            }
            classic.tierZones = tz;
            parsedCount++;
        }

        if (parsedCount === 0) return { ok: false, error: 'empty' };
        return { ok: true, classic: classic, sun: sun, global: globalOut };
    },

    /** Apply a validated decode() result atomically to live settings objects. */
    applyDecoded: function (decoded, classicSettings, sunSettings, globalSettings) {
        if (!decoded || !decoded.ok) return { ok: false, needsRebuild: false };
        var cs = classicSettings || (typeof TreeGrowthClassic !== 'undefined' ? TreeGrowthClassic.settings : null);
        var ss = sunSettings || (typeof TreePreviewSun !== 'undefined' ? TreePreviewSun.settings : null);
        var gs = globalSettings || (typeof settings !== 'undefined' ? settings : null);
        if (!cs || !ss) return { ok: false, needsRebuild: false };

        var needsRebuild = false;
        var k;
        for (k in decoded.classic) {
            if (Object.prototype.hasOwnProperty.call(decoded.classic, k)) {
                cs[k] = k === 'tierZones' ? this._cloneZones(decoded.classic[k]) : decoded.classic[k];
            }
        }
        for (k in decoded.sun) {
            if (Object.prototype.hasOwnProperty.call(decoded.sun, k)) {
                ss[k] = decoded.sun[k];
            }
        }
        if (gs && decoded.global) {
            if (Object.prototype.hasOwnProperty.call(decoded.global, 'treeTypeGrouping')) {
                if (gs.treeTypeGrouping !== decoded.global.treeTypeGrouping) needsRebuild = true;
                gs.treeTypeGrouping = decoded.global.treeTypeGrouping;
            }
            if (Object.prototype.hasOwnProperty.call(decoded.global, 'treeSeed')) {
                if (gs.treeSeed !== decoded.global.treeSeed) needsRebuild = true;
                gs.treeSeed = decoded.global.treeSeed;
            }
        }
        return { ok: true, needsRebuild: needsRebuild };
    }
};

if (typeof module !== 'undefined' && module.exports) module.exports = TreeShapeShare;
