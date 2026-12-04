/**
 * SimilarSpellsFinder - UI controller for the "Similar spells" tab inside the Spell Blacklist modal.
 *
 * Delegates all matching/grouping to SimilarSpellsEngine (similarSpellsEngine.js).
 * Never auto-blacklists anything; renders paginated candidate cards with per-spell Exclude/Restore
 * buttons and a safety-gated "Keep first, exclude rest" button.
 *
 * Depends on: similarSpellsEngine.js (SimilarSpellsEngine), blacklistByPlugin.js,
 *   settingsPanel.js (addToBlacklist, addSpellsToBlacklistBatch, removeFromBlacklist),
 *   uiHelpers.js (escapeHtml, schoolText, levelText, getLocalFormId), i18n.js (tOr)
 */

var SimilarSpellsFinder = {

    PAGE_SIZE: 25,
    CARD_VISIBLE_DEFAULT: 12,
    DEBOUNCE_MS: 120,

    _mode: 'all',
    _crossPluginOnly: true,
    _schoolFilter: 'all',
    _search: '',
    _visibleLimit: 25,
    _expandedCards: {},
    _bound: false,
    _searchTimer: null,
    _cacheRef: null,
    _cacheLen: -1,
    _cacheKey: '',
    _cachedResult: null,
    _resetScroll: false,

    // Delegate pure helpers so existing callers/tests keep working
    findGroups: function (spells, opts) { return SimilarSpellsEngine.findGroups(spells, opts); },
    numbersClose: function (a, b, tol) { return SimilarSpellsEngine.numbersClose(a, b, tol); },
    normalizeName: function (raw) { return SimilarSpellsEngine.normalizeName(raw); },

    _tr: function (key, params, fallback) {
        if (typeof tOr === 'function') return tOr(key, params || null, fallback);
        var out = fallback || key;
        if (params) {
            for (var k in params) {
                if (Object.prototype.hasOwnProperty.call(params, k)) {
                    out = out.replace('{{' + k + '}}', String(params[k]));
                }
            }
        }
        return out;
    },

    _esc: function (str) {
        if (typeof escapeHtml === 'function') return escapeHtml(str);
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },

    clearTimers: function () {
        if (this._searchTimer) { clearTimeout(this._searchTimer); this._searchTimer = null; }
    },

    onTabActivated: function () {
        this._ensureBound();
        this.clearTimers();
        this._visibleLimit = this.PAGE_SIZE;
        this._cacheKey = '';
        this._resetScroll = true;
        this.render();
        var inp = document.getElementById('blacklist-similar-search');
        if (inp) inp.focus();
    },

    refreshIfVisible: function () {
        var modal = typeof document !== 'undefined' ? document.getElementById('blacklist-modal') : null;
        var pane = typeof document !== 'undefined' ? document.getElementById('blacklist-tab-similar') : null;
        if (!modal || modal.classList.contains('hidden') || !pane || pane.classList.contains('hidden')) return;
        // No cache reset: a blacklist change re-renders from the cached grouping (see render).
        this.render();
    },

    _ensureBound: function () {
        if (this._bound || typeof document === 'undefined') return;
        this._bound = true;
        var self = this;

        var modeBtns = document.querySelectorAll('#blacklist-similar-modes .hom-sim-mode-btn');
        for (var i = 0; i < modeBtns.length; i++) {
            modeBtns[i].addEventListener('click', function () {
                self._mode = this.getAttribute('data-sim-mode') || 'all';
                self._visibleLimit = self.PAGE_SIZE;
                self._resetScroll = true;
                self._cacheKey = '';
                self.render();
            });
        }

        var crossToggle = document.getElementById('blacklist-similar-cross');
        if (crossToggle) {
            crossToggle.checked = this._crossPluginOnly;
            crossToggle.addEventListener('change', function () {
                self._crossPluginOnly = this.checked;
                self._visibleLimit = self.PAGE_SIZE;
                self._resetScroll = true;
                self._cacheKey = '';
                self.render();
            });
        }

        var schoolSel = document.getElementById('blacklist-similar-school');
        if (schoolSel) {
            schoolSel.addEventListener('change', function () {
                self._schoolFilter = this.value || 'all';
                self._visibleLimit = self.PAGE_SIZE;
                self._resetScroll = true;
                self.render();
            });
        }

        var searchInp = document.getElementById('blacklist-similar-search');
        if (searchInp) {
            searchInp.addEventListener('input', function () {
                var v = this.value;
                if (self._searchTimer) clearTimeout(self._searchTimer);
                self._searchTimer = setTimeout(function () {
                    self._search = v;
                    self._visibleLimit = self.PAGE_SIZE;
                    self._resetScroll = true;
                    self.render();
                }, self.DEBOUNCE_MS);
            });
        }
    },

    _reasonLabel: function (reason) {
        if (reason === 'both') return this._tr('modals.blacklist.simReasonBoth', null, 'Same name & function');
        if (reason === 'exactName') return this._tr('modals.blacklist.simReasonExactName', null, 'Same name (check effects)');
        if (reason === 'function') return this._tr('modals.blacklist.simReasonFunc', null, 'Similar function');
        return this._tr('modals.blacklist.simReasonName', null, 'Similar name (check effects)');
    },

    _batchBlockTooltip: function (reason) {
        if (reason === 'nameOnly') {
            return this._tr('modals.blacklist.simBatchBlockedNameOnly', null,
                'Matched by name only (effects differ or unverified) - exclude individually.');
        }
        if (reason === 'samePlugin') {
            return this._tr('modals.blacklist.simBatchBlockedSamePlugin', null,
                'Multiple spells from the same mod are in this group - exclude individually.');
        }
        return this._tr('modals.blacklist.simBatchBlockedKeeper', null,
            'The first spell is already excluded or its plugin is disabled.');
    },

    render: function () {
        var listEl = typeof document !== 'undefined' ? document.getElementById('blacklist-similar-list') : null;
        var summaryEl = typeof document !== 'undefined' ? document.getElementById('blacklist-similar-summary') : null;
        if (!listEl) return;
        var keepScroll = this._resetScroll ? 0 : (listEl.scrollTop || 0);
        this._resetScroll = false;

        var modeBtns = document.querySelectorAll('#blacklist-similar-modes .hom-sim-mode-btn');
        for (var mi = 0; mi < modeBtns.length; mi++) {
            modeBtns[mi].classList.toggle('active', modeBtns[mi].getAttribute('data-sim-mode') === this._mode);
        }

        var spells = (typeof state !== 'undefined' && state && state.lastSpellData && state.lastSpellData.spells)
            ? state.lastSpellData.spells : [];
        if (spells.length === 0) {
            if (summaryEl) summaryEl.textContent = '';
            listEl.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('modals.whitelist.scanFirst', null, 'Scan spells first to see mod plugins')) +
                '</div>';
            return;
        }

        var bl = (typeof settings !== 'undefined' && settings.spellBlacklist) || [];
        var wl = (typeof settings !== 'undefined' && settings.pluginWhitelist) || [];
        // The pairwise grouping is cached by scan + mode + cross-plugin + the blacklisted spells it
        // includes (inclusionKey); Exclude/Restore on a tome spell only re-runs applyBatchState.
        var cacheKey = this._mode + '|' + (this._crossPluginOnly ? '1' : '0') + '|' +
            SimilarSpellsEngine.inclusionKey(spells, bl);
        if (this._cacheRef !== spells || this._cacheLen !== spells.length || this._cacheKey !== cacheKey || !this._cachedResult) {
            this._cachedResult = SimilarSpellsEngine.computeGroups(spells, {
                mode: this._mode,
                crossPluginOnly: this._crossPluginOnly,
                blacklist: bl
            });
            this._cacheRef = spells;
            this._cacheLen = spells.length;
            this._cacheKey = cacheKey;
        }

        var res = SimilarSpellsEngine.applyBatchState(this._cachedResult, {
            crossPluginOnly: this._crossPluginOnly,
            blacklist: bl,
            whitelist: wl
        });
        var term = (this._search || '').trim().toLowerCase();
        var schoolFilter = this._schoolFilter;
        var filtered = res.groups.filter(function (g) {
            if (schoolFilter !== 'all' && g.school !== schoolFilter) return false;
            if (!term) return true;
            for (var i = 0; i < g.members.length; i++) {
                var m = g.members[i];
                if ((m.spell.name || '').toLowerCase().indexOf(term) !== -1 ||
                    (m.plugin || '').toLowerCase().indexOf(term) !== -1) return true;
            }
            return false;
        });

        if (summaryEl) {
            summaryEl.textContent = this._tr('modals.blacklist.simSummary',
                { groups: filtered.length, merged: res.duplicateMergedCount },
                '{{groups}} similar groups found ({{merged}} exact duplicates already merged by scanner).');
        }

        if (filtered.length === 0) {
            listEl.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('modals.blacklist.simEmpty', null, 'No similar spell groups matched these filters.')) +
                '</div>';
            return;
        }

        var self = this;
        var shown = filtered.slice(0, this._visibleLimit);
        listEl.innerHTML = '';
        var frag = document.createDocumentFragment();

        for (var gi = 0; gi < shown.length; gi++) {
            frag.appendChild(this._buildCard(shown[gi], bl));
        }

        if (filtered.length > this._visibleLimit) {
            var moreRow = document.createElement('div');
            moreRow.className = 'hom-load-more-row';
            var moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'btn btn-secondary btn-sm';
            moreBtn.textContent = this._tr('modals.common.showMore',
                { count: filtered.length - shown.length },
                'Show more ({{count}} left)');
            moreBtn.addEventListener('click', function () {
                self._visibleLimit += self.PAGE_SIZE;
                self.render();
            });
            moreRow.appendChild(moreBtn);
            frag.appendChild(moreRow);
        }
        listEl.appendChild(frag);
        listEl.scrollTop = keepScroll;
    },

    _buildCard: function (group, bl) {
        var self = this;
        var card = document.createElement('div');
        card.className = 'hom-sim-card';

        var schoolLoc = typeof schoolText === 'function' ? schoolText(group.school) : group.school;
        var head = document.createElement('div');
        head.className = 'hom-sim-card-head';

        var titleWrap = document.createElement('div');
        titleWrap.className = 'hom-sim-card-meta';
        titleWrap.innerHTML =
            '<span class="hom-sim-school">' + this._esc(schoolLoc) + '</span>' +
            '<span class="hom-sim-badge hom-sim-badge-' + this._esc(group.reason) + '">' + this._esc(this._reasonLabel(group.reason)) + '</span>' +
            '<span class="hom-sim-count">' + group.members.length + '</span>';
        head.appendChild(titleWrap);

        var keepBtn = document.createElement('button');
        keepBtn.type = 'button';
        keepBtn.className = 'btn btn-secondary btn-sm hom-sim-keep-btn';
        keepBtn.textContent = this._tr('modals.blacklist.simKeepFirst', null, 'Keep first, exclude rest');
        if (!group.canBatch) {
            keepBtn.disabled = true;
            keepBtn.title = this._batchBlockTooltip(group.batchBlockReason);
        } else {
            // Only members whose effects match the keeper's: a name-only neighbour in a mixed
            // group may be a different spell and is left for the per-row Exclude.
            var remaining = [];
            for (var ri = 1; ri < group.members.length; ri++) {
                if (group.members[ri].funcMatchWithKeeper !== true) continue;
                var sp = group.members[ri].spell;
                if (!(typeof BlacklistByPlugin !== 'undefined' && BlacklistByPlugin.isSpellBlacklisted(sp, bl))) {
                    remaining.push(sp);
                }
            }
            if (remaining.length === 0) {
                keepBtn.disabled = true;
            } else {
                keepBtn.addEventListener('click', function () {
                    if (typeof addSpellsToBlacklistBatch === 'function') {
                        addSpellsToBlacklistBatch(remaining);
                    } else if (typeof addToBlacklist === 'function') {
                        for (var k = 0; k < remaining.length; k++) addToBlacklist(remaining[k], true);
                    }
                });
            }
        }
        head.appendChild(keepBtn);
        card.appendChild(head);

        var expanded = !!this._expandedCards[group.id];
        var limit = expanded ? group.members.length : Math.min(group.members.length, this.CARD_VISIBLE_DEFAULT);
        for (var i = 0; i < limit; i++) {
            var m = group.members[i];
            var spell = m.spell;
            var isExcl = typeof BlacklistByPlugin !== 'undefined' && BlacklistByPlugin.isSpellBlacklisted(spell, bl);
            var row = document.createElement('div');
            row.className = 'hom-sim-row' + (isExcl ? ' is-excluded' : '') + (i === 0 ? ' is-keeper' : '');

            var lvl = spell.skillLevel || spell.level || '';
            var lvlLoc = lvl && typeof levelText === 'function' ? levelText(lvl) : lvl;
            var costStr = (m.cost !== undefined && m.cost !== null && isFinite(Number(m.cost)))
                ? (Math.round(Number(m.cost)) + ' ' + this._tr('details.magicka', null, 'Magicka')) : '';
            var effSummary = m.primaryEff && m.primaryEff.name ? m.primaryEff.name : '';
            var metaParts = [m.plugin || this._tr('modals.blacklist.unknownPlugin', null, 'Unknown'), lvlLoc, costStr, effSummary].filter(Boolean);

            var info = document.createElement('div');
            info.className = 'hom-sim-row-info';
            info.innerHTML =
                '<div class="hom-sim-row-name">' + this._esc(spell.name || spell.formId) +
                    (m.tomeUnreachable ? ' <span class="hom-sim-tag-muted">' + this._esc(this._tr('modals.blacklist.simNoTomeDrop', null, 'No world tome')) + '</span>' : '') +
                '</div>' +
                '<div class="hom-sim-row-sub">' + this._esc(metaParts.join(' · ')) + '</div>';
            row.appendChild(info);

            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-sm esp-row-action-btn' + (isExcl ? ' excluded' : '');
            btn.textContent = isExcl
                ? this._tr('modals.blacklist.excludedRemoveBtn', null, 'Excluded · Remove')
                : this._tr('modals.blacklist.excludeBtn', null, 'Exclude');
            (function (spRef, exclRef, plugRef) {
                btn.addEventListener('click', function () {
                    if (exclRef) {
                        var lid = typeof getLocalFormId === 'function' ? getLocalFormId(spRef.formId) : '';
                        if (typeof removeFromBlacklist === 'function') removeFromBlacklist(plugRef, lid, spRef.formId);
                    } else if (typeof addToBlacklist === 'function') {
                        addToBlacklist(spRef, true);
                    }
                });
            })(spell, isExcl, m.plugin);
            row.appendChild(btn);
            card.appendChild(row);
        }

        if (!expanded && group.members.length > limit) {
            var expBtn = document.createElement('button');
            expBtn.type = 'button';
            expBtn.className = 'btn btn-secondary btn-sm hom-sim-expand-btn';
            expBtn.textContent = this._tr('modals.common.showMore',
                { count: group.members.length - limit },
                'Show more ({{count}} left)');
            expBtn.addEventListener('click', function () {
                self._expandedCards[group.id] = true;
                self.render();
            });
            card.appendChild(expBtn);
        }

        return card;
    }
};

if (typeof module !== 'undefined' && module.exports) module.exports = SimilarSpellsFinder;
