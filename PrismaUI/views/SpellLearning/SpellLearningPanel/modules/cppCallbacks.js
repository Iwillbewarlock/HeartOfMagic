/**
 * C++ Callbacks Module
 * Handles all callbacks from the C++ SKSE plugin
 * 
 * Depends on:
 * - modules/state.js (state, settings)
 * - modules/treeParser.js (TreeParser)
 * - modules/wheelRenderer.js (WheelRenderer)
 * - modules/spellCache.js (SpellCache)
 * 
 * Exports (global, called by C++ through CallView):
 * - window.updateSpellData, onScanStored (scan result)
 * - window.updateTreeData (saved tree), updateSpellInfo, updateSpellInfoBatch, updateSpellIcon
 * - window.updateSpellState, onResetTreeStates, onSaveGameLoaded, onPlayerKnownSpells
 * - window.updateStatus, updateTreeStatus, updatePrompt, onClipboardContent, debugOutput
 * - window.onScanFailed (uiHelpers.js: a scan that threw)
 * - window.onPrismaReady, onPanelShowing, onPanelHiding (panel lifecycle)
 */

// =============================================================================
// DUPLICATE NODE SHARED STATE HELPERS
// =============================================================================

/**
 * Get the canonical (original) formId for a node.
 * Duplicate nodes spawned in edit mode have originalFormId set,
 * or have _dup_ in their formId. Returns the original spell's formId
 * so all copies share the same progress/state key.
 */
function getCanonicalFormId(node) {
    if (node.originalFormId) return node.originalFormId;
    var id = node.formId || node.id;
    var dupIdx = id.indexOf('_dup_');
    if (dupIdx !== -1) return id.substring(0, dupIdx);
    return id;
}

/**
 * Canonical formId -> every node of that spell, built once and kept until the
 * node list changes (another array, or nodes added or removed in edit mode).
 * findDuplicateSiblings used to filter all ~1,400 nodes on every call, and
 * recalculateNodeAvailability calls it for every prerequisite of every spell:
 * millions of steps each time the panel opened or a spell was learned.
 */
var _duplicateIndex = { nodes: null, length: -1, map: null };

/** Edit mode added or removed a node in place: the index is made again at next use. */
function invalidateDuplicateIndex() {
    _duplicateIndex.map = null;
}

function duplicateGroup(node) {
    var nodes = state.treeData.nodes;
    var idx = _duplicateIndex;
    if (idx.nodes !== nodes || idx.length !== nodes.length || !idx.map) {
        var map = {};
        for (var i = 0; i < nodes.length; i++) {
            var key = getCanonicalFormId(nodes[i]);
            (map[key] = map[key] || []).push(nodes[i]);
        }
        idx.nodes = nodes;
        idx.length = nodes.length;
        idx.map = map;
    }
    return idx.map[getCanonicalFormId(node)] || [];
}

/**
 * Find all sibling nodes that share the same original spell.
 * Returns an array of nodes (excluding the source node itself).
 */
function findDuplicateSiblings(sourceNode) {
    if (!state.treeData || !state.treeData.nodes) return [];
    var group = duplicateGroup(sourceNode);
    if (group.length < 2) return [];
    return group.filter(function(n) { return n !== sourceNode; });
}

/**
 * Sync state from one node to all its duplicate siblings.
 * Call this after any state change on a node.
 */
function syncDuplicateState(sourceNode) {
    var siblings = findDuplicateSiblings(sourceNode);
    if (siblings.length === 0) return;

    siblings.forEach(function(sibling) {
        if (sibling.state !== sourceNode.state) {
            console.log('[SharedState] Syncing ' + (sibling.name || sibling.formId) +
                        ': ' + sibling.state + ' -> ' + sourceNode.state);
            sibling.state = sourceNode.state;
        }
    });

    if (typeof CanvasRenderer !== 'undefined') {
        CanvasRenderer._needsRender = true;
    }
}

// =============================================================================
// C++ CALLBACKS
// =============================================================================

/**
 * ScanRef - lets a tree build name its spells instead of sending them
 *
 * C++ keeps the last full scan it sent here and tells us its number
 * (onScanStored). A build request that carries only spells from that scan,
 * untouched since, can send their ids and the scan number instead: a few KB
 * in place of the 9-20 MB this panel had to stringify, and C++ had to parse
 * and copy while the game waited.
 *
 * "Untouched" matters. If the panel wrote fields onto the scanned spells
 * later (the LLM keyword pass, removed 2026-09-27, wrote llm_keyword), C++
 * would not see them in its copy. So the ids go only when every spell in
 * the request is one of the scanned objects and nothing has written to them
 * since (whatever writes to them must call invalidate(); nothing does
 * today). Anything else is sent in full, as before.
 */
var ScanRef = {
    _id: null,
    _spells: null,   // the scanned spell objects, by identity

    reset: function(data) {
        this._id = null;
        this._spells = (data && data.spells && typeof Set !== 'undefined') ? new Set(data.spells) : null;
    },

    stored: function(id) {
        var n = parseInt(id, 10);
        this._id = (this._spells && n > 0) ? n : null;
    },

    invalidate: function() {
        this._id = null;
    },

    /** The request as it should go over: spells replaced by ids when that is safe. */
    compact: function(request) {
        if (!request || !request.spells || this._id === null || !this._spells) return request;
        var spells = request.spells, ids = [];
        for (var i = 0; i < spells.length; i++) {
            if (!this._spells.has(spells[i]) || typeof spells[i].formId !== 'string') return request;
            ids.push(spells[i].formId);
        }
        var out = {};
        for (var key in request) {
            if (request.hasOwnProperty(key) && key !== 'spells') out[key] = request[key];
        }
        out.spellIds = ids;
        out.scanId = this._id;
        console.log('[ScanRef] Sending ' + ids.length + ' spell ids for scan #' + this._id + ' instead of the spells');
        return out;
    }
};

window.onScanStored = function(id) {
    ScanRef.stored(id);
};

