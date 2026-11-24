/**
 * Scanner Presets Module
 * Save/load/delete/rename user configurations for the spell scanner.
 *
 * Captures: TreePreviewSun.settings,
 *           TreePreviewFlat.settings, TreePreview.activeMode,
 *           TreeCore globe position, TreeGrowthClassic.settings
 *
 * Stored in UnifiedConfig.json via the global `scannerPresets` object.
 *
 * Depends on:
 * - modules/state.js (settings, scannerPresets)
 * - modules/settingsPanel.js (autoSaveSettings)
 * - modules/treePreview.js (TreePreview)
 * - modules/treePreviewSun.js (TreePreviewSun)
 * - modules/treePreviewFlat.js (TreePreviewFlat)
 * - modules/treeCore.js (TreeCore)
 * - modules/classic/classicMain.js (TreeGrowthClassic)
 * - modules/treeGrowth.js (TreeGrowth)
 *
 * Exports (global):
 * - initializeScannerPresets()
 * - updateScannerPresetsUI()
 * - saveScannerPreset(name)
 * - applyScannerPreset(name)
 * - deleteScannerPreset(name)
 * - renameScannerPreset(oldName, newName)
 * - promptSaveScannerPreset()
 */

// Track which preset was last applied (for active highlighting)
var _activeScannerPreset = '';
var _scannerPresetsInitialized = false;

// =============================================================================
// INITIALIZATION
// =============================================================================

function initializeScannerPresets() {
    if (_scannerPresetsInitialized) return;

    var saveBtn = document.getElementById('saveScannerPresetBtn');
    if (saveBtn) {
        saveBtn.addEventListener('click', function() {
            promptSaveScannerPreset();
        });
    }

    _scannerPresetsInitialized = true;

    // NOTE: LoadPresets is NOT called here anymore.
    // It's triggered from onUnifiedConfigLoaded (in settingsPanel.js) AFTER the active
    // preset name is loaded from config and any legacy migration is complete.
    if (!window.callCpp) {
        updateScannerPresetsUI();
    }

    console.log('[ScannerPresets] Initialized');
}

// =============================================================================
// SAVE PRESET
// =============================================================================

function promptSaveScannerPreset() {
    showPresetNamePrompt('Save Scanner Preset', function(name) {
        // Check for duplicate — overwrite without confirmation since user typed the name
        saveScannerPreset(name);
    }, 'presets.saveScanner');
}

function saveScannerPreset(name) {
    var preset = {
        name: name,
        created: Date.now(),
        settings: captureScannerSettings()
    };
    scannerPresets[name] = preset;
    _activeScannerPreset = name;
    // The panel now matches this preset: later changes are compared with it (settingsPanel.js saveTo)
    window._treeShapePresetCapture = JSON.stringify(preset.settings);

    // Save as individual file via C++
    if (window.callCpp) {
        window.callCpp('SavePreset', JSON.stringify({
            type: 'scanner',
            name: name,
            data: preset
        }));
    }

    // Save active preset name to unified config
    if (typeof autoSaveSettings === 'function') {
        autoSaveSettings();
    }

    updateScannerPresetsUI();
    console.log('[ScannerPresets] Saved preset file:', name);
}

/**
 * Everything a scanner preset holds, as the panel has it now. Also what the unified
 * config keeps as the player's current tree settings (settingsPanel.js treeShapeCurrent),
 * so a restart does not hand them back to the preset (1.11.0).
 * @returns {Object}
 */
