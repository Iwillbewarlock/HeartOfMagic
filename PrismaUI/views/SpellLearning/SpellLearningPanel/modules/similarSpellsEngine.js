/**
 * SimilarSpellsEngine - pure matching and grouping engine for the "Similar spells" tab.
 *
 * Split from similarSpellsFinder.js (UI) to stay well under the 600-line file limit and
 * keep all matching logic independently testable in Node without a DOM.
 *
 * Safety & scale guarantees:
 *  - Excludes spells already auto-merged by C++ SpellScannerDuplicates (spell.duplicateOf).
 *  - Script effects without MGEF form/editorId and SummonCreature/BoundWeapon/SpawnScriptedRef
 *    without associatedForm are treated as non-comparable by function.
 *  - Oversized effect buckets (> MAX_BUCKET_SIZE, e.g. 140+ fire projectiles in large modlists)
 *    are subdivided by tier + log-cost band instead of being dropped.
 *  - Keeper priority matches SpellScannerDuplicates (reachable tome > official ESM > plugin > formId).
 *  - Batch exclude ("Keep first, exclude rest") is enabled ONLY when:
 *      (a) group reason has functional backing ('both' or 'function', never name-only),
 *      (b) no single plugin appears multiple times under crossPluginOnly, and
 *      (c) keeper is neither blacklisted nor from a disabled plugin.
 */