window.updateSpellData = function(jsonStr) {
    // Only the parse decides whether a scan came in: a later step that throws (a key
    // migration, the blacklist, a count) is logged and the scan is kept
    var data = null;
    try {
        console.log('[SpellLearning] Received spell data, length:' + jsonStr.length);
        var parseStarted = Date.now();
        data = JSON.parse(jsonStr);
        // A timing line kept in SpellLearning.log whatever the developer mode (console.warn)
        console.warn('[Timing] updateSpellData: ' + jsonStr.length + ' chars parsed in ' + (Date.now() - parseStarted) + ' ms');
    } catch (e) {
        console.error('[SpellLearning] Failed to parse spell data:', e);
        data = null;
        var outputAreaFallback = document.getElementById('outputArea');
        if (outputAreaFallback) outputAreaFallback.value = typeof jsonStr === 'string' ? jsonStr : '';
        updateStatus(t('status.receivedDataParseError'), 'status.receivedDataParseError');
        setStatusIcon('!');
    }
    // Not the old scan shown as this one: unreadable data clears it, and the steps
    // below then skip the preview, and AutoBuild hears no spells came (its failure)
    state.lastSpellData = data;

    if (data) try {
        ScanRef.reset(data);
        // The Scan page: a draft from before this scan is stale, nothing is applied (scanStage.js)
        if (typeof ScanStage !== 'undefined') ScanStage.onScanned();
        // Spell gate keys saved before 2026-10-17 become the DLL's (gateReview.js)
        if (typeof GateReview !== 'undefined') GateReview.migrateKeys(data.spells);
        
        // The scan came over as one string - 19.8 MB on the author's load order.
        // Pretty-printing it made a ~20 MB second copy and put it in a hidden
        // textarea, which froze the panel for seconds on every scan and then
        // held the copy for the rest of the session. The buttons that read the
        // textarea (Save, Copy, Export) build it from state.lastSpellData when
        // they are pressed, which is the only time anyone needs it.
        var outputArea = document.getElementById('outputArea');
        if (outputArea) outputArea.value = '';
        
        var schoolSet = {};
        if (data.spells) data.spells.forEach(function(s) { if (s.school) schoolSet[s.school] = true; });
        var schoolCount = Object.keys(schoolSet).length;
        updateStatus(t('status.scannedSpells', {count: data.spellCount}), 'status.scannedSpells', {count: data.spellCount});
        updateScanStatus(t('status.scannedSpellsSchools', {count: data.spellCount, schools: schoolCount}), 'success', 'status.scannedSpellsSchools', {count: data.spellCount, schools: schoolCount});
        setStatusIcon('X');

        // Populate scan stats panel early — before downstream code that might throw
        if (data.spells && data.spells.length > 0) {
            var totalEl = document.getElementById('statTotalSpells');
            if (totalEl) totalEl.textContent = data.spells.length;

            var modSet = {};
            data.spells.forEach(function(s) { if (s.plugin) modSet[s.plugin] = true; });
            var modsEl = document.getElementById('statTotalMods');
            if (modsEl) modsEl.textContent = Object.keys(modSet).length;
        }

        // Build button managed by TreeGrowth.updateScanStatus / updateBuildButton

        // Enable scan-dependent buttons after successful scan
        if (data.spells && data.spells.length > 0) {
            var postScanBtns = ['blacklistBtn', 'whitelistBtn', 'startingSpellsBtn', 'saveBtn'];
            postScanBtns.forEach(function(id) {
                var btn = document.getElementById(id);
                if (btn) btn.disabled = false;
            });
            // Migrate legacy blacklist entries: fill missing plugin or localFormId only when
            // school (and name when stored) also match, so a load order shift cannot bind another mod's spell
            if (settings.spellBlacklist && data.spells && typeof getLocalFormId === 'function') {
                var spellLookup = {};
                data.spells.forEach(function(s) { if (s.formId) spellLookup[s.formId] = s; });
                var migrated = 0;
                settings.spellBlacklist.forEach(function(entry) {
                    if ((!entry.localFormId || !entry.plugin) && entry.formId && spellLookup[entry.formId]) {
                        var spell = spellLookup[entry.formId];
                        var schoolOk = !entry.school || entry.school === 'Unknown' || !spell.school || entry.school === spell.school;
                        var hasName = entry.name && entry.name !== entry.formId;
                        var nameOk = !hasName || !spell.name || entry.name === spell.name;
                        if (!schoolOk || !nameOk) return;
                        var plug = typeof spellPluginName === 'function' ? spellPluginName(spell) : (spell.plugin || '');
                        var changed = false;
                        if (plug && !entry.plugin) {
                            entry.plugin = plug;
                            changed = true;
                        }
                        if (!entry.localFormId) {
                            entry.localFormId = getLocalFormId(entry.formId);
                            changed = true;
                        }
                        if (changed) migrated++;
                    }
                });
                if (migrated > 0) {
                    console.log('[SpellLearning] Migrated ' + migrated + ' legacy blacklist entries to stable format');
                    if (typeof autoSaveSettings === 'function') autoSaveSettings();
                }
            }

            // Update primed count (filtered by blacklist/whitelist)
            if (typeof updatePrimedCount === 'function') updatePrimedCount();
        }


    } catch (stepErr) {
        console.error('[SpellLearning] A step after the scan failed (the scan is kept):', stepErr);
    }

    // Show tree preview section (outside try-catch so errors don't kill scan flow)
    if (typeof TreePreview !== 'undefined' && state.lastSpellData) {
        try {
            TreePreview.show(state.lastSpellData);
        } catch (tpErr) {
            console.error('[TreePreview] Failed to show:', tpErr);
        }
    }

    // Initialize core settings (globe position/size) - now lives in Extra Settings tab
    if (typeof TreeCore !== 'undefined') {
        try {
            TreeCore.show();
        } catch (tcErr) {
            console.error('[TreeCore] Failed to init:', tcErr);
        }
    }

    // Show tree growth section (pulls data from TreePreview)
    if (typeof TreeGrowth !== 'undefined' && state.lastSpellData) {
        try {
            TreeGrowth.show();
        } catch (tgErr) {
            console.error('[TreeGrowth] Failed to show:', tgErr);
        }
    }

    // Show Extra Settings section after scan (preview renders empty state until tree is built)
    var prmSection = document.getElementById('prereqMasterSection');
    if (prmSection) prmSection.style.display = '';

    // Notify growth modes that spells are available for building
    if (typeof TreeGrowth !== 'undefined') {
        TreeGrowth.updateScanStatus(!!(state.lastSpellData && state.lastSpellData.spells && state.lastSpellData.spells.length > 0));
    }

    // Update scan stats + status outside try-catch (guaranteed to run)
    if (state.lastSpellData && state.lastSpellData.spells && state.lastSpellData.spells.length > 0) {
        var spells = state.lastSpellData.spells;
        try {
            var totalEl = document.getElementById('statTotalSpells');
            if (totalEl) totalEl.textContent = spells.length;

            var modSet2 = {};
            spells.forEach(function(s) { if (s.plugin) modSet2[s.plugin] = true; });
            var modsEl2 = document.getElementById('statTotalMods');
            if (modsEl2) modsEl2.textContent = Object.keys(modSet2).length;

            if (typeof updatePrimedCount === 'function') updatePrimedCount();
        } catch (statErr) {
            console.error('[SpellLearning] Stats update error:', statErr);
        }
    }

    restoreScanButton();

    // The build at game start goes on from here when it asked for this scan (autoBuild.js)
    if (typeof AutoBuild !== 'undefined') AutoBuild.onSpellData();
};

/**
 * The scan status bar, from C++ (an English message, given its key by
 * cppStatusKey when it is one of the DLL's known ones) or from the panel with
 * the message's language key and values, so a switch writes it again in the
 * new language (relabelScanStatus).
 * @param {string} message
 * @param {string} [key]
 * @param {Object} [params]
 */
window.updateStatus = function(message, key, params) {
    var msg = typeof message === 'string' ? message : String(message == null ? '' : message);
    if (msg.startsWith('"') && msg.endsWith('"')) {
        try { msg = JSON.parse(msg); } catch (e) {}
    }
    // Forward to scan feedback bar with auto-detected type (from the English text). The error
    // words first: a failure naming a preset "Unsaved" is still an error
    var type = '';
    if (msg.indexOf('Error') !== -1 || msg.indexOf('Failed') !== -1 || msg.indexOf('failed') !== -1) type = 'error';
    else if (msg.indexOf('Saved') !== -1 || msg.indexOf('saved') !== -1) type = 'success';
    if (!key && typeof cppStatusKey === 'function' && cppStatusKey(msg)) {
        key = cppStatusKey(msg);
        msg = typeof tOr === 'function' ? tOr(key, null, msg) : msg;
    }
    if (typeof updateScanStatus === 'function') updateScanStatus(msg, type, key, params);
};

