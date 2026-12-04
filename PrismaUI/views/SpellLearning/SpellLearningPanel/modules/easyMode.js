/**
 * Easy Mode Module
 *
 * Simplified scanner UI: big preset chips + relay buttons to Complex page.
 * Build/Apply/Clear buttons trigger the same Complex page functions.
 * Status is mirrored from the Complex page's tgStatus (TreeGrowth.setStatusText
 * calls _syncEasyStatus).
 *
 * Depends on:
 * - state.js (scannerPresets)
 * - scannerPresets.js (applyScannerPreset, updateScannerPresetsUI)
 * - treeGrowth.js (TreeGrowth — Build/Apply/Clear handlers)
 */

// =============================================================================
// MODULE STATE
// =============================================================================

var _easySelectedPreset = '';

// Another preset chip was picked while a draft is built: Easy's Build (and the Scan page's
// main button) builds again - the old draft is cleared first, then the picked preset applied.
// Dropped when the draft goes (ScanStage.onDraftChanged calls easyOnDraftChanged).
var _easyPresetPending = false;

/** Easy's Build may rebuild over the built draft (another preset was picked) */
function _easyRebuildReady() {
    var g = (typeof TreeGrowth !== 'undefined') ? TreeGrowth : null;
    return _easyPresetPending && !!g && !!g._treeBuilt && !g._building && !!g._hasSpells;
}

/** Easy's copy of a Complex button's disabled state (its Build also when a rebuild is ready) */
function _easyMirrorDisabled(complexBtn, easyId) {
    if (easyId === 'easyBuildBtn' && _easyRebuildReady()) return false;
    return !!complexBtn.disabled;
}

/** The draft changed (scanStage.js): a cleared draft takes the pending rebuild with it */
function easyOnDraftChanged() {
    if (typeof TreeGrowth === 'undefined' || !TreeGrowth._treeBuilt) _easyPresetPending = false;
}

// =============================================================================
// INITIALIZATION
// =============================================================================

function initializeEasyMode() {
    // Mode toggle buttons
    var modeBtns = document.querySelectorAll('.scanner-mode-btn');
    for (var i = 0; i < modeBtns.length; i++) {
        modeBtns[i].addEventListener('click', function() {
            var mode = this.getAttribute('data-scanner-mode');
            if (mode) switchScannerMode(mode);
        });
    }

    // Relay buttons — click the Complex page equivalents
    var buildBtn = document.getElementById('easyBuildBtn');
    if (buildBtn) {
        buildBtn.addEventListener('click', function() {
            // Another preset over a built draft: the old draft goes first, which turns Build on again
            if (_easyRebuildReady()) {
                var tgClear = document.getElementById('tgClearBtn');
                if (tgClear && !tgClear.disabled) tgClear.click();
                // If clearTree() refused (e.g. build/PRM still in flight), keep pending & existing settings intact
                if (typeof TreeGrowth !== 'undefined' && TreeGrowth._treeBuilt) return;
            }
            _easyPresetPending = false;
            // Apply selected preset first
            if (_easySelectedPreset && scannerPresets[_easySelectedPreset]) {
                if (typeof applyScannerPreset === 'function') {
                    applyScannerPreset(_easySelectedPreset);
                }
            }
            // Relay to Complex Build button
            var tgBuild = document.getElementById('tgBuildBtn');
            if (tgBuild && !tgBuild.disabled) {
                tgBuild.click();
            }
        });
    }

    var applyBtn = document.getElementById('easyApplyBtn');
    if (applyBtn) {
        applyBtn.addEventListener('click', function() {
            var tgApply = document.getElementById('tgApplyBtn');
            if (tgApply && !tgApply.disabled) {
                tgApply.click();
            }
        });
    }

    var clearBtn = document.getElementById('easyClearBtn');
    if (clearBtn) {
        clearBtn.addEventListener('click', function() {
            var tgClear = document.getElementById('tgClearBtn');
            if (tgClear && !tgClear.disabled) {
                tgClear.click();
            }
        });
    }

    var replayBtn = document.getElementById('easyReplayBtn');
    if (replayBtn) {
        replayBtn.addEventListener('click', function() {
            if (typeof TreeAnimation !== 'undefined') {
                if (TreeAnimation.hasData()) {
                    TreeAnimation.play();
                } else if (TreeAnimation.capture()) {
                    TreeAnimation.play();
                }
            }
        });
    }

    // Mirror Complex button states + status text
    _startEasyMirror();

    // Init Easy selection from persisted active scanner preset
    if (typeof _activeScannerPreset !== 'undefined' && _activeScannerPreset) {
        _easySelectedPreset = _activeScannerPreset;
    }

    // Initial preset chip render
    updateEasyPresetChips();

    // Move PRM preview to Easy placeholder on startup (it lives in hidden Complex tab)
    _movePrmPreview('easy');

    console.log('[EasyMode] Initialized');
}

