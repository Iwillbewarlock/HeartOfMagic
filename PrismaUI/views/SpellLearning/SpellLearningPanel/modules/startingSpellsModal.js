/**
 * StartingSpellsModal - per-school starting spell (root) picker accessible from
 * both Easy and Complex modes on the Scan tab.
 *
 * Defaults to showing Novice spells per school (with automatic fallback to all
 * tiers if a school has no Novice spells, and a toggle to view all tiers).
 * Reads and writes the same settings.selectedRoots["School:0"] map that
 * TreePreview and C++ TreeBuilder::Internal::PickRoot use.
 *
 * Depends on: state.js (state, settings), proceduralTreeBuilder.js (spellPluginName),
 *   uiHelpers.js (getPrimedSpells, getPrimedSpellsForSchool, getLocalFormId,
 *     findScanSpellForEntry, scanFormIdForEntry, escapeHtml, schoolText, levelText),
 *   settingsPanel.js (autoSaveSettings), treePreview.js (TreePreview),
 *   scanStage.js (ScanStage), i18n.js (tOr)
 */

var StartingSpellsModal = {

    STANDARD_SCHOOLS: ['Destruction', 'Restoration', 'Alteration', 'Conjuration', 'Illusion'],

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

    PAGE_SIZE: 40,
    DEBOUNCE_MS: 100,

    _activeSchool: '',
    _noviceOnly: true,
    _search: '',
    _visibleLimit: 40,
    _bound: false,
    _searchTimer: null,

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

    _pluginOf: function(spell) {
        if (!spell) return '';
        if (typeof spellPluginName === 'function') return spellPluginName(spell);
        if (spell.persistentId && spell.persistentId.indexOf('|') !== -1) {
            return spell.persistentId.split('|')[0];
        }
        return spell.plugin || spell.source || '';
    },

    _tierKey: function(spell) {
        return String((spell && (spell.skillLevel || spell.level)) || '').toLowerCase();
    },

    _tierRank: function(spell) {
        var key = this._tierKey(spell);
        return Object.prototype.hasOwnProperty.call(this.TIER_ORDER, key) ? this.TIER_ORDER[key] : 99;
    },

    /**
     * Resolve a saved root entry against the primed (buildable) spell set when a scan exists.
     * Returns the matching primed spell object, null when the spell is missing or filtered out
     * (blacklisted / plugin disabled), or entry itself when no scan has run yet.
     */
    _resolvePrimedRoot: function(entry, primedSpells) {
        if (!entry) return null;
        if (!primedSpells) {
            return typeof findScanSpellForEntry === 'function' ? findScanSpellForEntry(entry) : entry;
        }
        var targetPlug = entry.plugin ? (typeof foldPluginName === 'function' ? foldPluginName(entry.plugin) : entry.plugin.toLowerCase()) : '';
        var targetLocal = entry.localFormId ? String(entry.localFormId).toLowerCase() : '';
        for (var i = 0; i < primedSpells.length; i++) {
            var s = primedSpells[i];
            if (!s) continue;
            if (targetPlug && targetLocal) {
                var spPlug = this._pluginOf(s);
                var spFold = spPlug ? (typeof foldPluginName === 'function' ? foldPluginName(spPlug) : spPlug.toLowerCase()) : '';
                var spLocal = typeof getLocalFormId === 'function' ? getLocalFormId(s.formId) : '';
                if (spFold === targetPlug && spLocal === targetLocal) return s;
            } else if (entry.formId && s.formId === entry.formId) {
                return s;
            }
        }
        return null;
    },

    /** Read the primary root entry for a school (lowest rootIndex, matching _flattenSelectedRoots). */
    getRootEntry: function(school, selectedRoots) {
        var roots = selectedRoots || (typeof settings !== 'undefined' && settings && settings.selectedRoots) || {};
        if (roots[school + ':0']) return roots[school + ':0'];
        if (roots[school]) return roots[school];
        var best = null;
        var bestIdx = Infinity;
        var keys = Object.keys(roots);
        for (var i = 0; i < keys.length; i++) {
            var key = keys[i];
            var entry = roots[key];
            if (!entry) continue;
            var parts = key.split(':');
            var sch = entry.school || parts[0];
            if (sch !== school) continue;
            var idx = entry.rootIndex !== undefined ? entry.rootIndex : (parts.length > 1 ? parseInt(parts[1], 10) || 0 : 0);
            if (idx < bestIdx) {
                bestIdx = idx;
                best = entry;
            }
        }
        return best;
    },

    /**
     * Count how many schools currently have an active fixed root in the buildable spell pool.
     * Pure helper used by ScanStage.refresh() to label the Scan tab link.
     */
    countFixedRoots: function(selectedRoots, hasScan) {
        var roots = selectedRoots || {};
        var primed = (hasScan && typeof getPrimedSpells === 'function') ? getPrimedSpells() : null;
        var schoolsSeen = {};
        var keys = Object.keys(roots);
        for (var i = 0; i < keys.length; i++) {
            var entry = roots[keys[i]];
            if (!entry) continue;
            var school = entry.school || keys[i].split(':')[0];
            if (schoolsSeen[school]) continue;
            var primary = this.getRootEntry(school, roots);
            if (!primary) continue;
            if (hasScan && this._resolvePrimedRoot(primary, primed) === null) continue;
            schoolsSeen[school] = true;
        }
        return Object.keys(schoolsSeen).length;
    },

    /** Ordered list of schools present in the primed spell set (5 standard schools first). */
    schoolsFromSpells: function(primedSpells) {
        var present = {};
        var list = Array.isArray(primedSpells) ? primedSpells : [];
        for (var i = 0; i < list.length; i++) {
            var sch = (list[i] && list[i].school) ? list[i].school : 'Unknown';
            present[sch] = true;
        }
        var out = [];
        for (var s = 0; s < this.STANDARD_SCHOOLS.length; s++) {
            if (present[this.STANDARD_SCHOOLS[s]]) {
                out.push(this.STANDARD_SCHOOLS[s]);
                delete present[this.STANDARD_SCHOOLS[s]];
            }
        }
        var extras = Object.keys(present).sort(function(a, b) { return a.localeCompare(b); });
        for (var e = 0; e < extras.length; e++) out.push(extras[e]);
        return out;
    },

    /**
     * Filter and sort a school's primed spells for root selection.
     * Defaults to Novice-only; falls back to all tiers when a school has zero Novice spells.
     */
    filterSpells: function(schoolSpells, opts) {
        var self = this;
        var all = Array.isArray(schoolSpells) ? schoolSpells : [];
        var noviceOnly = !opts || opts.noviceOnly !== false;
        var term = String((opts && opts.search) || '').toLowerCase().trim();

        var noviceSpells = [];
        for (var i = 0; i < all.length; i++) {
            if (self._tierKey(all[i]) === 'novice') noviceSpells.push(all[i]);
        }

        var autoFallback = noviceOnly && noviceSpells.length === 0;
        var pool = (noviceOnly && !autoFallback) ? noviceSpells : all.slice();

        if (term) {
            pool = pool.filter(function(spell) {
                var name = (spell.name || '').toLowerCase();
                var fid = (spell.formId || '').toLowerCase();
                var tier = self._tierKey(spell);
                var tierLoc = (typeof levelText === 'function' ? levelText(spell.skillLevel || spell.level) : '').toLowerCase();
                var plugin = self._pluginOf(spell).toLowerCase();
                return name.indexOf(term) !== -1 || fid.indexOf(term) !== -1 ||
                    tier.indexOf(term) !== -1 || tierLoc.indexOf(term) !== -1 ||
                    plugin.indexOf(term) !== -1;
            });
        }

        pool.sort(function(a, b) {
            var rankDiff = self._tierRank(a) - self._tierRank(b);
            if (rankDiff !== 0) return rankDiff;
            return (a.name || '').localeCompare(b.name || '');
        });

        return {
            spells: pool,
            noviceCount: noviceSpells.length,
            totalCount: all.length,
            autoFallback: autoFallback,
            effectiveNoviceOnly: noviceOnly && !autoFallback
        };
    },

    // =========================================================================
    // MODAL LIFECYCLE & UI
    // =========================================================================

    _clearSearchTimer: function() {
        if (this._searchTimer) {
            clearTimeout(this._searchTimer);
            this._searchTimer = null;
        }
    },

    show: function(initialSchool) {
        var modal = document.getElementById('starting-spells-modal');
        if (!modal) return;

        this._ensureBound();
        this._clearSearchTimer();
        this._noviceOnly = true;
        this._search = '';
        this._visibleLimit = this.PAGE_SIZE;

        var searchInput = document.getElementById('roots-spell-search');
        if (searchInput) searchInput.value = '';

        var primed = typeof getPrimedSpells === 'function' ? getPrimedSpells() : [];
        var schools = this.schoolsFromSpells(primed);
        if (initialSchool && schools.indexOf(initialSchool) !== -1) {
            this._activeSchool = initialSchool;
        } else if (schools.indexOf(this._activeSchool) === -1) {
            this._activeSchool = schools.length > 0 ? schools[0] : '';
        }

        modal.classList.remove('hidden');
        this.render();
        if (searchInput) searchInput.focus();
    },

    hide: function() {
        this._clearSearchTimer();
        var modal = document.getElementById('starting-spells-modal');
        if (modal) modal.classList.add('hidden');
        if (typeof autoSaveSettings === 'function') autoSaveSettings();
        if (typeof ScanStage !== 'undefined') ScanStage.refresh();
    },

    _ensureBound: function() {
        if (this._bound) return;
        this._bound = true;
        var self = this;

        var modal = document.getElementById('starting-spells-modal');
        var closeBtn = document.getElementById('starting-spells-modal-close');
        var doneBtn = document.getElementById('roots-done');
        var clearBtn = document.getElementById('roots-clear-school');
        var noviceBtn = document.getElementById('roots-novice-toggle');
        var searchInput = document.getElementById('roots-spell-search');
        var backdrop = modal ? modal.querySelector('.modal-backdrop') : null;

        if (closeBtn) closeBtn.addEventListener('click', function() { self.hide(); });
        if (doneBtn) doneBtn.addEventListener('click', function() { self.hide(); });
        if (backdrop) backdrop.addEventListener('click', function() { self.hide(); });

        if (clearBtn) {
            clearBtn.addEventListener('click', function() {
                if (self._activeSchool) self.clearSchool(self._activeSchool);
            });
        }

        if (noviceBtn) {
            noviceBtn.addEventListener('click', function() {
                self._noviceOnly = !self._noviceOnly;
                self._visibleLimit = self.PAGE_SIZE;
                self.render();
            });
        }

        if (searchInput) {
            searchInput.addEventListener('input', function() {
                var val = this.value;
                if (self._searchTimer) clearTimeout(self._searchTimer);
                self._searchTimer = setTimeout(function() {
                    self._search = val;
                    self._visibleLimit = self.PAGE_SIZE;
                    self._renderSpells();
                }, self.DEBOUNCE_MS);
            });
        }
    },

    render: function() {
        var primed = typeof getPrimedSpells === 'function' ? getPrimedSpells() : [];
        var schools = this.schoolsFromSpells(primed);
        if (schools.length > 0 && schools.indexOf(this._activeSchool) === -1) {
            this._activeSchool = schools[0];
        }
        this._renderSchools(schools);
        this._renderSpells();
    },

    _renderSchools: function(schools) {
        var container = document.getElementById('roots-school-list');
        if (!container) return;

        if (schools.length === 0) {
            container.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('modals.whitelist.scanFirst', null, 'Scan spells first to see spells')) +
                '</div>';
            return;
        }

        var self = this;
        var primed = typeof getPrimedSpells === 'function' ? getPrimedSpells() : null;
        var frag = document.createDocumentFragment();
        for (var i = 0; i < schools.length; i++) {
            (function(school) {
                var item = document.createElement('div');
                item.className = 'roots-school-item' + (school === self._activeSchool ? ' active' : '');
                item.dataset.school = school;

                var entry = self.getRootEntry(school);
                var currentSpell = self._resolvePrimedRoot(entry, primed);
                var isFixed = !!(entry && currentSpell !== null);
                var rootLabel = isFixed
                    ? self._tr('modals.startingSpells.fixedLabel',
                        { name: (currentSpell && currentSpell.name) || entry.name || entry.formId },
                        '{{name}} (fixed)')
                    : self._tr('modals.startingSpells.autoLabel', null, 'Auto');

                var dotColor = self.SCHOOL_COLORS[school] || 'var(--text-muted)';
                var schName = typeof schoolText === 'function' ? schoolText(school) : school;

                item.innerHTML =
                    '<span class="hom-school-dot" style="background:' + dotColor + '"></span>' +
                    '<div class="roots-school-text">' +
                        '<div class="roots-school-name">' + self._esc(schName) + '</div>' +
                        '<div class="roots-school-root' + (isFixed ? ' fixed' : '') + '">' + self._esc(rootLabel) + '</div>' +
                    '</div>';

                item.addEventListener('click', function() {
                    self._clearSearchTimer();
                    self._activeSchool = school;
                    self._search = '';
                    self._visibleLimit = self.PAGE_SIZE;
                    var searchInput = document.getElementById('roots-spell-search');
                    if (searchInput) searchInput.value = '';
                    self.render();
                });

                frag.appendChild(item);
            })(schools[i]);
        }

        container.innerHTML = '';
        container.appendChild(frag);
    },

    _renderSpells: function() {
        var listEl = document.getElementById('roots-spell-list');
        var hintEl = document.getElementById('roots-filter-hint');
        var noviceBtn = document.getElementById('roots-novice-toggle');
        var clearBtn = document.getElementById('roots-clear-school');
        var searchInput = document.getElementById('roots-spell-search');
        if (!listEl) return;

        var school = this._activeSchool;
        if (!school) {
            listEl.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('modals.whitelist.scanFirst', null, 'Scan spells first')) +
                '</div>';
            if (hintEl) hintEl.innerHTML = '';
            if (clearBtn) clearBtn.disabled = true;
            return;
        }

        var schName = typeof schoolText === 'function' ? schoolText(school) : school;
        if (searchInput) {
            searchInput.placeholder = this._tr('modals.startingSpells.searchPlaceholder',
                { school: schName }, 'Search {{school}} spells or plugin...');
        }

        var schoolSpells = typeof getPrimedSpellsForSchool === 'function'
            ? getPrimedSpellsForSchool(school) : [];
        var result = this.filterSpells(schoolSpells, {
            noviceOnly: this._noviceOnly,
            search: this._search
        });

        if (noviceBtn) {
            noviceBtn.classList.toggle('active', result.effectiveNoviceOnly);
            noviceBtn.setAttribute('aria-pressed', result.effectiveNoviceOnly ? 'true' : 'false');
            noviceBtn.disabled = result.noviceCount === 0;
        }

        var entry = this.getRootEntry(school);
        var currentSpell = this._resolvePrimedRoot(entry, schoolSpells);
        var currentFormId = currentSpell ? currentSpell.formId : null;
        var hasFixed = !!(entry && currentSpell !== null);
        if (clearBtn) clearBtn.disabled = !entry;

        if (hintEl) {
            var leftHint;
            if (result.autoFallback) {
                leftHint = this._tr('modals.startingSpells.noNoviceFallback',
                    { school: schName, count: result.totalCount },
                    'No Novice spells in {{school}} — showing all {{count}} spells');
            } else if (result.effectiveNoviceOnly) {
                leftHint = this._tr('modals.startingSpells.showingNovice',
                    { school: schName, count: result.noviceCount },
                    'Showing {{count}} Novice spells in {{school}}');
            } else {
                leftHint = this._tr('modals.startingSpells.showingAll',
                    { school: schName, count: result.totalCount },
                    'Showing all {{count}} spells in {{school}}');
            }
            var rightHint = hasFixed
                ? this._tr('modals.startingSpells.currentFixed',
                    { name: (currentSpell && currentSpell.name) || entry.name || entry.formId },
                    'Fixed: {{name}}')
                : this._tr('modals.startingSpells.currentAuto', null, 'Current: Auto');
            hintEl.innerHTML =
                '<span>' + this._esc(leftHint) + '</span>' +
                '<span>' + this._esc(rightHint) + '</span>';
        }

        if (result.spells.length === 0) {
            listEl.innerHTML = '<div class="blacklist-empty">' +
                this._esc(this._tr('search.noMatchingSpells', null, 'No matching spells')) +
                '</div>';
            return;
        }

        var self = this;
        var dotColor = this.SCHOOL_COLORS[school] || 'var(--text-muted)';
        var shown = result.spells.slice(0, this._visibleLimit);
        var frag = document.createDocumentFragment();

        for (var i = 0; i < shown.length; i++) {
            (function(spell) {
                var isSelected = !!(currentFormId && spell.formId === currentFormId);
                var row = document.createElement('div');
                row.className = 'esp-spell-row' + (isSelected ? ' selected-root' : '');

                var lvlLabel = typeof levelText === 'function' ? levelText(spell.skillLevel || spell.level) : (spell.skillLevel || spell.level || '');
                var plugin = self._pluginOf(spell);
                var subParts = [];
                if (lvlLabel) subParts.push(lvlLabel);
                if (plugin) subParts.push(plugin);

                var btnLabel = isSelected
                    ? self._tr('modals.startingSpells.fixedBtn', null, 'Fixed')
                    : self._tr('modals.startingSpells.setStartBtn', null, 'Set as start');

                row.innerHTML =
                    '<div class="esp-spell-left">' +
                        '<span class="hom-school-dot" style="background:' + dotColor + '"></span>' +
                        '<div class="esp-spell-info">' +
                            '<div class="esp-spell-name">' + self._esc(spell.name || spell.formId) + '</div>' +
                            '<div class="esp-spell-sub">' + self._esc(subParts.join(' · ')) + '</div>' +
                        '</div>' +
                    '</div>' +
                    '<button type="button" class="btn esp-row-action-btn' + (isSelected ? ' selected' : '') + '">' +
                        self._esc(btnLabel) +
                    '</button>';

                var btn = row.querySelector('.esp-row-action-btn');
                if (btn) {
                    btn.addEventListener('click', function() {
                        if (!isSelected) self.selectSpell(school, spell);
                    });
                }

                frag.appendChild(row);
            })(shown[i]);
        }

        var remaining = result.spells.length - shown.length;
        if (remaining > 0) {
            var moreWrap = document.createElement('div');
            moreWrap.className = 'hom-load-more-row';
            var moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'btn btn-secondary hom-load-more-btn';
            moreBtn.textContent = this._tr('modals.common.showMore', { count: remaining }, 'Show more ({{count}} left)');
            moreBtn.addEventListener('click', function() {
                self._visibleLimit += self.PAGE_SIZE;
                self._renderSpells();
            });
            moreWrap.appendChild(moreBtn);
            frag.appendChild(moreWrap);
        }

        listEl.innerHTML = '';
        listEl.appendChild(frag);
    },

    selectSpell: function(school, spell) {
        if (!school || !spell || !spell.formId) return;
        if (!settings.selectedRoots) settings.selectedRoots = {};

        var rootKey = school + ':0';
        delete settings.selectedRoots[school];
        settings.selectedRoots[rootKey] = {
            formId: spell.formId,
            name: spell.name || spell.formId,
            school: school,
            rootIndex: 0,
            plugin: this._pluginOf(spell),
            localFormId: typeof getLocalFormId === 'function' ? getLocalFormId(spell.formId) : spell.formId
        };

        if (typeof autoSaveSettings === 'function') autoSaveSettings();
        if (typeof TreePreview !== 'undefined' && TreePreview._markDirty) TreePreview._markDirty();
        if (typeof ScanStage !== 'undefined') ScanStage.refresh();
        this.render();
    },

    clearSchool: function(school) {
        if (!school || !settings.selectedRoots) return;
        // Remove all root indices for this school (School:0, School:1, legacy School) so
        // TreePreview._flattenSelectedRoots cannot promote a secondary index as primary.
        var keys = Object.keys(settings.selectedRoots);
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var entry = settings.selectedRoots[k];
            var entrySchool = (entry && entry.school) ? entry.school : k.split(':')[0];
            if (entrySchool === school) delete settings.selectedRoots[k];
        }

        if (typeof autoSaveSettings === 'function') autoSaveSettings();
        if (typeof TreePreview !== 'undefined' && TreePreview._markDirty) TreePreview._markDirty();
        if (typeof ScanStage !== 'undefined') ScanStage.refresh();
        this.render();
    }
};

if (typeof window !== 'undefined') window.StartingSpellsModal = StartingSpellsModal;
if (typeof global !== 'undefined') global.StartingSpellsModal = StartingSpellsModal;
