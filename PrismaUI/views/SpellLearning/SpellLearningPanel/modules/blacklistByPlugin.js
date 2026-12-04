/**
 * BlacklistByPlugin - plugin-first browser inside the Spell Blacklist modal.
 *
 * Lets the player search by plugin (.esp/.esm/.esl), turn off the entire plugin
 * (wired to settings.pluginWhitelist), or toggle individual candidate spells from
 * that plugin onto settings.spellBlacklist without leaving the list.
 *
 * Renders at most PAGE_SIZE spell rows at a time with a "Show more" button and
 * debounces search input to keep Ultralight's CPU renderer smooth on large mods.
 *
 * Depends on: state.js (state, settings), constants.js (foldPluginName),
 *   proceduralTreeBuilder.js (isTaughtByTome, spellPluginName),
 *   uiHelpers.js (getLocalFormId, escapeHtml, schoolText, levelText, updatePrimedCount),
 *   settingsPanel.js (addToBlacklist, removeFromBlacklist, updateWhitelistEntry, autoSaveSettings),
 *   i18n.js (tOr, setI18n), scanStage.js (ScanStage)
 */

var BlacklistByPlugin = {

    PAGE_SIZE: 40,
    DEBOUNCE_MS: 100,

    SCHOOL_ORDER: {
        Destruction: 0,
        Restoration: 1,
        Alteration: 2,
        Conjuration: 3,
        Illusion: 4
    },

    SCHOOL_COLORS: {
        Destruction: 'var(--destruction)',
        Restoration: 'var(--restoration)',
        Alteration: 'var(--alteration)',
        Conjuration: 'var(--conjuration)',
        Illusion: 'var(--illusion)'
    },

    TIER_ORDER: {
        novice: 0,
        apprentice: 1,
        adept: 2,
        expert: 3,
        master: 4
    },

    _activeTab: 'spell',
    _selectedPlugin: '',
    _pluginSearch: '',
    _spellSearch: '',
    _visibleLimit: 40,
    _bound: false,
    _pluginSearchTimer: null,
    _spellSearchTimer: null,

    _fold: function(name) {
        if (typeof foldPluginName === 'function') return foldPluginName(name || '');
        return String(name || '').toLowerCase();
    },

    _pluginOf: function(spell) {
        if (!spell) return '';
        if (typeof spellPluginName === 'function') return spellPluginName(spell);
        if (spell.persistentId && spell.persistentId.indexOf('|') !== -1) {
            return spell.persistentId.split('|')[0];
        }
        return spell.plugin || spell.source || '';
    },

    _localIdOf: function(formId) {
        if (!formId) return '';
        if (typeof getLocalFormId === 'function') return getLocalFormId(formId);
        return String(formId).toLowerCase();
    },

    _tr: function(key, params, fallback) {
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

    _esc: function(str) {
        if (typeof escapeHtml === 'function') return escapeHtml(str);
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },

    _tierRank: function(spell) {
        var raw = String((spell && (spell.skillLevel || spell.level)) || '').toLowerCase();
        return Object.prototype.hasOwnProperty.call(this.TIER_ORDER, raw) ? this.TIER_ORDER[raw] : 99;
    },

    _schoolRank: function(school) {
        return Object.prototype.hasOwnProperty.call(this.SCHOOL_ORDER, school) ? this.SCHOOL_ORDER[school] : 99;
    },

    /** Whether a scanned spell is currently in settings.spellBlacklist. */
    isSpellBlacklisted: function(spell, blacklist) {
        var list = blacklist || (typeof settings !== 'undefined' && settings.spellBlacklist) || [];
        if (!spell || list.length === 0) return false;
        var formId = spell.formId || spell.id || '';
        var plugin = this._pluginOf(spell);
        var folded = plugin ? this._fold(plugin) : '';
        var localId = formId ? this._localIdOf(formId) : '';
        for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (!e) continue;
            if (e.plugin && e.localFormId && folded && localId) {
                if (this._fold(e.plugin) === folded && String(e.localFormId).toLowerCase() === localId) {
                    return true;
                }
            } else if (e.formId && e.formId === formId) {
                return true;
            }
        }
        return false;
    },

    /** Whether a plugin is explicitly disabled in settings.pluginWhitelist. */
    isPluginDisabled: function(plugin, whitelist) {
        var list = whitelist || (typeof settings !== 'undefined' && settings.pluginWhitelist) || [];
        var target = this._fold(plugin);
        if (!target) return false;
        for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (e && e.plugin && e.enabled === false) {
                if (this._fold(e.plugin) === target || String(e.plugin).toLowerCase() === String(plugin).toLowerCase()) {
                    return true;
                }
            }
        }
        return false;
    },

    /** Build O(1) lookup tables for blacklist matching inside buildPluginIndex. */
    _buildBlacklistLookup: function(blacklist) {
        var list = blacklist || [];
        var keys = {};
        var formIds = {};
        for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (!e) continue;
            if (e.plugin && e.localFormId) {
                keys[this._fold(e.plugin) + ':' + String(e.localFormId).toLowerCase()] = true;
            } else if (e.formId) {
                formIds[e.formId] = true;
            }
        }
        return { keys: keys, formIds: formIds };
    },

    _isInLookup: function(spell, lookup) {
        if (!spell || !lookup) return false;
        var formId = spell.formId || spell.id || '';
        var plugin = this._pluginOf(spell);
        if (plugin && formId && lookup.keys[this._fold(plugin) + ':' + this._localIdOf(formId)]) {
            return true;
        }
        return !!(formId && lookup.formIds[formId]);
    },

    /**
     * Group candidate (+ already blacklisted) scanned spells by plugin.
     * Pure helper: safe to call in node tests without a DOM.
     */
    buildPluginIndex: function(spells, blacklist, whitelist) {
        var self = this;
        var all = Array.isArray(spells) ? spells : [];
        var blLookup = this._buildBlacklistLookup(blacklist);
        var wl = whitelist || [];
        var byFold = {};
        var order = [];

        for (var i = 0; i < all.length; i++) {
            var spell = all[i];
            if (!spell) continue;
            var isBl = self._isInLookup(spell, blLookup);
            var isCandidate = (typeof isTaughtByTome === 'function') ? isTaughtByTome(spell) : true;
            if (!isCandidate && !isBl) continue;

            var plugin = self._pluginOf(spell);
            if (!plugin) continue;
            var key = self._fold(plugin);
            if (!byFold[key]) {
                byFold[key] = {
                    plugin: plugin,
                    foldKey: key,
                    spells: [],
                    totalCount: 0,
                    excludedCount: 0,
                    disabled: self.isPluginDisabled(plugin, wl)
                };
                order.push(byFold[key]);
            }
            var group = byFold[key];
            group.spells.push(spell);
            group.totalCount++;
            if (isBl) group.excludedCount++;
        }

        order.sort(function(a, b) {
            return a.plugin.toLowerCase().localeCompare(b.plugin.toLowerCase());
        });

        for (var g = 0; g < order.length; g++) {
            order[g].spells.sort(function(a, b) {
                var aBl = self._isInLookup(a, blLookup) ? 0 : 1;
                var bBl = self._isInLookup(b, blLookup) ? 0 : 1;
                if (aBl !== bBl) return aBl - bBl;
                var aSch = self._schoolRank(a.school || 'Unknown');
                var bSch = self._schoolRank(b.school || 'Unknown');
                if (aSch !== bSch) return aSch - bSch;
                var aTier = self._tierRank(a);
                var bTier = self._tierRank(b);
                if (aTier !== bTier) return aTier - bTier;
                return (a.name || '').localeCompare(b.name || '');
            });
        }

        return order;
    },

    /** Filter plugin groups by ESP name query. */
    filterPlugins: function(groups, query) {
        var term = String(query || '').toLowerCase().trim();
        if (!term) return groups;
        return groups.filter(function(g) {
            return g.plugin.toLowerCase().indexOf(term) !== -1;
        });
    },

    /** Filter spells inside the chosen plugin by name, school, tier, or formId. */
    filterPluginSpells: function(spells, query) {
        var term = String(query || '').toLowerCase().trim();
        if (!term) return spells;
        return spells.filter(function(s) {
            var name = (s.name || '').toLowerCase();
            var school = (s.school || '').toLowerCase();
            var schoolLoc = (typeof schoolText === 'function' ? schoolText(s.school) : '').toLowerCase();
            var tier = String(s.skillLevel || s.level || '').toLowerCase();
            var tierLoc = (typeof levelText === 'function' ? levelText(s.skillLevel || s.level) : '').toLowerCase();
            var fid = (s.formId || '').toLowerCase();
            return name.indexOf(term) !== -1 || school.indexOf(term) !== -1 ||
                schoolLoc.indexOf(term) !== -1 || tier.indexOf(term) !== -1 ||
                tierLoc.indexOf(term) !== -1 || fid.indexOf(term) !== -1;
        });
    },

    // =========================================================================
    // MODAL TAB & UI
    // =========================================================================

    clearTimers: function() {
        if (this._pluginSearchTimer) { clearTimeout(this._pluginSearchTimer); this._pluginSearchTimer = null; }
        if (this._spellSearchTimer) { clearTimeout(this._spellSearchTimer); this._spellSearchTimer = null; }
    },

    openTab: function(tab, preselectPlugin) {
        this._ensureBound();
        this.clearTimers();
        if (typeof SimilarSpellsFinder !== 'undefined' && SimilarSpellsFinder.clearTimers) SimilarSpellsFinder.clearTimers();
        this._activeTab = (tab === 'plugin' || tab === 'similar') ? tab : 'spell';
        this._requestedPlugin = '';

        var spellPane = document.getElementById('blacklist-tab-spell');
        var pluginPane = document.getElementById('blacklist-tab-plugin');
        var similarPane = document.getElementById('blacklist-tab-similar');
        var btnSpell = document.getElementById('blacklist-tab-btn-spell');
        var btnPlugin = document.getElementById('blacklist-tab-btn-plugin');
        var btnSimilar = document.getElementById('blacklist-tab-btn-similar');
        var modalContent = document.querySelector('#blacklist-modal .blacklist-modal');

        var isSpell = this._activeTab === 'spell';
        var isPlugin = this._activeTab === 'plugin';
        var isSimilar = this._activeTab === 'similar';
        if (spellPane) spellPane.classList.toggle('hidden', !isSpell);
        if (pluginPane) pluginPane.classList.toggle('hidden', !isPlugin);
        if (similarPane) similarPane.classList.toggle('hidden', !isSimilar);
        if (btnSpell) {
            btnSpell.classList.toggle('active', isSpell);
            btnSpell.setAttribute('aria-selected', isSpell ? 'true' : 'false');
        }
        if (btnPlugin) {
            btnPlugin.classList.toggle('active', isPlugin);
            btnPlugin.setAttribute('aria-selected', isPlugin ? 'true' : 'false');
        }
        if (btnSimilar) {
            btnSimilar.classList.toggle('active', isSimilar);
            btnSimilar.setAttribute('aria-selected', isSimilar ? 'true' : 'false');
        }
        if (modalContent) modalContent.classList.toggle('blacklist-modal-wide', isPlugin || isSimilar);

        if (isPlugin) {
            this._visibleLimit = this.PAGE_SIZE;
            this._spellSearch = '';
            var spellInput = document.getElementById('blacklist-esp-spell-search');
            if (spellInput) spellInput.value = '';
            if (typeof preselectPlugin === 'string' && preselectPlugin) {
                this._selectedPlugin = preselectPlugin;
                this._requestedPlugin = preselectPlugin;
                this._pluginSearch = '';
                var espInput = document.getElementById('blacklist-esp-search');
                if (espInput) espInput.value = '';
            }
            this.render();
            var focusTarget = document.getElementById('blacklist-esp-search');
            if (focusTarget && !preselectPlugin) focusTarget.focus();
        } else if (isSimilar) {
            if (typeof SimilarSpellsFinder !== 'undefined') SimilarSpellsFinder.onTabActivated();
        } else if (typeof renderBlacklistEntries === 'function') {
            renderBlacklistEntries();
        }
    },

    refreshIfVisible: function() {
        var modal = document.getElementById('blacklist-modal');
        if (!modal || modal.classList.contains('hidden')) return;
        if (this._activeTab === 'plugin') this.render();
    },

    _ensureBound: function() {
        if (this._bound) return;
        this._bound = true;
        var self = this;

        var btnSpell = document.getElementById('blacklist-tab-btn-spell');
        var btnPlugin = document.getElementById('blacklist-tab-btn-plugin');
        var btnSimilar = document.getElementById('blacklist-tab-btn-similar');
        if (btnSpell) btnSpell.addEventListener('click', function() { self.openTab('spell'); });
        if (btnPlugin) btnPlugin.addEventListener('click', function() { self.openTab('plugin'); });
        if (btnSimilar) btnSimilar.addEventListener('click', function() { self.openTab('similar'); });

        var espInput = document.getElementById('blacklist-esp-search');
        if (espInput) {
            espInput.addEventListener('input', function() {
                var val = this.value;
                if (self._pluginSearchTimer) clearTimeout(self._pluginSearchTimer);
                self._pluginSearchTimer = setTimeout(function() {
                    self._pluginSearch = val;
                    self.render();
                }, self.DEBOUNCE_MS);
            });
        }

        var spellInput = document.getElementById('blacklist-esp-spell-search');
        if (spellInput) {
            spellInput.addEventListener('input', function() {
                var val = this.value;
                if (self._spellSearchTimer) clearTimeout(self._spellSearchTimer);
                self._spellSearchTimer = setTimeout(function() {
                    self._spellSearch = val;
                    self._visibleLimit = self.PAGE_SIZE;
                    self._renderRightPane(self._lastGroups || []);
                }, self.DEBOUNCE_MS);
            });
        }
    },

    render: function() {
        var spells = (typeof state !== 'undefined' && state && state.lastSpellData && state.lastSpellData.spells)
            ? state.lastSpellData.spells : [];
        var bl = (typeof settings !== 'undefined' && settings.spellBlacklist) || [];
        var wl = (typeof settings !== 'undefined' && settings.pluginWhitelist) || [];

        var allGroups = this.buildPluginIndex(spells, bl, wl);
        if (typeof migrateLoweredWhitelist === 'function' && settings && settings.pluginWhitelist && allGroups.length > 0) {
            migrateLoweredWhitelist(settings.pluginWhitelist, allGroups.map(function(g) { return g.plugin; }));
        }
        this._lastGroups = allGroups;
        var filteredGroups = this.filterPlugins(allGroups, this._pluginSearch);

        // If a specific plugin was requested from the Whitelist modal and has no tree candidates,
        // keep it targeted so we show an explicit empty state instead of silently opening another ESP.
        var selectedGroup = this._findGroup(filteredGroups, this._selectedPlugin);
        var missingRequested = !!(this._requestedPlugin && !this._findGroup(allGroups, this._requestedPlugin));
        if (!selectedGroup && !missingRequested && filteredGroups.length > 0) {
            selectedGroup = filteredGroups[0];
            this._selectedPlugin = selectedGroup.plugin;
            this._visibleLimit = this.PAGE_SIZE;
        }

        // An exclude/restore redraws both lists: they stay where the player had scrolled
        // (the spell list only while the same plugin is shown)
        var leftEl = document.getElementById('blacklist-esp-list');
        var rightEl = document.getElementById('blacklist-esp-spells');
        var leftTop = leftEl ? leftEl.scrollTop : 0;
        var rightTop = rightEl ? rightEl.scrollTop : 0;
        var samePlugin = this._fold(this._selectedPlugin) === this._lastRenderedPlugin;

        this._renderLeftPane(filteredGroups, allGroups.length === 0);
        this._renderRightPane(allGroups);

        if (leftEl && leftTop) leftEl.scrollTop = leftTop;
        if (rightEl && rightTop && samePlugin) rightEl.scrollTop = rightTop;
    },

    /** The plugin whose spells the right pane last showed (folded), for keeping its scroll */
    _lastRenderedPlugin: null,

    _findGroup: function(groups, pluginName) {
        if (!pluginName) return null;
        var target = this._fold(pluginName);
        for (var i = 0; i < groups.length; i++) {
            if (groups[i].foldKey === target) return groups[i];
        }
        return null;
    },

    _renderLeftPane: function(groups, noScan) {
        var listEl = document.getElementById('blacklist-esp-list');
        if (!listEl) return;

        if (noScan) {
            listEl.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('modals.whitelist.scanFirst', null, 'Scan spells first to see mod plugins')) +
                '</div>';
            return;
        }

        if (groups.length === 0) {
            listEl.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('modals.blacklist.noMatchingPlugins', null, 'No matching plugins')) +
                '</div>';
            return;
        }

        var self = this;
        var selectedFold = this._fold(this._selectedPlugin);
        var frag = document.createDocumentFragment();

        for (var i = 0; i < groups.length; i++) {
            (function(g) {
                var row = document.createElement('div');
                row.className = 'esp-browser-row' + (g.foldKey === selectedFold ? ' active' : '');
                row.dataset.plugin = g.plugin;

                var metaText = self._tr('modals.blacklist.pluginRowMeta',
                    { total: g.totalCount, excluded: g.excludedCount },
                    '{{total}} spells · {{excluded}} excluded');
                var badgeClass = 'esp-browser-badge';
                var badgeText = self._tr('modals.blacklist.pluginIncluded', null, 'Included');
                if (g.disabled) {
                    badgeClass += ' off';
                    badgeText = self._tr('modals.blacklist.pluginAllExcluded', null, 'All excluded');
                } else if (g.excludedCount > 0) {
                    badgeClass += ' partial';
                    badgeText = self._tr('modals.blacklist.pluginPartialExcluded',
                        { count: g.excludedCount }, '{{count}} excluded');
                }

                row.innerHTML =
                    '<div class="esp-browser-main">' +
                        '<div class="esp-browser-name">' + self._esc(g.plugin) + '</div>' +
                        '<div class="esp-browser-meta">' + self._esc(metaText) + '</div>' +
                    '</div>' +
                    '<span class="' + badgeClass + '">' + self._esc(badgeText) + '</span>';

                row.addEventListener('click', function() {
                    self.clearTimers();
                    self._requestedPlugin = '';
                    self._selectedPlugin = g.plugin;
                    self._visibleLimit = self.PAGE_SIZE;
                    self._spellSearch = '';
                    var spellInput = document.getElementById('blacklist-esp-spell-search');
                    if (spellInput) spellInput.value = '';
                    // Update active row highlight in place without rebuilding the plugin index or resetting scroll
                    var prev = listEl.querySelector('.esp-browser-row.active');
                    if (prev) prev.classList.remove('active');
                    row.classList.add('active');
                    self._renderRightPane(self._lastGroups || []);
                });

                frag.appendChild(row);
            })(groups[i]);
        }

        listEl.innerHTML = '';
        listEl.appendChild(frag);
    },

    _renderRightPane: function(allGroups) {
        var headerEl = document.getElementById('blacklist-esp-header');
        var listEl = document.getElementById('blacklist-esp-spells');
        var spellInput = document.getElementById('blacklist-esp-spell-search');
        if (!headerEl || !listEl) return;
        this._lastRenderedPlugin = this._fold(this._selectedPlugin);

        var group = this._findGroup(allGroups, this._selectedPlugin);
        if (!group) {
            if (this._requestedPlugin) {
                headerEl.innerHTML =
                    '<div class="esp-detail-title">' +
                        '<div class="esp-detail-name">' + this._esc(this._requestedPlugin) + '</div>' +
                        '<div class="esp-detail-sub">' + this._esc(this._tr('modals.blacklist.pluginDetailMeta', { total: 0, excluded: 0 }, '0 candidate spells · 0 excluded')) + '</div>' +
                    '</div>';
                listEl.innerHTML = '<div class="blacklist-empty">' +
                    this._esc(this._tr('search.noMatchingSpells', null, 'No matching spells')) +
                    '</div>';
            } else {
                headerEl.innerHTML = '';
                listEl.innerHTML = '<div class="blacklist-empty">' +
                    this._esc(this._tr('modals.blacklist.selectPluginPrompt', null, 'Select a plugin on the left')) +
                    '</div>';
            }
            if (spellInput) spellInput.disabled = true;
            return;
        }

        if (spellInput) {
            spellInput.disabled = false;
            spellInput.placeholder = this._tr('modals.blacklist.searchInPluginPlaceholder',
                { plugin: group.plugin }, 'Search spells in {{plugin}}...');
        }

        var self = this;
        var subText = group.disabled
            ? this._tr('modals.blacklist.pluginDisabledNote', { total: group.totalCount },
                'Entire plugin excluded ({{total}} spells skipped)')
            : this._tr('modals.blacklist.pluginDetailMeta', { total: group.totalCount, excluded: group.excludedCount },
                '{{total}} candidate spells · {{excluded}} excluded');
        var toggleLabel = group.disabled
            ? this._tr('modals.blacklist.includeEntirePlugin', null, 'Include this plugin')
            : this._tr('modals.blacklist.excludeEntirePlugin', null, 'Exclude entire plugin');

        headerEl.innerHTML =
            '<div class="esp-detail-title">' +
                '<div class="esp-detail-name">' + this._esc(group.plugin) + '</div>' +
                '<div class="esp-detail-sub">' + this._esc(subText) + '</div>' +
            '</div>' +
            '<button type="button" class="btn esp-toggle-all-btn' + (group.disabled ? ' is-disabled' : '') + '">' +
                this._esc(toggleLabel) +
            '</button>';

        var toggleBtn = headerEl.querySelector('.esp-toggle-all-btn');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', function() {
                self._toggleEntirePlugin(group.plugin, !group.disabled);
            });
        }

        var filtered = this.filterPluginSpells(group.spells, this._spellSearch);
        if (filtered.length === 0) {
            listEl.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('search.noMatchingSpells', null, 'No matching spells')) +
                '</div>';
            return;
        }

        var bl = (typeof settings !== 'undefined' && settings.spellBlacklist) || [];
        var blLookup = this._buildBlacklistLookup(bl);
        var shown = filtered.slice(0, this._visibleLimit);
        var frag = document.createDocumentFragment();

        for (var i = 0; i < shown.length; i++) {
            (function(spell) {
                var excluded = self._isInLookup(spell, blLookup);
                var row = document.createElement('div');
                row.className = 'esp-spell-row' + (excluded ? ' excluded' : '');

                var dotColor = self.SCHOOL_COLORS[spell.school] || 'var(--text-muted)';
                var schLabel = typeof schoolText === 'function' ? schoolText(spell.school) : (spell.school || '');
                var lvlLabel = typeof levelText === 'function' ? levelText(spell.skillLevel || spell.level) : (spell.skillLevel || spell.level || '');
                var parts = [];
                if (schLabel) parts.push(schLabel);
                if (lvlLabel) parts.push(lvlLabel);
                parts.push(group.plugin);

                var btnLabel = excluded
                    ? self._tr('modals.blacklist.excludedRemoveBtn', null, 'Excluded · Remove')
                    : self._tr('modals.blacklist.excludeBtn', null, 'Exclude');

                row.innerHTML =
                    '<div class="esp-spell-left">' +
                        '<span class="hom-school-dot" style="background:' + dotColor + '"></span>' +
                        '<div class="esp-spell-info">' +
                            '<div class="esp-spell-name">' + self._esc(spell.name || spell.formId) + '</div>' +
                            '<div class="esp-spell-sub">' + self._esc(parts.join(' · ')) + '</div>' +
                        '</div>' +
                    '</div>' +
                    '<button type="button" class="btn esp-row-action-btn' + (excluded ? ' excluded' : '') + '">' +
                        self._esc(btnLabel) +
                    '</button>';

                var btn = row.querySelector('.esp-row-action-btn');
                if (btn) {
                    btn.addEventListener('click', function() {
                        self._toggleSpell(spell, excluded);
                    });
                }

                frag.appendChild(row);
            })(shown[i]);
        }

        var remaining = filtered.length - shown.length;
        if (remaining > 0) {
            var moreWrap = document.createElement('div');
            moreWrap.className = 'hom-load-more-row';
            var moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'btn btn-secondary hom-load-more-btn';
            moreBtn.textContent = this._tr('modals.common.showMore', { count: remaining }, 'Show more ({{count}} left)');
            moreBtn.addEventListener('click', function() {
                self._visibleLimit += self.PAGE_SIZE;
                self._renderRightPane(self._lastGroups || []);
            });
            moreWrap.appendChild(moreBtn);
            frag.appendChild(moreWrap);
        }

        listEl.innerHTML = '';
        listEl.appendChild(frag);
    },

    _toggleSpell: function(spell, currentlyExcluded) {
        var handled = false;
        if (currentlyExcluded) {
            var plugin = this._pluginOf(spell);
            var localId = this._localIdOf(spell.formId);
            if (typeof removeFromBlacklist === 'function') {
                removeFromBlacklist(plugin, localId, spell.formId);
                handled = true;
            }
        } else {
            if (typeof addToBlacklist === 'function') {
                addToBlacklist(spell, true);
                handled = true;
            }
        }
        // addToBlacklist/removeFromBlacklist already call refreshIfVisible + updatePrimedCount
        if (!handled) {
            if (typeof updatePrimedCount === 'function') updatePrimedCount();
            this.render();
        }
    },

    _toggleEntirePlugin: function(plugin, excludeNow) {
        if (typeof updateWhitelistEntry === 'function') {
            updateWhitelistEntry(plugin, !excludeNow);
        }
        if (typeof autoSaveSettings === 'function') autoSaveSettings();
        if (typeof updatePrimedCount === 'function') updatePrimedCount();
        this.render();
    }
};

if (typeof window !== 'undefined') window.BlacklistByPlugin = BlacklistByPlugin;
if (typeof global !== 'undefined') global.BlacklistByPlugin = BlacklistByPlugin;