window.updateTreeStatus = function(message) {
    var msg = typeof message === 'string' ? message : String(message == null ? '' : message);
    if (msg.startsWith('"') && msg.endsWith('"')) {
        try { msg = JSON.parse(msg); } catch (e) {}
    }
    if (typeof cppStatusKey === 'function' && cppStatusKey(msg) && typeof setTreeStatusKey === 'function') setTreeStatusKey(cppStatusKey(msg), null, msg);
    else if (typeof setTreeStatus === 'function') setTreeStatus(msg);
};

window.updatePrompt = function(promptContent) {
    if (typeof promptContent !== 'string') {
        console.warn('[SpellLearning] Received a prompt that is not text - ignored');
        return;
    }
    console.log('[SpellLearning] Received prompt, length:', promptContent.length);
    
    if (promptContent && promptContent.length > 0) {
        state.originalPrompt = promptContent;
    }
};

/**
 * Called by C++ with clipboard content
 */
window.onClipboardContent = function(content) {
    console.log('[SpellLearning] Received clipboard content, length:', content ? content.length : 0);
    
    if (!content || content.length === 0) {
        updateStatus(t('status.clipboardEmpty'), 'status.clipboardEmpty');
        setStatusIcon('!');
        state.pasteTarget = null;
        return;
    }
    
    // Paste into the Import dialog (its Paste button is the only thing that asks)
    var targetId = state.pasteTarget || 'import-textarea';
    var targetEl = document.getElementById(targetId);

    if (targetEl) {
        targetEl.value = content.trim();
        if (typeof targetEl.dispatchEvent === 'function' && typeof Event === 'function') {
            targetEl.dispatchEvent(new Event('input', { bubbles: true }));
        }

        if (targetId === 'import-textarea') {
            // Clear any previous error
            var errorBox = document.getElementById('import-error');
            if (errorBox) errorBox.classList.add('hidden');
        }
    }
    
    state.pasteTarget = null;
};

// Tree viewer callbacks
window.updateTreeData = function(json) {
    console.log('[SpellLearning] Received tree data');
    try {
        var data = typeof json === 'string' ? JSON.parse(json) : json;
        
        // Check if we actually have tree data
        if (!data || !data.schools || Object.keys(data.schools).length === 0) {
            console.log('[SpellLearning] No valid tree data in response');
            return;
        }
        
        console.log('[SpellLearning] Loading tree with ' + Object.keys(data.schools).length + ' schools');
        loadTreeData(data);
        
        // Enable Pre Req Master now that tree is loaded
        if (typeof PreReqMaster !== 'undefined' && PreReqMaster.setButtonsEnabled) {
            PreReqMaster.setButtonsEnabled(true);
            PreReqMaster.updateStatus('prm.status.treeReady', null, 'Tree loaded - ready');
        }
        
        // Analyze orphans after tree loads and update repair button
        if (typeof analyzeOrphans === 'function') {
            setTimeout(function() {
                analyzeOrphans();
                if (typeof updateOrphanRepairButton === 'function') {
                    updateOrphanRepairButton();
                }
            }, 200);
        }
        
        // Force hide empty state after loading
        var emptyState = document.getElementById('empty-state');
        if (emptyState && state.treeData && state.treeData.nodes && state.treeData.nodes.length > 0) {
            emptyState.classList.add('hidden');
            console.log('[SpellLearning] Force-hid empty state');
        }
    } catch (e) {
        console.error('[SpellLearning] Failed to parse tree data:', e);
    }
};

/**
 * Called by C++ when Classic Growth tree build completes
 * Receives NLP-built tree data for preview layout
 */
/**
 * Reads a payload C++ handed over. Returns null when it cannot be read, so a
 * malformed message ends the one callback instead of throwing back across the
 * bridge into native code.
 */
function _readPayload(json, where) {
    try {
        return typeof json === 'string' ? JSON.parse(json) : json;
    } catch (e) {
        console.error('[SpellLearning] ' + where + ': unreadable payload - ' + (e && e.message ? e.message : e));
        return null;
    }
}

window.updateSpellInfo = function(json) {
    var data = _readPayload(json, 'updateSpellInfo');
    if (data && data.formId) {
        SpellCache.set(data.formId, data);
        
        if (state.treeData) {
            var node = state.treeData.nodes.find(function(n) { return n.formId === data.formId; });
            if (node) {
                TreeParser.updateNodeFromCache(node);
                // The canvas tree shares the node: told to repaint, as the batch reply does
                if (typeof SmartRenderer !== 'undefined' && SmartRenderer.activeRenderer === 'canvas' &&
                        typeof CanvasRenderer !== 'undefined') {
                    CanvasRenderer._needsRender = true;
                } else {
                    WheelRenderer.render();
                }
            }
        }
    }
};

// Reply to GetSpellIcon: one installed icon pack SVG, asked for by the spell card
window.updateSpellIcon = function(json) {
    var data = _readPayload(json, 'updateSpellIcon');
    if (data && typeof SpellCard !== 'undefined') {
        SpellCard.onIconData(data);
    }
};

window.updateSpellInfoBatch = function(json) {
    var dataArray;
    try {
        dataArray = typeof json === 'string' ? JSON.parse(json) : json;
    } catch (e) {
        // Leaving here without onBatchComplete would strand the waiting
        // callback, and no spell in the tree would ever get its name.
        console.error('[SpellLearning] Batch reply could not be read: ' + (e && e.message ? e.message : e));
        SpellCache.onBatchComplete();
        return;
    }
    if (!Array.isArray(dataArray)) {
        console.warn('[SpellLearning] Batch response is not an array');
        SpellCache.onBatchComplete();
        return;
    }

    var foundCount = 0;
    var notFoundCount = 0;

    dataArray.forEach(function(data) {
        if (data && data.formId) {
            if (data.notFound) {
                notFoundCount++;
                SpellCache.markNotFound(data.formId);
            } else {
                foundCount++;
                SpellCache.set(data.formId, data);
            }
        }
    });

    console.log('[SpellLearning] Batch: ' + foundCount + ' found, ' + notFoundCount + ' not found');

    // Signal batch complete
    SpellCache.onBatchComplete();
    
    if (state.treeData) {
        state.treeData.nodes.forEach(function(node) {
            TreeParser.updateNodeFromCache(node);
        });
        // The canvas tree shares these nodes but was never told: the names only
        // showed with the next repaint for something else (WheelRenderer, the
        // SVG tree, holds no nodes while the canvas one is in use)
        if (typeof SmartRenderer !== 'undefined' && SmartRenderer.activeRenderer === 'canvas' &&
                typeof CanvasRenderer !== 'undefined') {
            CanvasRenderer._needsRender = true;
        } else {
            WheelRenderer.render();
        }
        
        if (notFoundCount > 0) {
            setTreeStatusKey('status.loadedSpellsNotFound', { found: foundCount, notFound: notFoundCount });
        } else {
            setTreeStatusKey('status.loadedSpells', { found: foundCount });
        }
    }
};