function captureScannerSettings() {
    var s = {};

    // Root Base — Sun mode
    if (typeof TreePreviewSun !== 'undefined') {
        s.sunSettings = JSON.parse(JSON.stringify(TreePreviewSun.settings));
    }

    // Root Base — Flat mode
    if (typeof TreePreviewFlat !== 'undefined') {
        s.flatSettings = JSON.parse(JSON.stringify(TreePreviewFlat.settings));
    }

    // Active preview mode
    if (typeof TreePreview !== 'undefined') {
        s.activeMode = TreePreview.activeMode;
    }

    // Core Settings — Globe position
    if (typeof TreeCore !== 'undefined') {
        s.globeX = TreeCore.globeX;
        s.globeY = TreeCore.globeY;
        s.globeRadius = TreeCore.globeRadius;
    }

    // Classic Growth settings
    if (typeof TreeGrowthClassic !== 'undefined') {
        s.classicSettings = JSON.parse(JSON.stringify(TreeGrowthClassic.settings));
    }

    // The Classic builder options a player sets (Type grouping, Tiers by Magicka
    // cost): kept in the global settings, carried by the preset too
    if (typeof TreeBuilderSetting !== 'undefined') {
        TreeBuilderSetting.saveTo(s);
    }

    // Tree Growth active mode (Classic, the one builder)
    if (typeof TreeGrowth !== 'undefined') {
        s.treeGrowthActiveMode = TreeGrowth.activeMode;
    }

    // Pre Req Master (lock) settings
    if (typeof PreReqMaster !== 'undefined') {
        s.prmEnabled = PreReqMaster.isEnabled();
        s.prmSettings = PreReqMaster.getSettings();
    }
    // The tree number is the player's, not a look a preset carries (TreeBuilderSetting keeps it in the config)
    delete s.treeSeed;
    return s;
}

/**
 * Whether saved tree settings marked unchanged (treeShapeFollows, settingsPanel.js) belong to the
 * preset just applied: then they are that preset's values and are not put back on top of it.
 * @param {string|null} follows - the preset name saved with them; null when they were changed
 * @param {string} appliedKey
 * @returns {boolean}
 */
function treeShapeFollowsPreset(follows, appliedKey) {
    if (!follows || !appliedKey) return false;
    return String(follows).toLowerCase() === String(appliedKey).toLowerCase();
}

// =============================================================================
// APPLY PRESET
// =============================================================================

/**
 * @param {string} name
 * @param {Object} [opts] - { atStart: true } from onPresetsLoaded: no save yet (the player's own
 *   settings go on top first, then one save), and a pending restore is left to it
 */
function applyScannerPreset(name, opts) {
    var preset = scannerPresets[name];
    if (!preset || !preset.settings) {
        console.warn('[ScannerPresets] Preset not found:', name);
        return;
    }
    var atStart = !!(opts && opts.atStart);
    console.log('[ScannerPresets] Applying preset:', name);
    applyScannerSettings(preset.settings);
    _activeScannerPreset = name;
    // What the preset gives, to tell later whether the player changed anything (settingsPanel.js saveTo)
    window._treeShapePresetCapture = JSON.stringify(captureScannerSettings());
    // A preset picked by the player replaces the settings kept from last time
    if (!atStart) {
        window._treeShapeRestored = true;
        window._treeShapeSaved = null;
    }
    updateScannerPresetsUI();
    if (!atStart && typeof autoSaveSettings === 'function') {
        autoSaveSettings();
    }
    console.log('[ScannerPresets] Applied preset:', name);
}

/**
 * Put saved scanner settings (a preset's, or the config's treeShapeCurrent) on the
 * panel, controls included. Leaves the active preset's name alone.
 * @param {Object} s - captureScannerSettings() output
 */