// =============================================================================
// MODE SWITCHING
// =============================================================================

function switchScannerMode(mode) {
    var easyContent = document.getElementById('scannerEasyContent');
    var complexContent = document.getElementById('scannerComplexContent');

    if (easyContent) easyContent.style.display = (mode === 'easy') ? '' : 'none';
    if (complexContent) complexContent.style.display = (mode === 'complex') ? '' : 'none';

    // Update button active states
    var btns = document.querySelectorAll('.scanner-mode-btn');
    for (var i = 0; i < btns.length; i++) {
        var btnMode = btns[i].getAttribute('data-scanner-mode');
        if (btnMode === mode) {
            btns[i].classList.add('active');
        } else {
            btns[i].classList.remove('active');
        }
    }

    // Move PRM preview canvas between Easy and Complex containers
    _movePrmPreview(mode);

    // Refresh easy chips + mirror state when switching to easy; update workspace split in complex
    if (mode === 'easy') {
        updateEasyPresetChips();
        _syncEasyButtonStates();
        _syncEasyStatus();
    } else if (mode === 'complex' && typeof TreeShapePanel !== 'undefined' && TreeShapePanel.layout) {
        TreeShapePanel.layout(true);
    }
}

// =============================================================================
// PRESET CHIPS (big, select-only)
// =============================================================================

function updateEasyPresetChips() {
    var container = document.getElementById('easyPresetChips');
    if (!container) return;

    container.innerHTML = '';

    var presetKeys = [];
    for (var key in scannerPresets) {
        if (scannerPresets.hasOwnProperty(key)) {
            presetKeys.push(key);
        }
    }

    // No presets: the section (label and chips) stays out of sight and the
    // build runs on the current settings
    var section = container.parentNode;
    if (section && section.classList && section.classList.contains('easy-presets-section')) {
        section.style.display = presetKeys.length === 0 ? 'none' : '';
    }
    if (presetKeys.length === 0) return;

    // Sort: builtIn first (by creation date), then user presets
    presetKeys.sort(function(a, b) {
        var pa = scannerPresets[a];
        var pb = scannerPresets[b];
        var aBuiltIn = pa && pa.builtIn ? 0 : 1;
        var bBuiltIn = pb && pb.builtIn ? 0 : 1;
        if (aBuiltIn !== bBuiltIn) return aBuiltIn - bBuiltIn;
        var aTime = pa && pa.created ? pa.created : 0;
        var bTime = pb && pb.created ? pb.created : 0;
        return aTime - bTime;
    });

    for (var i = 0; i < presetKeys.length; i++) {
        var name = presetKeys[i];
        var chip = document.createElement('div');
        chip.className = 'easy-preset-chip';
        if (name === _easySelectedPreset) {
            chip.classList.add('selected');
        }
        setI18n(chip, 'presets.name.' + String(name).toLowerCase(), null, name);
        chip.setAttribute('data-preset', name);
        chip.addEventListener('click', function() {
            var presetName = this.getAttribute('data-preset');
            _selectEasyPreset(presetName);
        });
        container.appendChild(chip);
    }
}

function _selectEasyPreset(name) {
    var changed = name !== _easySelectedPreset;
    _easySelectedPreset = name;
    // A draft is built: Build turns on to rebuild it with this preset
    if (changed && typeof TreeGrowth !== 'undefined' && TreeGrowth._treeBuilt) {
        _easyPresetPending = true;
        _syncEasyButtonStates();
        if (typeof ScanStage !== 'undefined') ScanStage.refresh();
    }

    // Update chip visuals
    var chips = document.querySelectorAll('.easy-preset-chip');
    for (var i = 0; i < chips.length; i++) {
        var chipName = chips[i].getAttribute('data-preset');
        if (chipName === name) {
            chips[i].classList.add('selected');
        } else {
            chips[i].classList.remove('selected');
        }
    }
}