// Helper to log debug traces (global so other modules can use it).
// It used to prepend every line to the outputArea textarea, which is also what
// the Save button writes to spell_scan_output.json - so canvas and learning
// traces ended up above the JSON and broke every parser reading the dump.
window.debugOutput = function(msg) {
    console.log(msg);
};

window.updateSpellState = function(jsonOrFormId, newState) {
    // Handle both JSON string from C++ and direct params from JS
    var formId, stateValue;
    
    if (typeof jsonOrFormId === 'string' && jsonOrFormId.indexOf('{') === 0) {
        // It's a JSON string from C++
        try {
            var data = JSON.parse(jsonOrFormId);
            formId = data.formId;
            stateValue = data.state;
        } catch (e) {
            debugOutput('[LEARN] ERROR: Failed to parse JSON: ' + e);
            return;
        }
    } else {
        // Direct parameters from JS
        formId = jsonOrFormId;
        stateValue = newState;
    }
    
    debugOutput('[LEARN] updateSpellState: formId=' + formId + ', state=' + stateValue);
    
    if (!state.treeData) {
        debugOutput('[LEARN] ERROR: No treeData!');
        return;
    }
    
    if (!state.treeData.nodes) {
        debugOutput('[LEARN] ERROR: No nodes in treeData!');
        return;
    }
    
    debugOutput('[LEARN] Searching ' + state.treeData.nodes.length + ' nodes...');
    
    // Find node by formId, id, or originalFormId (for duplicates)
    var node = state.treeData.nodes.find(function(n) {
        return n.formId === formId || n.id === formId || n.originalFormId === formId;
    });

    if (!node) {
        debugOutput('[LEARN] ERROR: Node NOT FOUND! formId=' + formId);
        var sample = state.treeData.nodes.slice(0, 3).map(function(n) {
            return n.name + '(id:' + n.id + ')';
        }).join(', ');
        debugOutput('[LEARN] Sample nodes: ' + sample);
        return;
    }

    var oldState = node.state;
    node.state = stateValue;
    syncDuplicateState(node);

    // Panel closed (a spell learned, mastered or targeted while playing): keep
    // the state, skip the redraws, paths and counts - onPanelShowing refreshes
    // all of it, and this runs on a game frame
    if (window._panelVisible === false) return;

    debugOutput('[LEARN] ' + node.name + ': ' + oldState + ' -> ' + stateValue);
    
    var wasLearning = oldState === 'learning' || oldState === 'Learning';
    var isNowLearning = stateValue === 'learning' || stateValue === 'Learning';
    
    // Trigger learning animation and rebuild paths if spell enters "learning" state
    if (isNowLearning && !wasLearning) {
        debugOutput('[LEARN] >>> STARTED LEARNING: ' + node.name);
        
        // Rebuild learning paths and trigger animation on Canvas renderer
        if (typeof CanvasRenderer !== 'undefined') {
            debugOutput('[LEARN] CanvasRenderer exists, _nodeMap=' + !!CanvasRenderer._nodeMap);
            if (CanvasRenderer._nodeMap) {
                debugOutput('[LEARN] Calling _buildLearningPaths...');
                CanvasRenderer._buildLearningPaths();
                debugOutput('[LEARN] Calling triggerLearningAnimation(' + node.id + ')...');
                CanvasRenderer.triggerLearningAnimation(node.id);
                CanvasRenderer._needsRender = true;
                debugOutput('[LEARN] Done! _learningNodeIds.size=' + (CanvasRenderer._learningNodeIds ? CanvasRenderer._learningNodeIds.size : 'null'));
            }
        } else {
            debugOutput('[LEARN] ERROR: CanvasRenderer NOT defined!');
        }
        
        // Also refresh SmartRenderer
        if (typeof SmartRenderer !== 'undefined') {
            SmartRenderer.refresh();
        }
    }
    
    // Rebuild paths when spell STOPS being in learning state (cancelled, unlocked, etc.)
    if (wasLearning && !isNowLearning) {
        debugOutput('[LEARN] >>> STOPPED LEARNING: ' + node.name + ' -> ' + stateValue);
        
        if (typeof CanvasRenderer !== 'undefined' && CanvasRenderer._nodeMap) {
            CanvasRenderer._buildLearningPaths();
            CanvasRenderer._needsRender = true;
        }
        
        if (typeof SmartRenderer !== 'undefined') {
            SmartRenderer.refresh();
        }
    }
    
    // Also refresh discovery visibility when spell is unlocked
    if (stateValue === 'unlocked' && oldState !== 'unlocked') {
        debugOutput('[LEARN] Spell unlocked: ' + node.name);
        if (typeof SmartRenderer !== 'undefined') {
            SmartRenderer.refresh();
        }
    }
    
    WheelRenderer.render();
    
    updateUnlockedCount();
};

// Reset all tree nodes to their default state (locked/available based on prerequisites)
// Called on game launch to main menu - BEFORE any save is loaded
window.onResetTreeStates = function() {
    console.log('[SpellLearning] Resetting all tree states (main menu load)');
    
    // Clear all progress data
    state.spellProgress = {};
    state.learningTargets = {};
    state.playerKnownSpells = new Set();
    
    if (state.treeData && state.treeData.nodes) {
        // Reset all nodes to locked first
        state.treeData.nodes.forEach(function(node) {
            node.state = 'locked';
        });
        
        // Then mark tier 1 nodes (no prerequisites) as available
        state.treeData.nodes.forEach(function(node) {
            if (!node.prerequisites || node.prerequisites.length === 0) {
                node.state = 'available';
            }
        });
        
        console.log('[SpellLearning] Reset complete - all nodes locked/available');
        
        // Re-render tree - not with the panel closed (every save load): opening
        // fetches progress and known spells, and their replies repaint the tree
        // if the states differ from what it showed when it closed (OpenRefreshGate)
        if (window._panelVisible !== false) WheelRenderer.render();
        
        var unlockedEl = document.getElementById('unlocked-count'); if (unlockedEl) unlockedEl.textContent = '0';
    }
};

// Called when player loads into a save game (after kPostLoadGame)
// This refreshes progress and checks which spells the player knows
window.onSaveGameLoaded = function() {
    console.log('[SpellLearning] Save game loaded - refreshing player data');

    // First reset tree to clean state
    window.onResetTreeStates();
    // The build at game start notes it; a run under way goes on (autoBuild.js)
    if (typeof AutoBuild !== 'undefined') AutoBuild.onSaveGameLoaded();

    // Then request fresh data from C++ - not with the panel closed: opening it
    // asks for the same (onPanelShowing), and doing it twice cost a load hitch
    if (window.callCpp && window._panelVisible !== false) {
        window.callCpp('GetProgress', '');
        window.callCpp('GetPlayerKnownSpells', '');
    }
};