function applyScannerSettings(s) {
    if (!s) return;

    // An older preset's treeGeneration block is ignored (nothing reads it since 2026-09-28)

    // --- Root Base — Sun mode ---
    if (s.sunSettings && typeof TreePreviewSun !== 'undefined') {
        // A preset from before point spacing was a setting: the default, not the previous preset's
        if (!('gridReference' in s.sunSettings)) TreePreviewSun.settings.gridReference = TreePreviewSun.GRID_REFERENCE_SIZE;
        _deepCopy(s.sunSettings, TreePreviewSun.settings);
        _updateDragInputs({
            'tpSunRingTier': TreePreviewSun.settings.ringTier,
            'tpSunNodeSize': TreePreviewSun.settings.nodeSize,
            'tpSunRoots': TreePreviewSun.settings.rootsPerSchool,
            'tpSunGrid': TreePreviewSun.settings.gridDensity,
            'tpSunTiers': TreePreviewSun.settings.tierDensity,
            'tpSunClump': TreePreviewSun.settings.rootClumping,
            'tpSunRand': TreePreviewSun.settings.rootRandomness
        });
        // Update grid type toggle buttons
        _updateToggleButtons('tpSunGrid', TreePreviewSun.settings.gridType);
        // Update section split buttons
        _updatePairButtons('tpSunSplitEqual', 'tpSunSplitProp', !TreePreviewSun.settings.proportional);
        // Update growth direction buttons
        _updatePairButtons('tpSunGrowOut', 'tpSunGrowInvert', !TreePreviewSun.settings.invertGrowth);
    }

    // --- Root Base — Flat mode ---
    if (s.flatSettings && typeof TreePreviewFlat !== 'undefined') {
        _deepCopy(s.flatSettings, TreePreviewFlat.settings);
        _updateDragInputs({
            'tpFlatNodeSize': TreePreviewFlat.settings.nodeSize,
            'tpFlatRoots': TreePreviewFlat.settings.rootsPerSchool
        });
    }

    // --- Active preview mode ---
    if (s.activeMode && typeof TreePreview !== 'undefined' && TreePreview.switchMode) {
        TreePreview.switchMode(s.activeMode);
    }

    // --- Core Settings — Globe ---
    if (typeof TreeCore !== 'undefined') {
        if (s.globeX !== undefined) TreeCore.globeX = s.globeX;
        if (s.globeY !== undefined) TreeCore.globeY = s.globeY;
        if (s.globeRadius !== undefined) TreeCore.globeRadius = s.globeRadius;
        if (TreeCore._updateSliders) TreeCore._updateSliders();
        if (TreeCore._markDirty) TreeCore._markDirty();
    }

    // --- Classic Growth ---
    if (s.classicSettings && typeof TreeGrowthClassic !== 'undefined') {
        // Options newer than the preset: their defaults, not the previous preset's (1.11.0)
        if (!('forwardOnly' in s.classicSettings)) TreeGrowthClassic.settings.forwardOnly = true;
        if (!('avoidCrossing' in s.classicSettings)) TreeGrowthClassic.settings.avoidCrossing = false;
        _deepCopy(s.classicSettings, TreeGrowthClassic.settings);
        _updateDragInputs({
            'tgClassicOpacity': TreeGrowthClassic.settings.ghostOpacity,
            'tgClassicNodeSize': TreeGrowthClassic.settings.nodeRadius,
            'tgClassicSpread': TreeGrowthClassic.settings.spread,
            'tgClassicRadialBias': TreeGrowthClassic.settings.radialBias,
            'tgClassicCenterMask': TreeGrowthClassic.settings.centerMask
        });
        // Spell matching toggle needs special handling
        _updateClassicMatchButtons(TreeGrowthClassic.settings.spellMatching);
        // The tier zone chart reads the same settings (classicSettings.js): show the preset's zones
        if (typeof ClassicSettings !== 'undefined' && ClassicSettings.refreshTierChart) ClassicSettings.refreshTierChart();
    }

    // --- Classic builder options (Type grouping, Tiers by Magicka cost) ---
    // A preset from before they were saved gets the defaults (1.0, off), so a
    // preset gives the same build whatever was set before it
    if (typeof TreeBuilderSetting !== 'undefined') {
        TreeBuilderSetting.loadFrom(s, { keepSeed: true });
    }

    // --- Tree Growth active mode ---
    if (s.treeGrowthActiveMode && typeof TreeGrowth !== 'undefined' && TreeGrowth.switchMode) {
        TreeGrowth.switchMode(s.treeGrowthActiveMode);
    }

    // --- Pre Req Master (lock) settings ---
    if (typeof PreReqMaster !== 'undefined' && s.prmSettings) {
        _applyPrmSettings(s.prmSettings, s.prmEnabled);
    }

    // --- Mark all canvases dirty ---
    if (typeof TreePreview !== 'undefined' && TreePreview._markDirty) {
        TreePreview._markDirty();
    }
    // A built tree is laid out again for the settings it now has (live preview), before the redraw
    if (typeof TreeGrowthClassic !== 'undefined' && TreeGrowthClassic._relayoutSoon) TreeGrowthClassic._relayoutSoon();
    if (typeof TreeGrowth !== 'undefined' && TreeGrowth._markDirty) {
        TreeGrowth._markDirty();
    }
}