// =============================================================================
// MIRROR COMPLEX PAGE STATE
// =============================================================================

/**
 * Watch the Complex page's tgBuildBtn, tgApplyBtn, tgClearBtn disabled states
 * and mirror them to the Easy mode buttons; copy the status line once.
 */
function _startEasyMirror() {
    // Pairs: [complexId, easyId]
    var buttonPairs = [
        ['tgBuildBtn', 'easyBuildBtn'],
        ['tgApplyBtn', 'easyApplyBtn'],
        ['tgClearBtn', 'easyClearBtn']
    ];

    // Use MutationObserver to watch disabled attribute changes
    for (var i = 0; i < buttonPairs.length; i++) {
        (function(complexId, easyId) {
            var complexBtn = document.getElementById(complexId);
            var easyBtn = document.getElementById(easyId);
            if (!complexBtn || !easyBtn) return;

            // Initial sync
            easyBtn.disabled = _easyMirrorDisabled(complexBtn, easyId);

            var observer = new MutationObserver(function() {
                easyBtn.disabled = _easyMirrorDisabled(complexBtn, easyId);
            });
            observer.observe(complexBtn, { attributes: true, attributeFilter: ['disabled'] });
        })(buttonPairs[i][0], buttonPairs[i][1]);
    }

    // The status line: TreeGrowth.setStatusText calls _syncEasyStatus on every
    // change. Not an observer on #tgStatus: a language switch rebuilds both
    // spans from the language strings, and an observer on the old one went on
    // copying into a detached #easyStatus ("Waiting for scan" under a built tree).
    _syncEasyStatus();
}

/** Manual sync for when switching to Easy mode */
function _syncEasyButtonStates() {
    var pairs = [
        ['tgBuildBtn', 'easyBuildBtn'],
        ['tgApplyBtn', 'easyApplyBtn'],
        ['tgClearBtn', 'easyClearBtn']
    ];
    for (var i = 0; i < pairs.length; i++) {
        var src = document.getElementById(pairs[i][0]);
        var dst = document.getElementById(pairs[i][1]);
        if (src && dst) dst.disabled = _easyMirrorDisabled(src, pairs[i][1]);
    }
}

function _syncEasyStatus() {
    var tgStatus = document.getElementById('tgStatus');
    var easyStatus = document.getElementById('easyStatus');
    if (tgStatus && easyStatus) {
        easyStatus.textContent = tgStatus.textContent;
        easyStatus.style.color = tgStatus.style.color;
    }
}

// =============================================================================
// PRM PREVIEW RELAY
// =============================================================================

var _prmOriginalParent = null;

/**
 * Move #prmPreviewWrap between Easy and Complex containers.
 * The ResizeObserver already attached by prereqMaster.js will handle re-sizing.
 */
function _movePrmPreview(mode) {
    var prmWrap = document.getElementById('prmPreviewWrap');
    if (!prmWrap) return;

    // Remember original parent on first call
    if (!_prmOriginalParent) {
        _prmOriginalParent = prmWrap.parentNode;
    }

    if (mode === 'easy') {
        var placeholder = document.getElementById('easyPreviewPlaceholder');
        if (placeholder && prmWrap.parentNode !== placeholder) {
            placeholder.appendChild(prmWrap);
        }
    } else {
        // Move back to Complex (original parent)
        if (_prmOriginalParent && prmWrap.parentNode !== _prmOriginalParent) {
            _prmOriginalParent.appendChild(prmWrap);
        }
    }

    // Resize + re-render after the DOM settles (element may have gone from hidden to visible)
    setTimeout(function() {
        if (typeof PreReqMaster !== 'undefined') {
            if (PreReqMaster.updatePreviewSize) PreReqMaster.updatePreviewSize();
            if (PreReqMaster.renderPreview) PreReqMaster.renderPreview();
        }
    }, 100);
}