// =============================================================================
// UNIFIED MASTERY CHECK
// =============================================================================
// This is THE ONLY function that should be used to determine if a spell counts
// as "mastered" (unlocked) for purposes of unlocking children.
//
// A spell is MASTERED if:
//   1. progress.unlocked === true, AND
//   2. XP progress >= 99.9%
//
// A spell is LEARNING (even if player has it) if:
//   - XP progress < 100% (early-learned/weakened)
//   - Player may have the spell but it doesn't count as mastered
//   - Children remain LOCKED
//
// With C++ fix: When player clears/switches learning targets, the early-learned
// spell is REMOVED from their inventory. So we don't have to worry about
// "player has spell but not learning it" edge cases for weakened spells.
// =============================================================================

function isSpellMastered(formId) {
    // Resolve canonical formId (strips _dup_ suffix for duplicate nodes)
    var canonId = resolveCanonicalId(formId);
    var progress = state.spellProgress[canonId] || state.spellProgress[formId];
    if (!progress) return false;

    // Must be marked as unlocked AND have 100% progress (or close enough)
    var progressPercent = progress.required > 0 ? (progress.xp / progress.required) * 100 : 0;
    var mastered = progress.unlocked === true && progressPercent >= 99.9;

    return mastered;
}

// Check if spell is currently being learned (has early access but not mastered)
// This now also checks state.weakenedSpells which comes from C++
function isSpellLearning(formId) {
    // Resolve canonical formId for duplicate nodes
    var canonId = resolveCanonicalId(formId);

    // First check: Is this spell in the weakened spells list from C++?
    // This is the authoritative source - C++ tracks all early-learned spells
    if (state.weakenedSpells && (state.weakenedSpells.has(canonId) || state.weakenedSpells.has(formId))) {
        return true;
    }

    // Fallback: Check if this spell is a current learning target with partial progress
    var isLearningTarget = false;
    for (var school in state.learningTargets) {
        if (state.learningTargets[school] === canonId || state.learningTargets[school] === formId) {
            isLearningTarget = true;
            break;
        }
    }

    if (!isLearningTarget) return false;

    // Check if player has it (from early grant) but not mastered
    var progress = state.spellProgress[canonId] || state.spellProgress[formId];
    if (!progress) return false;

    var progressPercent = progress.required > 0 ? (progress.xp / progress.required) * 100 : 0;

    // Learning = has progress but not at 100%
    return progressPercent >= (settings.earlySpellLearning.unlockThreshold || 20) &&
           progressPercent < 99.9;
}

/**
 * Resolve a formId to its canonical (original) form.
 * Strips _dup_ suffixes so all copies of a spell share the same progress key.
 * Also checks node's originalFormId if available.
 */
function resolveCanonicalId(formId) {
    if (!formId) return formId;
    // Strip _dup_XXXXX suffix
    var dupIdx = formId.indexOf('_dup_');
    if (dupIdx !== -1) {
        return formId.substring(0, dupIdx);
    }
    return formId;
}

// Helper function to recalculate node availability based on prerequisites
// IMPORTANT: Only MASTERED/ALREADY-KNOWN spells count as unlocked for prereq purposes
// Early-learned (weakened) spells do NOT unlock children
function recalculateNodeAvailability() {
    if (!state.treeData || !state.treeData.nodes) return 0;
    
    // Build a map for quick lookup
    var nodeMap = {};
    state.treeData.nodes.forEach(function(node) {
        nodeMap[node.id] = node;
        // Also map by formId for lookups
        if (node.formId && node.formId !== node.id) {
            nodeMap[node.formId] = node;
        }
    });
    
    // Helper: check if a prereq is truly mastered/already-known (not just learning)
    function isPrereqMastered(prereqId) {
        var prereqNode = nodeMap[prereqId];
        if (!prereqNode) return false;

        // If node state is 'unlocked', it's either mastered or already-known
        // (we've already filtered out learning spells in onPlayerKnownSpells)
        if (prereqNode.state === 'unlocked') {
            return true;
        }

        // Double-check with progress data (use canonical formId for duplicates)
        var canonicalId = getCanonicalFormId(prereqNode);
        var progress = state.spellProgress[canonicalId] || state.spellProgress[prereqNode.formId || prereqId];
        if (progress && progress.unlocked) {
            return true;
        }

        // Check if any duplicate sibling is unlocked
        var siblings = findDuplicateSiblings(prereqNode);
        for (var i = 0; i < siblings.length; i++) {
            if (siblings[i].state === 'unlocked') return true;
        }

        return false;
    }
    
    // Reverse unlock: a mastered spell opens its direct prerequisites (hard, soft
    // and PRM locks alike), whatever their own prerequisites - a higher spell got
    // from a tome or a vendor opens the step below it. Same rule as C++
    // ProgressionManager::IsUnlockedByKnownChild; the flag also gives them the
    // per-tier XP share (getRequiredXPForNode).
    // With reverseUnlockToRoot the opening carries on down to the root.
    var openedByKnownChild = {};
    if (settings.reverseUnlock !== false) {
        var toRoot = settings.reverseUnlockToRoot === true;
        var parentsOf = function(n) {
            return [].concat(n.prerequisites || [], n.hardPrereqs || [], n.softPrereqs || []).filter(function(pid) {
                return pid !== n.id && pid !== n.formId;
            });
        };
        state.treeData.nodes.forEach(function(child) {
            if (!isPrereqMastered(child.id)) return;
            var queue = parentsOf(child);
            while (queue.length) {
                var pid = queue.shift();
                if (openedByKnownChild[pid]) continue;   // already walked from here
                openedByKnownChild[pid] = true;
                var pnode = nodeMap[pid];
                if (toRoot && pnode) queue = queue.concat(parentsOf(pnode));
            }
        });
    }

    // For each node, check if all prerequisites are MASTERED
    var changedCount = 0;
    state.treeData.nodes.forEach(function(node) {
        node.openedByKnownChild = !!(openedByKnownChild[node.id] || (node.formId && openedByKnownChild[node.formId]));
        // Use canonical formId for duplicate-aware lookups
        var canonId = getCanonicalFormId(node);

        // Skip if already mastered (unlocked with 100% XP)
        if (node.state === 'unlocked' && isSpellMastered(canonId)) {
            return;
        }

        // If node is "unlocked" but NOT mastered AND player doesn't have the spell, fix it
        // Don't downgrade if player actually has the spell (progress data may just be stale)
        if (node.state === 'unlocked' && !isSpellMastered(canonId)) {
            var playerHas = state.playerKnownSpells &&
                           (state.playerKnownSpells.has(canonId) || state.playerKnownSpells.has(node.formId));
            if (!playerHas) {
                node.state = 'available';
                changedCount++;
                console.warn('[SpellLearning] Fixed node ' + (node.name || node.id) + ' - was unlocked but not mastered and player does not have spell');
            }
        }
        
        // Check prerequisites (filter out self-references)
        var prereqs = (node.prerequisites || []).filter(function(prereqId) {
            if (prereqId === node.id || prereqId === node.formId) {
                return false;
            }
            return true;
        });
        
        if (prereqs.length === 0) {
            // No prerequisites - should be available (but preserve 'learning' state)
            if (node.state !== 'available' && node.state !== 'unlocked' && node.state !== 'learning') {
                node.state = 'available';
                changedCount++;
            }
        } else {
            // Has prerequisites — use hard/soft system (matches detail panel logic).
            // Hard prereqs: ALL must be mastered.
            // Soft prereqs: at least softNeeded must be mastered.
            // This prevents the "hidden prerequisites" bug where the detail panel
            // shows "complete" but the node stays locked.
            
            var hardPrereqs = node.hardPrereqs || [];
            var softPrereqs = node.softPrereqs || [];
            var softNeeded = node.softNeeded || 0;
            
            // Fallback: derive hard/soft from raw prerequisites if not yet computed
            // (same logic as treeViewerUI.js C++ bridge)
            if (hardPrereqs.length === 0 && softPrereqs.length === 0 && prereqs.length > 0) {
                if (prereqs.length === 1) {
                    hardPrereqs = prereqs.slice();
                } else {
                    hardPrereqs = [prereqs[0]];
                    softPrereqs = prereqs.slice(1);
                    softNeeded = 1;
                }
            }
            
            // Check hard prereqs: ALL must be mastered
            var allHardMet = hardPrereqs.every(isPrereqMastered);
            
            // Check soft prereqs: at least softNeeded must be mastered
            var softMet = 0;
            for (var si = 0; si < softPrereqs.length; si++) {
                if (isPrereqMastered(softPrereqs[si])) softMet++;
            }
            var softSatisfied = softNeeded === 0 || softMet >= softNeeded;
            
            if ((allHardMet && softSatisfied) || node.openedByKnownChild) {
                if (node.state === 'locked') {
                    node.state = 'available';
                    changedCount++;
                    console.log('[SpellLearning] Node ' + (node.name || node.id) + ' now available (' +
                        (allHardMet && softSatisfied ? 'hard/soft prereqs met' : 'a spell it leads to is known') + ')');
                }
            } else {
                // Prerequisites not met - should be locked (but preserve 'learning' and 'unlocked' states)
                if (node.state !== 'locked' && node.state !== 'unlocked' && node.state !== 'learning') {
                    node.state = 'locked';
                    changedCount++;
                    console.log('[SpellLearning] Node ' + (node.name || node.id) + ' locked (prereqs not met: hard=' + 
                        (allHardMet ? 'ok' : 'FAIL') + ', soft=' + softMet + '/' + softNeeded + ')');
                }
            }
        }
    });
    
    // A target opened or closed by a known higher spell costs a different XP now
    if (typeof RequiredXPSync !== 'undefined') RequiredXPSync.sync();

    return changedCount;
}