// =============================================================================
// DELETE PRESET
// =============================================================================

function deleteScannerPreset(name, deleteBtn) {
    if (!scannerPresets[name]) return;

    // Cannot delete the default (oldest) preset
    if (name === _getDefaultPresetKey()) return;

    // Second-click confirmation: first click arms, second click deletes
    if (!deleteBtn || deleteBtn.getAttribute('data-armed') !== 'true') {
        // Arm the button — change to red confirm state
        if (deleteBtn) {
            deleteBtn.setAttribute('data-armed', 'true');
            deleteBtn.classList.add('armed');
            setI18n(deleteBtn, 'presets.deleteConfirm', null, 'Click again to delete', 'title');
            // Auto-disarm after 2 seconds
            setTimeout(function() {
                deleteBtn.removeAttribute('data-armed');
                deleteBtn.classList.remove('armed');
                setI18n(deleteBtn, 'presets.delete', null, 'Delete preset', 'title');
            }, 2000);
        }
        return;
    }

    delete scannerPresets[name];

    // Delete the preset file via C++
    if (window.callCpp) {
        window.callCpp('DeletePreset', JSON.stringify({ type: 'scanner', name: name }));
    }

    if (_activeScannerPreset === name) {
        _activeScannerPreset = '';
        // No preset to follow any more: the panel's settings are the player's own (kept on restart)
        window._treeShapePresetCapture = null;
    }

    updateScannerPresetsUI();

    if (typeof autoSaveSettings === 'function') {
        autoSaveSettings();
    }

    console.log('[ScannerPresets] Deleted preset file:', name);
}

// =============================================================================
// RENAME PRESET
// =============================================================================

function renameScannerPreset(oldName, newName) {
    if (!newName || newName.trim() === '' || !scannerPresets[oldName]) return;
    newName = newName.trim();

    if (newName === oldName) return;

    // Cannot rename away from "Default"
    if (oldName === _getDefaultPresetKey()) {
        updateScannerPresetsUI();
        return;
    }

    // Cannot rename to "Default" (reserved)
    if (newName.toLowerCase() === SCANNER_PRESET_DEFAULT_NAME.toLowerCase()) {
        updateScannerPresetsUI();
        return;
    }

    // Check duplicate by file: Windows ignores case and the DLL sanitizes the name, so "fire"
    // or "Fire." would overwrite "Fire"'s file. A case-only rename of the preset itself is no clash.
    // C++ refuses to replace another preset's file unless told the player confirmed it
    var clash = _findPresetKeySameFile(scannerPresets, newName);
    var overwrite = false;
    if (clash && clash !== oldName) {
        if (!confirm(t('scannerPresets.overwriteConfirm', {name: clash}))) {
            updateScannerPresetsUI();
            return;
        }
        delete scannerPresets[clash];
        overwrite = true;
        // The replaced preset is gone: not the active one any more (as its delete does)
        if (_activeScannerPreset === clash) { _activeScannerPreset = ''; window._treeShapePresetCapture = null; }
    }

    var preset = scannerPresets[oldName];
    preset.name = newName;
    scannerPresets[newName] = preset;
    delete scannerPresets[oldName];

    // One call: C++ writes the new file and deletes the old one only once that worked
    // (a DeletePreset then SavePreset lost both when the save was refused or failed)
    if (window.callCpp) {
        window.callCpp('RenamePreset', JSON.stringify({ type: 'scanner', oldName: oldName, newName: newName, data: preset,
            overwrite: overwrite }));
    }

    if (_activeScannerPreset === oldName) {
        _activeScannerPreset = newName;
    }

    updateScannerPresetsUI();

    if (typeof autoSaveSettings === 'function') {
        autoSaveSettings();
    }

    console.log('[ScannerPresets] Renamed preset:', oldName, '->', newName);
}