var SimilarSpellsEngine = {

    MAX_BUCKET_SIZE: 140,
    MIN_LEV_LEN: 6,
    NAME_LEV_THRESHOLD: 0.82,
    NAME_JACCARD_THRESHOLD: 0.67,
    FALLBACK_TEXT_JACCARD: 0.72,
    NUMERIC_TOLERANCE: 0.35,

    OFFICIAL_PLUGINS: {
        'skyrim.esm': 0,
        'update.esm': 1,
        'dawnguard.esm': 2,
        'hearthfires.esm': 3,
        'dragonborn.esm': 4
    },

    TIER_RANK: {
        novice: 0,
        apprentice: 1,
        adept: 2,
        expert: 3,
        master: 4
    },

    ROMAN_RE: /(?:^|\s)(i|ii|iii|iv|v|vi|vii|viii|ix|x|[0-9]+)$/i,
    PUNCT_RE: /[\u0021-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u007e\u2010-\u2027\u3000-\u303f\uff00-\uff0f]+/g,

    _fold: function (name) {
        if (typeof foldPluginName === 'function') return foldPluginName(name || '');
        return String(name || '').toLowerCase();
    },

    _pluginOf: function (spell) {
        if (!spell) return '';
        if (typeof spellPluginName === 'function') return spellPluginName(spell);
        if (spell.persistentId && spell.persistentId.indexOf('|') !== -1) {
            return spell.persistentId.split('|')[0];
        }
        return spell.plugin || spell.source || '';
    },

    _tierRank: function (spell) {
        var raw = String((spell && (spell.skillLevel || spell.level)) || '').toLowerCase();
        return Object.prototype.hasOwnProperty.call(this.TIER_RANK, raw) ? this.TIER_RANK[raw] : -1;
    },

    /** Normalize a spell name while keeping Unicode letters/digits intact. */
    normalizeName: function (raw) {
        var s = String(raw || '').toLowerCase().replace(this.PUNCT_RE, ' ').replace(/\s+/g, ' ').trim();
        var rankSuffix = '';
        var m = this.ROMAN_RE.exec(s);
        var stem = s;
        if (m) {
            rankSuffix = m[1].toLowerCase();
            stem = s.slice(0, m.index).trim();
        }
        var tokens = s ? s.split(' ').filter(function (w) { return w.length >= 2; }) : [];
        return { full: s, stem: stem, rankSuffix: rankSuffix, tokens: tokens };
    },

    /** Symmetric numeric proximity check: 0 vs 0 matches, 0 vs >0 does not, missing skipped. */
    numbersClose: function (a, b, tol) {
        var aMiss = (a === undefined || a === null || a === '');
        var bMiss = (b === undefined || b === null || b === '');
        if (aMiss || bMiss) return null;
        var na = Number(a), nb = Number(b);
        if (!isFinite(na) || !isFinite(nb)) return null;
        if (na === 0 && nb === 0) return true;
        if (na === 0 || nb === 0) return false;
        var hi = Math.max(Math.abs(na), Math.abs(nb));
        return (Math.abs(na - nb) / hi) <= (tol || this.NUMERIC_TOLERANCE);
    },

    /** Normalized Levenshtein similarity in [0, 1] with early length-ratio bailout. */
    levenshteinSim: function (a, b) {
        if (!a || !b) return 0;
        if (a === b) return 1;
        var la = a.length, lb = b.length;
        var maxL = Math.max(la, lb);
        if (Math.abs(la - lb) / maxL > (1 - this.NAME_LEV_THRESHOLD)) return 0;
        var prev = new Int32Array(lb + 1);
        var curr = new Int32Array(lb + 1);
        var i, j;
        for (j = 0; j <= lb; j++) prev[j] = j;
        for (i = 1; i <= la; i++) {
            curr[0] = i;
            var ca = a.charCodeAt(i - 1);
            for (j = 1; j <= lb; j++) {
                var cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
                var del = prev[j] + 1;
                var ins = curr[j - 1] + 1;
                var sub = prev[j - 1] + cost;
                curr[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
            }
            var tmp = prev; prev = curr; curr = tmp;
        }
        return 1 - (prev[lb] / maxL);
    },

    tokenJaccard: function (tA, tB) {
        if (!tA || !tB || tA.length === 0 || tB.length === 0) return 0;
        var setA = {};
        var i;
        for (i = 0; i < tA.length; i++) setA[tA[i]] = true;
        var inter = 0, uniqB = 0;
        var seenB = {};
        for (i = 0; i < tB.length; i++) {
            var w = tB[i];
            if (seenB[w]) continue;
            seenB[w] = true;
            uniqB++;
            if (setA[w]) inter++;
        }
        var uniqA = Object.keys(setA).length;
        var union = uniqA + uniqB - inter;
        return union > 0 ? inter / union : 0;
    },

    /** Build a comparable signature for one effect entry, or null if non-comparable. */
    _effectSignature: function (eff) {
        if (!eff || !eff.archetype) return null;
        var arch = String(eff.archetype);
        if (arch === 'Script') {
            var ref = eff.form || eff.editorId || '';
            return ref ? ('Script:' + String(ref).toLowerCase()) : null;
        }
        if (arch === 'SummonCreature' || arch === 'BoundWeapon' || arch === 'SpawnScriptedRef' ||
            arch === 'Cloak' || arch === 'SpawnHazard') {
            var assoc = eff.associatedForm || (eff.applies && (eff.applies.form || eff.applies.editorId)) || eff.form || '';
            return assoc ? (arch + ':' + String(assoc).toLowerCase()) : null;
        }
        return [
            arch,
            eff.primaryAV || 'None',
            eff.secondaryAV || 'None',
            eff.resistance || 'None',
            eff.delivery || '',
            eff.castingType || '',
            eff.hostile ? '1' : '0',
            eff.detrimental ? '1' : '0'
        ].join('|');
    },

    /** Precompute normalized fields once per spell. */
    _prepareEntry: function (spell, idx) {
        var plugin = this._pluginOf(spell);
        var foldPlugin = this._fold(plugin);
        var nameInfo = this.normalizeName(spell.name || '');
        var effects = Array.isArray(spell.effects) ? spell.effects : null;
        var hasStructured = !!(effects && effects.length > 0 && effects[0] && effects[0].archetype);

        var sigs = [];
        var primaryEff = null;
        var comparableByFunc = false;

        if (hasStructured) {
            var sorted = effects.slice().sort(function (a, b) {
                var ca = Number(a && a.cost) || Number(a && a.magnitude) || 0;
                var cb = Number(b && b.cost) || Number(b && b.magnitude) || 0;
                return cb - ca;
            });
            var top = sorted.slice(0, 3);
            var validCount = 0;
            for (var i = 0; i < top.length; i++) {
                var sig = this._effectSignature(top[i]);
                if (sig) { sigs.push(sig); validCount++; }
                else { sigs.push(null); }
            }
            comparableByFunc = (top.length > 0 && validCount === top.length);
            primaryEff = top[0] || null;
        }

        var fallbackTokens = [];
        if (!comparableByFunc) {
            var textParts = [];
            if (Array.isArray(spell.effectNames) && spell.effectNames.length > 0) {
                textParts.push(spell.effectNames.join(' '));
            } else if (effects && effects.length > 0) {
                for (var ei = 0; ei < effects.length; ei++) {
                    if (effects[ei] && effects[ei].name) textParts.push(effects[ei].name);
                    if (effects[ei] && effects[ei].description) textParts.push(effects[ei].description);
                }
            }
            if (spell.description) textParts.push(spell.description);
            var rawText = textParts.join(' ').toLowerCase().replace(this.PUNCT_RE, ' ').replace(/\s+/g, ' ').trim();
            if (rawText) {
                fallbackTokens = rawText.split(' ').filter(function (w) { return w.length >= 3; });
            }
        }

        var costVal = spell.magickaCost !== undefined ? spell.magickaCost : spell.cost;
        var costNum = (costVal !== undefined && costVal !== null && isFinite(Number(costVal))) ? Number(costVal) : null;
        // Log-cost band (~1.4x per step) used only to subdivide oversized function buckets (> MAX_BUCKET_SIZE)
        var costBand = costNum === null ? -1 : (costNum <= 0 ? 0 : Math.floor(Math.log(costNum + 1) / Math.log(1.42)));

        return {
            idx: idx,
            spell: spell,
            formId: spell.formId || spell.id || '',
            plugin: plugin,
            foldPlugin: foldPlugin,
            school: spell.school || 'Unknown',
            tier: this._tierRank(spell),
            cost: costVal,
            costBand: costBand,
            name: nameInfo,
            comparableByFunc: comparableByFunc,
            funcKey: comparableByFunc ? sigs.slice().sort().join('&&') : '',
            primaryEff: primaryEff,
            fallbackTokens: fallbackTokens,
            tomeUnreachable: !!spell.tomeUnreachable,
            officialRank: Object.prototype.hasOwnProperty.call(this.OFFICIAL_PLUGINS, foldPlugin)
                ? this.OFFICIAL_PLUGINS[foldPlugin] : 99
        };
    },

    /** Compare two prepared entries; returns { nameMatch, funcMatch, exactName } or null. */
    comparePair: function (a, b, mode) {
        if (a.school !== b.school) return null;

        var exactName = false;
        var nameMatch = false;
        if (mode !== 'function' && a.name.full && b.name.full) {
            if (a.name.full === b.name.full) {
                exactName = true;
                nameMatch = true;
            } else if (!(a.name.rankSuffix && b.name.rankSuffix && a.name.rankSuffix !== b.name.rankSuffix) &&
                       !((a.name.rankSuffix || b.name.rankSuffix) && a.name.rankSuffix !== b.name.rankSuffix &&
                         a.name.stem && a.name.stem === b.name.stem)) {
                var jac = this.tokenJaccard(a.name.tokens, b.name.tokens);
                if (jac >= this.NAME_JACCARD_THRESHOLD) {
                    nameMatch = true;
                } else if (a.name.full.length >= this.MIN_LEV_LEN && b.name.full.length >= this.MIN_LEV_LEN) {
                    if (this.levenshteinSim(a.name.full, b.name.full) >= this.NAME_LEV_THRESHOLD) {
                        nameMatch = true;
                    }
                }
            }
        }

        var funcMatch = false;
        if (mode !== 'name') {
            if (a.comparableByFunc && b.comparableByFunc) {
                if (a.funcKey && a.funcKey === b.funcKey) {
                    var tierOk = (a.tier < 0 || b.tier < 0 || Math.abs(a.tier - b.tier) <= 1);
                    if (tierOk) {
                        var costOk = this.numbersClose(a.cost, b.cost);
                        var magOk = a.primaryEff && b.primaryEff ? this.numbersClose(a.primaryEff.magnitude, b.primaryEff.magnitude) : null;
                        var durOk = a.primaryEff && b.primaryEff ? this.numbersClose(a.primaryEff.duration, b.primaryEff.duration) : null;
                        var areaOk = a.primaryEff && b.primaryEff ? this.numbersClose(a.primaryEff.area, b.primaryEff.area) : null;
                        if (costOk !== false && magOk !== false && durOk !== false && areaOk !== false) {
                            funcMatch = true;
                        }
                    }
                }
            } else if (!a.comparableByFunc && !b.comparableByFunc &&
                       a.fallbackTokens.length >= 3 && b.fallbackTokens.length >= 3) {
                if (a.tier >= 0 && a.tier === b.tier) {
                    var fCost = this.numbersClose(a.cost, b.cost);
                    if (fCost !== false && this.tokenJaccard(a.fallbackTokens, b.fallbackTokens) >= this.FALLBACK_TEXT_JACCARD) {
                        funcMatch = true;
                    }
                }
            }
        }

        if (mode === 'name' && !nameMatch) return null;
        if (mode === 'function' && !funcMatch) return null;
        if (!nameMatch && !funcMatch) return null;
        return { nameMatch: nameMatch, funcMatch: funcMatch, exactName: exactName };
    },

    _comparePriority: function (a, b) {
        if (a.tomeUnreachable !== b.tomeUnreachable) return a.tomeUnreachable ? 1 : -1;
        if (a.officialRank !== b.officialRank) return a.officialRank - b.officialRank;
        if (a.foldPlugin !== b.foldPlugin) return a.foldPlugin.localeCompare(b.foldPlugin);
        return String(a.formId).localeCompare(String(b.formId));
    },

    /** Subdivide an oversized function bucket by tier + overlapping log-cost bands so nothing is dropped. */
    _subdivideFuncBucket: function (list, entries) {
        var sub = {};
        var add = function (k, idx) {
            if (!sub[k]) sub[k] = [idx];
            else sub[k].push(idx);
        };
        for (var i = 0; i < list.length; i++) {
            var idx = list[i];
            var e = entries[idx];
            var tiers = e.tier >= 0 ? [e.tier, e.tier + 1] : [-1];
            var bands = e.costBand >= 0 ? [e.costBand, e.costBand + 1] : [-1];
            for (var ti = 0; ti < tiers.length; ti++) {
                for (var bi = 0; bi < bands.length; bi++) {
                    add(tiers[ti] + ':' + bands[bi], idx);
                }
            }
        }
        var out = [];
        var keys = Object.keys(sub);
        for (var k = 0; k < keys.length; k++) {
            if (sub[keys[k]].length >= 2) out.push(sub[keys[k]]);
        }
        return out;
    },

    _blCheck: function (sp, blacklist) {
        if (typeof BlacklistByPlugin !== 'undefined' && BlacklistByPlugin.isSpellBlacklisted) {
            return BlacklistByPlugin.isSpellBlacklisted(sp, blacklist);
        }
        return false;
    },

    /**
     * The part of the blacklist that changes which spells computeGroups looks at: spells no tome
     * teaches enter the comparison only while excluded. Excluding or restoring a tome spell leaves
     * this key unchanged, so a cached grouping stays valid (only applyBatchState needs to re-run).
     */
    inclusionKey: function (spells, blacklist) {
        var all = Array.isArray(spells) ? spells : [];
        var bl = blacklist || [];
        var parts = [];
        if (typeof isTaughtByTome !== 'function' || bl.length === 0) return '';
        for (var i = 0; i < all.length; i++) {
            var sp = all[i];
            if (!sp || sp.duplicateOf || isTaughtByTome(sp)) continue;
            if (this._blCheck(sp, bl)) parts.push(sp.formId);
        }
        return parts.join(',');
    },

    /** Find similar spell groups. Pure function (Node test safe). */
    findGroups: function (spells, opts) {
        return this.applyBatchState(this.computeGroups(spells, opts), opts);
    },

    /**
     * Blacklist-dependent fields of each group (canBatch, batchBlockReason). Cheap: run on every
     * render over a cached computeGroups result. Mutates and returns the result.
     */
    applyBatchState: function (result, opts) {
        opts = opts || {};
        var crossPluginOnly = opts.crossPluginOnly !== false;
        var blacklist = opts.blacklist || [];
        var whitelist = opts.whitelist || [];
        var groups = (result && result.groups) || [];
        for (var gi = 0; gi < groups.length; gi++) {
            var g = groups[gi];
            var keeper = g.members[0];
            var keeperExcluded = this._blCheck(keeper.spell, blacklist);
            var keeperPluginOff = (typeof BlacklistByPlugin !== 'undefined' && BlacklistByPlugin.isPluginDisabled)
                ? BlacklistByPlugin.isPluginDisabled(keeper.plugin, whitelist) : false;
            var samePluginBlock = crossPluginOnly && g.hasSamePluginMulti;
            g.canBatch = g.hasKeeperFuncMatch && !samePluginBlock && !keeperExcluded && !keeperPluginOff;
            g.batchBlockReason = '';
            if (!g.hasKeeperFuncMatch) g.batchBlockReason = 'nameOnly';
            else if (samePluginBlock) g.batchBlockReason = 'samePlugin';
            else if (keeperExcluded || keeperPluginOff) g.batchBlockReason = 'keeperExcluded';
        }
        return result;
    },

    /**
     * Pairwise grouping (the expensive part). Depends on the blacklist only through inclusionKey.
     * Each non-keeper member carries funcMatchWithKeeper: true only when its own effects match the
     * keeper's (a name-only neighbour is never batch-excluded).
     */
    computeGroups: function (spells, opts) {
        opts = opts || {};
        var mode = opts.mode || 'all';
        var crossPluginOnly = opts.crossPluginOnly !== false;
        var blacklist = opts.blacklist || [];

        var all = Array.isArray(spells) ? spells : [];
        var self0 = this;
        var blCheck = function (sp) { return self0._blCheck(sp, blacklist); };

        var entries = [];
        var duplicateMergedCount = 0;
        var i;
        for (i = 0; i < all.length; i++) {
            var sp = all[i];
            if (!sp) continue;
            if (sp.duplicateOf) { duplicateMergedCount++; continue; }
            var isBl = blCheck(sp);
            var isCand = (typeof isTaughtByTome === 'function') ? isTaughtByTome(sp) : true;
            if (!isCand && !isBl) continue;
            entries.push(this._prepareEntry(sp, entries.length));
        }

        entries.sort(this._comparePriority);
        for (i = 0; i < entries.length; i++) entries[i].idx = i;

        var buckets = {};
        var addBucket = function (key, idx) {
            if (!buckets[key]) buckets[key] = [idx];
            else buckets[key].push(idx);
        };
        for (i = 0; i < entries.length; i++) {
            var e = entries[i];
            if (mode !== 'function') {
                if (e.name.full) addBucket('N:' + e.school + '|' + e.name.full, i);
                if (e.name.stem && e.name.stem.length >= 4) addBucket('S:' + e.school + '|' + e.name.stem.slice(0, 4), i);
                for (var ti = 0; ti < e.name.tokens.length; ti++) {
                    addBucket('T:' + e.school + '|' + e.name.tokens[ti], i);
                }
            }
            if (mode !== 'name') {
                if (e.funcKey) {
                    addBucket('F:' + e.school + '|' + e.funcKey, i);
                } else if (e.fallbackTokens.length >= 3) {
                    var longest = e.fallbackTokens.slice().sort(function (x, y) { return y.length - x.length; }).slice(0, 3);
                    for (var fi = 0; fi < longest.length; fi++) {
                        addBucket('D:' + e.school + '|' + e.tier + '|' + longest[fi], i);
                    }
                }
            }
        }

        var adj = new Array(entries.length);
        var pairInfo = {};
        var self = this;
        var compareList = function (list) {
            for (var p = 0; p < list.length; p++) {
                var ia = list[p];
                for (var q = p + 1; q < list.length; q++) {
                    var ib = list[q];
                    var lo = ia < ib ? ia : ib;
                    var hi = ia < ib ? ib : ia;
                    var pk = lo + ':' + hi;
                    if (Object.prototype.hasOwnProperty.call(pairInfo, pk)) continue;
                    var ea = entries[lo], eb = entries[hi];
                    if (crossPluginOnly && ea.foldPlugin && ea.foldPlugin === eb.foldPlugin) {
                        pairInfo[pk] = null;
                        continue;
                    }
                    var cmp = self.comparePair(ea, eb, mode);
                    pairInfo[pk] = cmp;
                    if (cmp) {
                        if (!adj[lo]) adj[lo] = [];
                        if (!adj[hi]) adj[hi] = [];
                        adj[lo].push(hi);
                        adj[hi].push(lo);
                    }
                }
            }
        };

        var bucketKeys = Object.keys(buckets);
        for (var bi = 0; bi < bucketKeys.length; bi++) {
            var bk = bucketKeys[bi];
            var list = buckets[bk];
            if (list.length < 2) continue;
            if (list.length > this.MAX_BUCKET_SIZE) {
                // Subdivide oversized function buckets instead of dropping the most common duplicates
                if (bk.indexOf('F:') === 0) {
                    var subs = this._subdivideFuncBucket(list, entries);
                    for (var si = 0; si < subs.length; si++) {
                        compareList(subs[si].slice(0, this.MAX_BUCKET_SIZE));
                    }
                }
                continue;
            }
            compareList(list);
        }

        var used = {};
        var groups = [];
        for (i = 0; i < entries.length; i++) {
            if (used[i] || !adj[i] || adj[i].length === 0) continue;
            var neighbors = adj[i].slice().sort(function (x, y) { return x - y; });
            var members = [entries[i]];
            entries[i].funcMatchWithKeeper = false;
            var hasName = false, hasFunc = false, hasExact = false, hasKeeperFuncMatch = false;
            for (var ni = 0; ni < neighbors.length; ni++) {
                var nb = neighbors[ni];
                if (used[nb]) continue;
                var pk2 = (i < nb ? i : nb) + ':' + (i < nb ? nb : i);
                var info = pairInfo[pk2];
                if (!info) continue;
                if (info.nameMatch) hasName = true;
                if (info.funcMatch) { hasFunc = true; hasKeeperFuncMatch = true; }
                if (info.exactName) hasExact = true;
                entries[nb].funcMatchWithKeeper = !!info.funcMatch;
                members.push(entries[nb]);
                used[nb] = true;
            }
            if (members.length < 2) continue;
            used[i] = true;

            var pluginCounts = {};
            var hasSamePluginMulti = false;
            for (var mi = 0; mi < members.length; mi++) {
                var fp = members[mi].foldPlugin || ('_none_' + mi);
                pluginCounts[fp] = (pluginCounts[fp] || 0) + 1;
                if (pluginCounts[fp] > 1) hasSamePluginMulti = true;
            }

            var keeper = members[0];
            var reason = (hasName && hasFunc) ? 'both' : (hasFunc ? 'function' : (hasExact ? 'exactName' : 'name'));

            groups.push({
                id: keeper.school + ':' + keeper.formId,
                school: keeper.school,
                reason: reason,
                hasKeeperFuncMatch: hasKeeperFuncMatch,
                hasSamePluginMulti: hasSamePluginMulti,
                canBatch: false,
                batchBlockReason: '',
                members: members
            });
        }

        var reasonWeight = { both: 0, exactName: 1, function: 2, name: 3 };
        groups.sort(function (a, b) {
            var ra = reasonWeight[a.reason] !== undefined ? reasonWeight[a.reason] : 9;
            var rb = reasonWeight[b.reason] !== undefined ? reasonWeight[b.reason] : 9;
            if (ra !== rb) return ra - rb;
            if (a.school !== b.school) return a.school.localeCompare(b.school);
            return b.members.length - a.members.length;
        });

        return {
            groups: groups,
            duplicateMergedCount: duplicateMergedCount,
            scannedCount: entries.length
        };
    }
};

if (typeof module !== 'undefined' && module.exports) module.exports = SimilarSpellsEngine;