// Callback when we receive the list of player's known spells
/**
 * Every member of a duplicate group (a kept spell and the records the scan marked
 * duplicateOf it) known when one of them is, so the tree's node reads as learned
 * whichever record the save holds.
 * @param {Set} known - formIds the player knows; added to in place
 */
function markKnownCopies(known) {
    var spells = (state.lastSpellData && state.lastSpellData.spells) || [];
    var groups = {};
    for (var i = 0; i < spells.length; i++) {
        var kept = spells[i].duplicateOf;
        if (!kept) continue;
        if (!groups[kept]) groups[kept] = [kept];
        groups[kept].push(spells[i].formId);
    }
    for (var keptId in groups) {
        if (!groups.hasOwnProperty(keptId)) continue;
        var members = groups[keptId];
        var any = false;
        for (var m = 0; m < members.length && !any; m++) any = known.has(members[m]);
        if (!any) continue;
        for (var a = 0; a < members.length; a++) known.add(members[a]);
    }
}

/**
 * Keep the school skills C++ sends with the known spells (schoolSkills:
 * { Alteration: 15, ... }); only finite numbers are kept. Anything else
 * (an older DLL sends none) leaves state.playerSkills as it was.
 * @param {*} skills
 * @returns {boolean} whether state.playerSkills changed
 */
function takePlayerSkills(skills) {
    if (!skills || typeof skills !== 'object' || Array.isArray(skills)) return false;
    var next = {}, any = false;
    for (var school in skills) {
        if (!skills.hasOwnProperty(school)) continue;
        var v = skills[school];
        if (typeof v === 'number' && isFinite(v)) { next[school] = v; any = true; }
    }
    if (!any) return false;
    var prev = state.playerSkills, changed = !prev;
    if (prev) {
        for (var k in next) if (next.hasOwnProperty(k) && prev[k] !== next[k]) changed = true;
        for (var p in prev) if (prev.hasOwnProperty(p) && !next.hasOwnProperty(p)) changed = true;
    }
    state.playerSkills = next;
    return changed;
}