// =============================================================================
// UI RENDERING
// =============================================================================

function updateScannerPresetsUI() {
    var row = document.getElementById('scannerPresetsRow');
    var chipsContainer = document.getElementById('scannerPresetChips');
    if (!row || !chipsContainer) return;

    var keys = Object.keys(scannerPresets);
    var divider = row.querySelector('.scanner-presets-divider');

    // Show/hide the divider + chips when empty (row always visible for Save button)
    if (divider) divider.style.display = keys.length > 0 ? '' : 'none';
    chipsContainer.style.display = keys.length > 0 ? '' : 'none';

    // Rebuild chips
    chipsContainer.innerHTML = '';

    // Find the oldest preset (default) — it cannot be deleted
    var defaultKey = _getDefaultPresetKey();

    for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var preset = scannerPresets[key];
        var chipName = preset.name || key;
        var isDefault = (key === defaultKey);

        var chip = document.createElement('div');
        chip.className = 'scanner-preset-chip';
        if (key === _activeScannerPreset) {
            chip.className += ' active';
        }
        if (isDefault) {
            chip.className += ' default';
        }

        var nameSpan = document.createElement('span');
        nameSpan.className = 'scanner-preset-name';
        // The shipped presets' names (Default, Easy, Hard) in the panel's language; a player's own as written
        setI18n(nameSpan, 'presets.name.' + String(chipName).toLowerCase(), null, chipName);
        nameSpan.setAttribute('data-preset', key);

        // Single click to apply (reset to baseline)
        nameSpan.addEventListener('click', (function(k) {
            return function() {
                applyScannerPreset(k);
            };
        })(key));

        // Double click to rename (not on Default)
        if (!isDefault) {
            nameSpan.addEventListener('dblclick', (function(k, span) {
                return function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    _startInlineRename(k, span);
                };
            })(key, nameSpan));
        }

        chip.appendChild(nameSpan);

        // Show update button on the active preset (overwrite with current settings)
        if (key === _activeScannerPreset) {
            var updateBtn = document.createElement('span');
            updateBtn.className = 'scanner-preset-update';
            updateBtn.innerHTML = '&#8635;';
            setI18n(updateBtn, 'presets.update', null, 'Update the preset with the current settings', 'title');
            updateBtn.addEventListener('click', (function(k) {
                return function(e) {
                    e.stopPropagation();
                    saveScannerPreset(k);
                };
            })(key));
            chip.appendChild(updateBtn);
        }

        // Only show delete button on non-default presets
        if (!isDefault) {
            var deleteBtn = document.createElement('span');
            deleteBtn.className = 'scanner-preset-delete';
            deleteBtn.textContent = '\u00d7';
            setI18n(deleteBtn, 'presets.delete', null, 'Delete preset', 'title');
            deleteBtn.addEventListener('click', (function(k, btn) {
                return function(e) {
                    e.stopPropagation();
                    deleteScannerPreset(k, btn);
                };
            })(key, deleteBtn));
            chip.appendChild(deleteBtn);
        }

        chipsContainer.appendChild(chip);
    }

    // Sync easy mode chips
    if (typeof updateEasyPresetChips === 'function') updateEasyPresetChips();
}

// =============================================================================
// INLINE RENAME
// =============================================================================

function _startInlineRename(presetKey, nameSpan) {
    var currentName = scannerPresets[presetKey] ? scannerPresets[presetKey].name : presetKey;
    var chip = nameSpan.parentElement;

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'scanner-preset-rename';
    input.value = currentName;

    // Estimate width from current text
    input.style.width = Math.max(60, currentName.length * 7) + 'px';

    nameSpan.style.display = 'none';
    chip.insertBefore(input, nameSpan);
    input.focus();
    input.select();

    var committed = false;

    function commit() {
        if (committed) return;
        committed = true;

        var newName = input.value.trim();
        if (input.parentElement) {
            input.parentElement.removeChild(input);
        }
        nameSpan.style.display = '';

        if (newName && newName !== currentName) {
            renameScannerPreset(presetKey, newName);
        }
    }

    input.addEventListener('blur', commit);
    input.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            commit();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            committed = true;
            if (input.parentElement) {
                input.parentElement.removeChild(input);
            }
            nameSpan.style.display = '';
        }
    });
}