window.onPlayerKnownSpells = function(dataStr) {
    console.log('[SpellLearning] Received player known spells');
    try {
        var data = typeof dataStr === 'string' ? JSON.parse(dataStr) : dataStr;
        var knownSpells = data.knownSpells || [];
        
        // Also get the weakened spells list (early-learned spells that aren't mastered)
        var weakenedSpells = data.weakenedSpells || [];
        
        console.log('[SpellLearning] Player knows ' + knownSpells.length + ' spells (' + 
                    weakenedSpells.length + ' are weakened/early-learned)');
        
        // Store in state for reference
        state.playerKnownSpells = new Set(knownSpells);
        // Another plugin's copy of a spell (the scan's duplicateOf) known from before the
        // copies were merged is that spell, as C++ counts it (ProgressionManagerCopies.cpp)
        markKnownCopies(state.playerKnownSpells);
        state.weakenedSpells = new Set(weakenedSpells);  // Track which are weakened
        // The player's school skills, for the skill tier filter (isNodeAbovePlayerSkillTier);
        // a change redraws the tree below even when no spell's state changed
        var tierSkillsChanged = takePlayerSkills(data.schoolSkills) && !!settings.hideAboveSkillTier;

        // Update tree node states if tree is loaded
        if (state.treeData && state.treeData.nodes) {
            var masteredCount = 0;
            var learningCount = 0;
            var alreadyKnownCount = 0;
            var relockedCount = 0;
            
            // ZERO PASS: Check for spells marked as "unlocked" that player doesn't actually have
            // This can happen if spell was removed via console, mod conflict, or save corruption
            state.treeData.nodes.forEach(function(node) {
                // Only check nodes marked as unlocked
                if (node.state !== 'unlocked') return;

                // Use canonical formId for duplicates
                var canonId = getCanonicalFormId(node);
                // If player doesn't have this spell, relock it
                if (!state.playerKnownSpells.has(canonId) && !state.playerKnownSpells.has(node.formId)) {
                    // Root nodes go to "available" (always learnable), others go to "locked"
                    var newState = node.isRoot ? 'available' : 'locked';
                    
                    console.warn('[SpellLearning] RELOCK: ' + (node.name || node.formId) + 
                                 ' was marked unlocked but player does not have spell -> ' + newState);
                    
                    // Reset state
                    node.state = newState;
                    
                    // Clear progress data (use canonical ID so duplicates share state)
                    if (state.spellProgress[canonId]) {
                        state.spellProgress[canonId].unlocked = false;
                        state.spellProgress[canonId].xp = 0;
                    }

                    // Sync visual state to all duplicate siblings
                    syncDuplicateState(node);

                    relockedCount++;
                }
            });
            
            if (relockedCount > 0) {
                console.log('[SpellLearning] Relocked ' + relockedCount + ' spells that player no longer has');
            }
            
            // First pass: Determine correct state for each known spell
            state.treeData.nodes.forEach(function(node) {
                // Use canonical formId for duplicate nodes
                var canonId = getCanonicalFormId(node);

                // Skip if not in player's known spells (check both canonical and actual formId)
                if (!state.playerKnownSpells.has(canonId) && !state.playerKnownSpells.has(node.formId)) {
                    return;
                }

                // Check if this spell is currently being LEARNED (active target, early-learned)
                if (isSpellLearning(canonId) || isSpellLearning(node.formId)) {
                    // LEARNING (early-learned, not mastered) - keep available, NOT unlocked
                    // Player has the spell (weakened) but children stay locked
                    if (node.state === 'locked') {
                        node.state = 'available';
                    }
                    // Never set to 'unlocked' for learning spells
                    if (node.state === 'unlocked') {
                        node.state = 'available';  // Fix invalid state
                        console.warn('[SpellLearning] Fixed ' + (node.name || node.formId) + ' - was unlocked while still learning');
                    }
                    // Sync visual state to all duplicate siblings
                    syncDuplicateState(node);

                    learningCount++;
                    var progress = state.spellProgress[canonId];
                    var pct = progress ? ((progress.xp / progress.required) * 100).toFixed(0) : '?';
                    console.log('[SpellLearning] ' + (node.name || node.formId) + ' is LEARNING (' + pct + '%) - children stay locked');
                } else {
                    // Player HAS the spell and it's NOT actively being learned
                    // This means they either:
                    // 1. Mastered it through our system (100% XP)
                    // 2. Already had it from vanilla/console/other mods
                    // Either way, it should count as UNLOCKED
                    
                    if (node.state !== 'unlocked') {
                        node.state = 'unlocked';
                        
                        // Also ensure progress data marks it as unlocked (use canonical ID)
                        if (!state.spellProgress[canonId]) {
                            // No progress data - spell from other source, create entry
                            state.spellProgress[canonId] = {
                                xp: 100,
                                required: 100,
                                unlocked: true,
                                ready: true
                            };
                            alreadyKnownCount++;
                            console.log('[SpellLearning] ' + (node.name || node.formId) + ' - ALREADY KNOWN (vanilla/console/other)');
                        } else if (!state.spellProgress[canonId].unlocked) {
                            // Has partial progress but not marked unlocked - player got it another way
                            state.spellProgress[canonId].unlocked = true;
                            state.spellProgress[canonId].xp = state.spellProgress[canonId].required || 100;
                            alreadyKnownCount++;
                            console.log('[SpellLearning] ' + (node.name || node.formId) + ' - marked UNLOCKED (player already has)');
                        } else {
                            masteredCount++;
                            console.log('[SpellLearning] ' + (node.name || node.formId) + ' is MASTERED');
                        }

                        // Sync visual state to all duplicate siblings
                        syncDuplicateState(node);
                    } else {
                        masteredCount++;
                    }
                }
            });
            
            // Second pass: Recalculate availability for all nodes
            // Spells that are unlocked (mastered OR already-known) can unlock children
            var availableCount = recalculateNodeAvailability();
            if (typeof NewSpells !== 'undefined') NewSpells.compare();
            
            console.log('[SpellLearning] Mastered: ' + masteredCount + ', Already Known: ' + alreadyKnownCount + 
                        ', Learning: ' + learningCount + ', Relocked: ' + relockedCount + 
                        ', Availability updated: ' + availableCount);
            
            // Re-render tree and update counts - on an opening, only if the
            // states differ from what the tree showed (OpenRefreshGate)
            // Use SmartRenderer which delegates to active renderer (SVG or Canvas)
            // The gate is asked first in any case: it counts the replies of an opening
            var statesChanged = typeof OpenRefreshGate === 'undefined' || OpenRefreshGate.reply();
            if (statesChanged || tierSkillsChanged) {
                if (typeof SmartRenderer !== 'undefined' && SmartRenderer.refresh) {
                    SmartRenderer.refresh();
                } else {
                    WheelRenderer.render();
                }
                WheelRenderer.updateNodeStates();
            }
            
            // Count all unlocked spells (mastered via our system OR already known)
            updateUnlockedCount();
        }
    } catch (e) {
        console.error('[SpellLearning] Failed to parse player known spells:', e);
    }
};

window.onPrismaReady = function(version) {
    console.log('[SpellLearning] Prisma connection established');
    // The plugin's own version (index.html carries none, so a release cannot leave an old one there),
    // at the foot of Settings: its row stays hidden until the version is known
    var versionTag = document.querySelector('.version-tag');
    if (versionTag && version) {
        versionTag.textContent = 'Librarian ' + version;
        var versionRow = document.getElementById('settingsVersion');
        if (versionRow) versionRow.classList.remove('hidden');
    }
    // Only the game calls this, and the plugin creates the view hidden without
    // telling the page (onPanelHiding comes only after a first open and close).
    // Left "visible", the tree loaded below would start its render loop and the
    // heart, globe and stars would be drawn 15 times a second behind the game
    // until the panel was first opened - minutes of it. startRenderLoop checks this.
    if (!window._panelShownOnce) {
        window._panelVisible = false;
        // Endless CSS animations paused as onPanelHiding pauses them (patch-ui.css)
        if (document.body) document.body.classList.add('panel-hidden');
    }
    if (!window.callCpp) return;

    // C++ calls this once, and it is the only thing that asks for the saved
    // tree. It used to run unguarded, so one throw anywhere above that request
    // - a missing element, say - left the player looking at an empty
    // panel with no error and nothing to retry. Each step now stands alone,
    // and the tree is asked for first.
    var step = function(what, fn) {
        try { fn(); } catch (e) {
            console.error('[SpellLearning] Startup step "' + what + '" failed: ' + (e && e.message ? e.message : e));
        }
    };

    // The order is the one this has always used: the config is asked for
    // first so the player's settings have a head start on the tree that will
    // read them. Only the guards are new - before them, a throw in the status
    // line meant LoadSpellTree was never reached at all.
    step('status', function() {
        // Keyed, so the late switch to the saved language re-labels it
        if (typeof updateScanStatus === 'function') updateScanStatus(t('scanner.readyToScan'), '', 'scanner.readyToScan');
        setStatusIcon('*');
    });
    step('load config', function() { window.callCpp('LoadUnifiedConfig', ''); });
    step('load prompt', function() { window.callCpp('LoadPrompt', ''); });
    // loadTreeData() calls GetProgress and GetPlayerKnownSpells once the tree
    // arrives; do not ask for them here or the two races collide.
    step('load tree', function() { window.callCpp('LoadSpellTree', ''); });
};

// Track panel visibility state
window._panelVisible = true;

// Called when panel becomes visible (from C++)
window.onPanelShowing = function() {
    console.log('[SpellLearning] Panel showing - resuming rendering');
    window._panelVisible = true;
    window._panelShownOnce = true;
    if (document.body) document.body.classList.remove('panel-hidden');   // CSS animations run again (patch-ui.css)
    // The build at game start, if it is building: its progress modal is shown and covers the panel (autoBuild.js)
    if (typeof AutoBuild !== 'undefined') AutoBuild.onPanelShowing();

    if (typeof PreReqMaster !== 'undefined' && PreReqMaster.resumePreview) PreReqMaster.resumePreview();
    // The fallback tree (no CanvasRenderer), if it is the one in use (not hidden by treeLoad.js)
    if (typeof TrustedRenderer !== 'undefined' && TrustedRenderer.canvas && TrustedRenderer.canvas.style.display !== 'none') {
        TrustedRenderer._startLoop();
    }
    // A design page left unpainted while hidden: its idle timer goes on (frames paint it on the tree tab)
    if (typeof TreeStyle !== 'undefined' && TreeStyle._pageIdleLater && TreeStyle.tokens && TreeStyle.tokens.pageColor) {
        TreeStyle._pageIdleLater();
    }

    // Progress and known spells are asked for below, to catch XP gained while
    // the panel was hidden; their replies repaint the tree if anything changed
    var fetching = !!(window.callCpp && state.treeData);

    // Resume render loop; repaint now only if the replies will not decide it
    // (OpenRefreshGate: most openings change nothing, and a repaint is a slow frame)
    if (typeof CanvasRenderer !== 'undefined') {
        if (CanvasRenderer.startRenderLoop) {
            CanvasRenderer.startRenderLoop();
        }
        var held = fetching && typeof OpenRefreshGate !== 'undefined' && OpenRefreshGate.hold();
        if (!held) CanvasRenderer._needsRender = true;
    }
    // Resume TreeGrowth if it was visible before hiding
    if (typeof TreeGrowth !== 'undefined' && TreeGrowth._visible) {
        TreeGrowth._startRenderLoop();
        TreeGrowth._markDirty();
    }
    // Resume TreePreview if it was visible before hiding
    if (typeof TreePreview !== 'undefined' && TreePreview._visible) {
        TreePreview._startRenderLoop();
        TreePreview._markDirty();
    }

    // Spells unlocked while hidden (the replies below are compared too)
    if (typeof NewSpells !== 'undefined') NewSpells.onShow();

    // Re-fetch progress and known spells from C++ to catch any XP gained while panel was hidden
    if (fetching) {
        console.log('[SpellLearning] Panel showing - syncing progress from C++');
        window.callCpp('GetProgress', '');
        window.callCpp('GetPlayerKnownSpells', '');
    }

    // Refresh renderers - unless the known-spells reply is on its way: it
    // refreshes them itself (onPlayerKnownSpells), and doing it here too was
    // a second full refresh on the frame the panel opened
    if (!fetching) {
        if (typeof SmartRenderer !== 'undefined' && SmartRenderer.refresh) {
            SmartRenderer.refresh();
        }
        if (typeof WheelRenderer !== 'undefined') {
            WheelRenderer.updateNodeStates();
        }
    }

    // Refresh selected node details panel if a node is selected
    if (state.selectedNode && typeof showSpellDetails === 'function') {
        showSpellDetails(state.selectedNode);
    }
};

// Called before panel hides (from C++)
window.onPanelHiding = function() {
    console.log('[SpellLearning] Panel hiding - stopping rendering');
    window._panelVisible = false;
    if (typeof dismissFindSpell === 'function') dismissFindSpell();   // closed by the hotkey too
    if (typeof ResetConfirm !== 'undefined') ResetConfirm.disarm();   // an armed Reset is not armed on reopening
    if (typeof PanelOpenSetting !== 'undefined' && PanelOpenSetting.cancelListening) PanelOpenSetting.cancelListening();   // no hotkey capture left waiting
    if (document.body) document.body.classList.add('panel-hidden');   // CSS animations pause (patch-ui.css)
    // What the tree shows now: opening again repaints it only if that changed
    if (typeof OpenRefreshGate !== 'undefined') OpenRefreshGate.onHide();
    if (typeof NewSpells !== 'undefined') NewSpells.onHide();   // what is unlocked now: news next time

    // Stop ALL render loops, animations and background timers to free CPU
    if (typeof SelectSkin !== 'undefined' && SelectSkin.close) SelectSkin.close();
    if (typeof TreeCamera !== 'undefined' && TreeCamera.cancel) TreeCamera.cancel();
    if (typeof TreeAnimation !== 'undefined' && TreeAnimation.stop) TreeAnimation.stop();
    if (typeof TreeShapeExtras !== 'undefined' && TreeShapeExtras.markStale) TreeShapeExtras.markStale();
    if (typeof BlacklistByPlugin !== 'undefined' && BlacklistByPlugin.clearTimers) BlacklistByPlugin.clearTimers();
    if (typeof SimilarSpellsFinder !== 'undefined' && SimilarSpellsFinder.clearTimers) SimilarSpellsFinder.clearTimers();
    if (typeof StartingSpellsModal !== 'undefined' && StartingSpellsModal._clearSearchTimer) StartingSpellsModal._clearSearchTimer();
    if (typeof TreeShapePanel !== 'undefined' && TreeShapePanel._flushDeferredSave) TreeShapePanel._flushDeferredSave();
    // CanvasRenderer (main tree view - canvasRendererV2)
    if (typeof CanvasRenderer !== 'undefined' && CanvasRenderer.stopRenderLoop) {
        CanvasRenderer.stopRenderLoop();
    }
    // A drag held while the panel closes gets its release in the game, not here:
    // without this the tree would follow the cursor when the panel comes back
    if (typeof CanvasRenderer !== 'undefined' && CanvasRenderer.releasePointer) {
        CanvasRenderer.releasePointer('panel hidden');
    }
    // The cursor is gone with the panel: nothing is hovered or previewed when it
    // comes back, the selected card (or the empty panel) is what shows
    if (typeof CanvasRenderer !== 'undefined' && CanvasRenderer.canvas && CanvasRenderer._setHoveredNode) {
        CanvasRenderer._setHoveredNode(null, null);
    }
    if (typeof DetailsPeek !== 'undefined') DetailsPeek.reset();
    // TreeGrowth preview canvas
    if (typeof TreeGrowth !== 'undefined' && TreeGrowth._stopRenderLoop) {
        TreeGrowth._stopRenderLoop();
    }
    // PreReq Master's preview loop ran on for good once started
    if (typeof PreReqMaster !== 'undefined' && PreReqMaster.pausePreview) {
        PreReqMaster.pausePreview();
    }
    // The fallback tree's loop (treeLoad.js, no CanvasRenderer) ran on for good
    if (typeof TrustedRenderer !== 'undefined' && TrustedRenderer._stopLoop) TrustedRenderer._stopLoop();
    // TreePreview canvas
    if (typeof TreePreview !== 'undefined' && TreePreview._stopRenderLoop) {
        TreePreview._stopRenderLoop();
    }

    // Edit mode stays on while the panel is closed: its prerequisite changes reach C++ now,
    // before the player reads a tome (EditMode.commitPrerequisites)
    if (typeof EditMode !== 'undefined' && EditMode.commitPrerequisites) EditMode.commitPrerequisites();

    // Auto-save settings when panel closes (a pending autosave goes out with it, saveSettings)
    if (typeof saveSettings === 'function') {
        saveSettings();
    }
};