// =============================================================================
// HELPERS
// =============================================================================

var SCANNER_PRESET_DEFAULT_NAME = 'Default';

/**
 * Returns the key of the default preset (named "Default", case-insensitive).
 * The default preset cannot be deleted.
 */
function _getDefaultPresetKey() {
    var keys = Object.keys(scannerPresets);
    for (var i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === SCANNER_PRESET_DEFAULT_NAME.toLowerCase()) {
            return keys[i];
        }
    }
    return null;
}

/**
 * Deep copy source object properties into target (preserves target's structure).
 * Handles nested objects such as the Classic settings' tierZones.
 */
function _deepCopy(source, target) {
    if (!source || !target) return;
    for (var key in source) {
        if (!source.hasOwnProperty(key)) continue;
        if (source[key] !== null && typeof source[key] === 'object' && !Array.isArray(source[key])) {
            if (!target[key] || typeof target[key] !== 'object') {
                target[key] = {};
            }
            _deepCopy(source[key], target[key]);
        } else {
            target[key] = source[key];
        }
    }
}

/**
 * Update drag input field values (TreePreviewUtils-style inputs).
 * @param {Object} idValueMap - { elementId: newValue, ... }
 */
function _updateDragInputs(idValueMap) {
    for (var id in idValueMap) {
        if (!idValueMap.hasOwnProperty(id)) continue;
        var field = document.getElementById(id);
        if (field) {
            field.value = idValueMap[id];
        }
    }
}

/**
 * Update grid type toggle buttons (e.g. Naive/Linear/EqualArea/Fibonacci/Square).
 * Looks for buttons with data-grid attribute inside the parent matching the prefix.
 */
function _updateToggleButtons(prefix, activeValue) {
    var buttons = document.querySelectorAll('[data-grid]');
    for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        if (btn.id && btn.id.indexOf('tpSunGrid') === 0) {
            if (btn.getAttribute('data-grid') === activeValue) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        }
    }
}

/**
 * Update a pair of toggle buttons (one active, one off).
 */
function _updatePairButtons(activeId, inactiveId, firstIsActive) {
    var btn1 = document.getElementById(activeId);
    var btn2 = document.getElementById(inactiveId);
    if (!btn1 || !btn2) return;

    var actStyle = 'background:rgba(184,168,120,0.25); color:rgba(184,168,120,0.9);';
    var offStyle = 'background:transparent; color:rgba(184,168,120,0.4);';

    // Preserve the existing base style, just toggle bg/color
    if (firstIsActive) {
        btn1.style.background = 'rgba(184,168,120,0.25)';
        btn1.style.color = 'rgba(184,168,120,0.9)';
        btn2.style.background = 'transparent';
        btn2.style.color = 'rgba(184,168,120,0.4)';
    } else {
        btn2.style.background = 'rgba(184,168,120,0.25)';
        btn2.style.color = 'rgba(184,168,120,0.9)';
        btn1.style.background = 'transparent';
        btn1.style.color = 'rgba(184,168,120,0.4)';
    }
}

/**
 * Restore PRM (Pre Req Master) settings to their UI controls.
 * @param {Object} prmSettings - The saved PRM settings object
 * @param {boolean} prmEnabled - Whether PRM was enabled
 */
function _applyPrmSettings(prmSettings, prmEnabled) {
    // Enable toggle
    var enableToggle = document.getElementById('prmEnabled');
    if (enableToggle && prmEnabled !== undefined) {
        enableToggle.checked = !!prmEnabled;
    }

    // Global lock %
    var globalSlider = document.getElementById('prmGlobalLockSlider');
    var globalValue = document.getElementById('prmGlobalLockValue');
    if (globalSlider && prmSettings.globalLockPercent !== undefined) {
        globalSlider.value = prmSettings.globalLockPercent;
        if (globalValue) globalValue.textContent = prmSettings.globalLockPercent + '%';
        if (typeof updateSliderFillGlobal === 'function') updateSliderFillGlobal(globalSlider);
    }

    // Tier %s
    var tierMap = {
        'prmTierNovice': 'novice',
        'prmTierApprentice': 'apprentice',
        'prmTierAdept': 'adept',
        'prmTierExpert': 'expert',
        'prmTierMaster': 'master'
    };
    if (prmSettings.tierPercents) {
        for (var elId in tierMap) {
            if (!tierMap.hasOwnProperty(elId)) continue;
            var tierKey = tierMap[elId];
            var slider = document.getElementById(elId);
            if (slider && prmSettings.tierPercents[tierKey] !== undefined) {
                slider.value = prmSettings.tierPercents[tierKey];
                var valEl = document.getElementById(elId + 'Value');
                if (valEl) valEl.textContent = prmSettings.tierPercents[tierKey] + '%';
                if (typeof updateSliderFillGlobal === 'function') updateSliderFillGlobal(slider);
            }
        }
    }

    // School distribution
    var schoolDist = document.getElementById('prmSchoolDistribution');
    if (schoolDist && prmSettings.schoolDistribution) {
        schoolDist.value = prmSettings.schoolDistribution;
    }

    // Pool source
    var poolSource = document.getElementById('prmPoolSource');
    if (poolSource && prmSettings.poolSource) {
        poolSource.value = prmSettings.poolSource;
    }

    // Distance slider
    var distSlider = document.getElementById('prmDistanceSlider');
    var distValue = document.getElementById('prmDistanceValue');
    if (distSlider && prmSettings.distance !== undefined) {
        distSlider.value = prmSettings.distance;
        if (distValue) distValue.textContent = prmSettings.distance;
        if (typeof updateSliderFillGlobal === 'function') updateSliderFillGlobal(distSlider);
    }

    // Proximity bias slider
    var proxSlider = document.getElementById('prmProximityBiasSlider');
    var proxValue = document.getElementById('prmProximityBiasValue');
    if (proxSlider && prmSettings.proximityBias !== undefined) {
        var proxPercent = Math.round(prmSettings.proximityBias * 100);
        proxSlider.value = proxPercent;
        if (proxValue) proxValue.textContent = proxPercent + '%';
        if (typeof updateSliderFillGlobal === 'function') updateSliderFillGlobal(proxSlider);
    }

    // Tier constraint checkboxes
    var tierCheckboxes = {
        'prmSameTier': 'sameTier',
        'prmPrevTier': 'prevTier',
        'prmHigherTier': 'higherTier',
        'prmAllowLockedLock': 'allowLockedLock'
    };
    for (var cbId in tierCheckboxes) {
        if (!tierCheckboxes.hasOwnProperty(cbId)) continue;
        var settingKey = tierCheckboxes[cbId];
        var cb = document.getElementById(cbId);
        if (cb && prmSettings[settingKey] !== undefined) {
            cb.checked = !!prmSettings[settingKey];
        }
    }
}

/**
 * Update Classic Growth spell matching 3-way toggle buttons.
 */
function _updateClassicMatchButtons(mode) {
    var modes = ['Simple', 'Layered', 'Smart'];
    for (var i = 0; i < modes.length; i++) {
        var btn = document.getElementById('tgClassicMatch' + modes[i]);
        if (btn) {
            if (modes[i].toLowerCase() === mode) {
                btn.style.background = 'rgba(184,168,120,0.25)';
                btn.style.color = 'rgba(184,168,120,0.9)';
            } else {
                btn.style.background = 'transparent';
                btn.style.color = 'rgba(184,168,120,0.4)';
            }
        }
    }
}

console.log('[ScannerPresets] Loaded');
