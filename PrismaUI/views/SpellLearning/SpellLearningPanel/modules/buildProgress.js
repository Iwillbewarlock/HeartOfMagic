/**
 * Build Progress Modal
 * Shows a staged progress popup when building the spell tree + generating prerequisites.
 *
 * Stages:
 *   1. "tree"      – C++ NLP spell tree analysis & building
 *   2. "prereqs"   – Pre Req Master NLP scoring (if PRM enabled)
 *   3. "finalize"  – Layout finalization & render
 *
 * Usage:
 *   BuildProgress.start(hasPRM)   – open modal, set stages
 *   BuildProgress.start(hasPRM, { silent: true, onComplete, onFail }) – the same
 *                                   stages with the modal hidden (AutoBuild)
 *   BuildProgress.reveal()        – a silent build shows the modal from here on
 *   BuildProgress.setStage(name)  – advance to named stage
 *   BuildProgress.setDetail(text) – update sub-detail for current stage
 *   BuildProgress.complete()      – mark all done, show Done button
 *   BuildProgress.fail(error)     – mark current stage as failed
 *   BuildProgress.close()         – hide modal
 *   BuildProgress.getCurrentStage() – get current stage name
 *
 * Depends on: prereqMaster.js (PreReqMaster.isEnabled)
 */

var BuildProgress = (function() {

    var _active = false;
    var _hasPRM = false;
    var _currentStage = null;
    var _stages = ['tree', 'prereqs', 'finalize'];
    var _stageStartTime = 0;
    var _totalStartTime = 0;
    var _autoCloseTimer = null;     // complete()'s delayed close; a new start() must cancel it
    var STALL_LOG_MS = 20000;       // a stage this long without moving on is written to the log
    var _silent = false;            // start(..., {silent}): no modal shown
    var _onComplete = null;         // start(..., {onComplete}), called once by complete()
    var _onFail = null;             // start(..., {onFail}), called once by fail()
    var _hideOnlyActive = false;    // a slow stage swapped the done button to a hide-only Close
    var _savedDoneOnclick = null;   // the done button's own onclick while swapped

    /** The callback for how this build ended, once; both are dropped. */
    function _takeCallback(which) {
        var cb = which === 'complete' ? _onComplete : _onFail;
        _onComplete = null;
        _onFail = null;
        return cb;
    }

    /** Every transition goes to the log, so a modal that stops moving can be traced. */
    function _log(msg) {
        console.log('[BuildProgress] ' + msg + ' (' + ((Date.now() - _totalStartTime) / 1000).toFixed(1) + 's)');
    }

    // Icons: pending ○, active ◎ (animated), done ✓, failed ✗
    var ICON_PENDING  = '\u25CB';  // ○
    var ICON_ACTIVE   = '\u25CE';  // ◎
    var ICON_DONE     = '\u2713';  // ✓
    var ICON_FAILED   = '\u2717';  // ✗
    var ICON_SKIPPED  = '\u2014';  // —

    function _getEl(id) {
        return document.getElementById(id);
    }

    /**
     * Start the build progress modal.
     * @param {boolean} hasPRM - Whether Pre Req Master stage is expected
     * @param {Object} [options] - { silent, onComplete(summary), onFail(error) }:
     *   silent keeps the modal hidden (the build at game start, AutoBuild) while
     *   the stages run as usual; complete() and fail() call the callbacks once
     */
    function start(hasPRM, options) {
        // The previous build's delayed close would otherwise shut this one's
        // modal 2.5 s in, and every later stage change would be ignored
        if (_autoCloseTimer) {
            clearTimeout(_autoCloseTimer);
            _autoCloseTimer = null;
        }
        _restoreDoneButton();
        // A silent build still going hears that it was replaced, before its callbacks are dropped
        var superseded = _takeCallback('fail');
        if (superseded) superseded('superseded by another build');
        _active = true;
        _hasPRM = hasPRM;
        _currentStage = null;
        _totalStartTime = Date.now();
        _silent = !!(options && options.silent);
        _onComplete = options && typeof options.onComplete === 'function' ? options.onComplete : null;
        _onFail = options && typeof options.onFail === 'function' ? options.onFail : null;
        _log('start, prereqs=' + (hasPRM ? 'on' : 'off') + (_silent ? ', silent' : ''));

        var modal = _getEl('build-progress-modal');
        if (modal && !_silent) modal.classList.remove('hidden');

        // Reset all stages
        _stages.forEach(function(stage) {
            _setStageIcon(stage, ICON_PENDING);
            _setStageState(stage, 'pending');
            _setStageDetail(stage, '');
        });

        // If PRM not enabled, mark prereqs as skipped
        if (!hasPRM) {
            _setStageIcon('prereqs', ICON_SKIPPED);
            _setStageState('prereqs', 'skipped');
            _setStageDetail('prereqs', t('buildProgress.prmDisabled'));
        }

        // Hide the done button with its own label back (fail() makes it Close),
        // drop a Retry button a failed build left, reset the progress bar
        var doneBtn = _getEl('build-progress-done-btn');
        if (doneBtn) {
            doneBtn.classList.add('hidden');
            doneBtn.textContent = t('modals.buildProgress.done');
        }
        var oldRetryBtn = _getEl('build-progress-retry-btn');
        if (oldRetryBtn) oldRetryBtn.remove();

        _setProgressBar(0);
        _setStatus(t('modals.buildProgress.preparing'));

        // Start at tree stage
        setStage('tree');
    }

    /**
     * Advance to a named stage.
     */
    function setStage(stageName) {
        if (!_active) {
            console.log('[BuildProgress] setStage(' + stageName + ') ignored: modal not active');
            return;
        }
        _log('stage ' + (_currentStage || '-') + ' -> ' + stageName);

        // Mark previous stage as done (if any)
        if (_currentStage && _currentStage !== stageName) {
            _setStageIcon(_currentStage, ICON_DONE);
            _setStageState(_currentStage, 'done');
            var elapsed = ((Date.now() - _stageStartTime) / 1000).toFixed(1);
            _setStageDetail(_currentStage, elapsed + 's');
        }

        _currentStage = stageName;
        _stageStartTime = Date.now();

        // Skip prereqs if PRM not enabled
        if (stageName === 'prereqs' && !_hasPRM) {
            setStage('finalize');
            return;
        }

        _setStageIcon(stageName, ICON_ACTIVE);
        _setStageState(stageName, 'active');

        // Update progress bar based on stage
        var stageLabels = {
            tree: t('buildProgress.analyzingSpellRelationships'),
            prereqs: t('buildProgress.scoringPrereqCandidates'),
            finalize: t('buildProgress.finalizingLayout')
        };
        _setStatus(stageLabels[stageName] || stageName);

        var progressMap = { tree: 10, prereqs: 45, finalize: 80 };
        _setProgressBar(progressMap[stageName] || 0);

        // Start a timer to animate progress within the stage
        _animateStageProgress(stageName, progressMap[stageName] || 0);
    }

    /**
     * Update sub-detail text for the current stage (e.g. "142 pairs scored")
     */
    function setDetail(text) {
        if (_currentStage) {
            _setStageDetail(_currentStage, text);
        }
        _setStatus(text);
    }

    /**
     * Mark build as complete.
     */
    function complete(summary) {
        if (!_active) {
            console.log('[BuildProgress] complete ignored: modal not active');
            return;
        }
        _log('complete' + (summary ? ': ' + summary : ''));

        // Finish current stage
        if (_currentStage) {
            _setStageIcon(_currentStage, ICON_DONE);
            _setStageState(_currentStage, 'done');
            var elapsed = ((Date.now() - _stageStartTime) / 1000).toFixed(1);
            _setStageDetail(_currentStage, elapsed + 's');
        }

        // Mark all remaining pending stages as done
        _stages.forEach(function(stage) {
            var iconEl = _getEl('build-stage-' + stage + '-icon');
            if (iconEl && iconEl.textContent === ICON_PENDING) {
                _setStageIcon(stage, ICON_DONE);
                _setStageState(stage, 'done');
            }
        });

        _setProgressBar(100);

        var totalElapsed = ((Date.now() - _totalStartTime) / 1000).toFixed(1);
        _setStatus(summary || t('buildProgress.completeIn', {time: totalElapsed}));

        // Show done button (its own close again, if a slow stage swapped it)
        _restoreDoneButton();
        var doneBtn = _getEl('build-progress-done-btn');
        if (doneBtn) doneBtn.classList.remove('hidden');

        _currentStage = null;

        var onComplete = _takeCallback('complete');
        if (_silent) {
            close();
        } else {
            // Auto-close after 2.5s (cancelled if another build starts first)
            if (_autoCloseTimer) clearTimeout(_autoCloseTimer);
            _autoCloseTimer = setTimeout(function() {
                _autoCloseTimer = null;
                if (_active) close();
            }, 2500);
        }
        if (onComplete) onComplete(summary || '');
    }

    /**
     * Mark current stage as failed.
     */
    function fail(errorMsg, retryCallback) {
        if (!_active) return;
        _log('failed in stage ' + (_currentStage || '-') + ': ' + errorMsg);

        if (_currentStage) {
            _setStageIcon(_currentStage, ICON_FAILED);
            _setStageState(_currentStage, 'failed');
            _setStageDetail(_currentStage, t('buildProgress.failed'));
        }

        _setProgressBar(-1); // Error state
        _setStatus(errorMsg || t('buildProgress.buildFailed'));
        _restoreDoneButton();

        // Nobody sees a silent build's modal: its owner hears of it instead. One
        // shown part way (reveal) keeps the modal and tells its owner too.
        var onFail = _takeCallback('fail');
        if (_silent) {
            close();
            if (onFail) onFail(errorMsg || t('buildProgress.buildFailed'));
            return;
        }
        if (onFail) onFail(errorMsg || t('buildProgress.buildFailed'));

        // Show done button to close
        var doneBtn = _getEl('build-progress-done-btn');
        if (doneBtn) {
            doneBtn.textContent = t('buildProgress.close');
            doneBtn.classList.remove('hidden');
        }

        // Show a Retry button if a callback is provided (it runs the build again)
        var retryBtn = _getEl('build-progress-retry-btn');
        if (retryBtn) retryBtn.remove();
        if (retryCallback && doneBtn && doneBtn.parentNode) {
            retryBtn = document.createElement('button');
            retryBtn.id = 'build-progress-retry-btn';
            retryBtn.className = doneBtn.className;
            retryBtn.textContent = t('buildProgress.retry');
            retryBtn.style.marginLeft = '8px';
            retryBtn.onclick = function() {
                retryBtn.remove();
                close();
                retryCallback();
            };
            doneBtn.parentNode.appendChild(retryBtn);
        }
    }

    /**
     * Close the modal.
     */
    function close() {
        _restoreDoneButton();
        if (_active && _currentStage) _log('closed while in stage ' + _currentStage);
        _active = false;
        _currentStage = null;
        _onComplete = null;
        _onFail = null;
        var modal = _getEl('build-progress-modal');
        if (modal) modal.classList.add('hidden');
    }

    /**
     * A silent build shows the modal from now on (the panel opened during the build
     * at game start): it covers the panel as a build from the buttons does, so
     * Build, Apply and Clear cannot be pressed under it.
     * @returns {boolean} whether a silent build was made visible
     */
    function reveal() {
        if (!_active || !_silent) return false;
        _silent = false;
        var modal = _getEl('build-progress-modal');
        if (modal) modal.classList.remove('hidden');
        _log('shown (was silent), in stage ' + (_currentStage || '-'));
        return true;
    }

    /** A build under way with the modal hidden (the build at game start, not shown yet). */
    function isSilent() {
        return _active && _silent;
    }

    /**
     * Check if the modal is currently active.
     */
    function isActive() {
        return _active;
    }

    /**
     * Get the current stage name.
     */
    function getCurrentStage() {
        return _currentStage;
    }

    // =========================================================================
    // INTERNAL HELPERS
    // =========================================================================

    function _setStageIcon(stage, icon) {
        var el = _getEl('build-stage-' + stage + '-icon');
        if (el) el.textContent = icon;
    }

    function _setStageState(stage, stateClass) {
        var el = _getEl('build-stage-' + stage);
        if (!el) return;
        el.className = 'build-stage ' + stateClass;
    }

    function _setStageDetail(stage, text) {
        var el = _getEl('build-stage-' + stage + '-detail');
        if (el) el.textContent = text;
    }

    function _setProgressBar(percent) {
        var fill = _getEl('build-progress-fill');
        if (!fill) return;

        if (percent < 0) {
            fill.style.width = '100%';
            fill.classList.add('error');
        } else {
            fill.classList.remove('error');
            fill.style.width = percent + '%';
        }
    }

    function _setStatus(text) {
        var el = _getEl('build-progress-status');
        if (el) el.textContent = text;
    }

    var STILL_WORKING_EN = 'Still building for a large load order... you can wait or close this window.';

    /**
     * A stage past STALL_LOG_MS: a calm line and the Close button, so the player is
     * never held behind the modal. That Close only hides the modal: the build goes on
     * and still ends through complete() / fail() with its callbacks (close(), which
     * code such as autoBuild.js calls, is unchanged).
     */
    function _offerCloseWhileBuilding() {
        _setStatus(typeof tOr === 'function' ? tOr('buildProgress.stillWorking', null, STILL_WORKING_EN) : STILL_WORKING_EN);
        var doneBtn = _getEl('build-progress-done-btn');
        if (!doneBtn) return;
        if (!_hideOnlyActive) {
            _savedDoneOnclick = doneBtn.onclick;   // index.html's BuildProgress.close()
            _hideOnlyActive = true;
        }
        doneBtn.onclick = function() {
            _restoreDoneButton();
            var modal = _getEl('build-progress-modal');
            if (modal) modal.classList.add('hidden');
            _log('hidden by the player while in stage ' + (_currentStage || '-') + ' (the build goes on)');
        };
        doneBtn.textContent = t('buildProgress.close');
        doneBtn.classList.remove('hidden');
    }

    /** The done button's own click (close) back, after the slow stage's hide-only Close */
    function _restoreDoneButton() {
        if (!_hideOnlyActive) return;
        _hideOnlyActive = false;
        var doneBtn = _getEl('build-progress-done-btn');
        if (doneBtn) doneBtn.onclick = _savedDoneOnclick;
        _savedDoneOnclick = null;
    }

    var _animTimer = null;
    function _animateStageProgress(stageName, startPercent) {
        if (_animTimer) clearInterval(_animTimer);

        var nextStagePercent = { tree: 40, prereqs: 75, finalize: 95 };
        var target = nextStagePercent[stageName] || 95;
        var current = startPercent;
        var stallLogged = false;

        _animTimer = setInterval(function() {
            if (!_active || _currentStage !== stageName) {
                clearInterval(_animTimer);
                return;
            }
            // The bar only creeps toward the next stage; if the signal to move on
            // never comes it sits just below it (39% in the tree stage). Say so once.
            if (!stallLogged && Date.now() - _stageStartTime > STALL_LOG_MS) {
                stallLogged = true;
                _log('stage ' + stageName + ' still waiting after ' + Math.round((Date.now() - _stageStartTime) / 1000) + 's');
                if (!_silent) _offerCloseWhileBuilding();
            }
            // Slow asymptotic approach to target
            current += (target - current) * 0.03;
            // Panel closed mid-build: nobody sees the bar move, and each write repaints the panel
            if (window._panelVisible === false) return;
            _setProgressBar(Math.round(current));
        }, 300);
    }

    // =========================================================================
    // PUBLIC API
    // =========================================================================

    return {
        start: start,
        setStage: setStage,
        setDetail: setDetail,
        complete: complete,
        fail: fail,
        close: close,
        reveal: reveal,
        isSilent: isSilent,
        isActive: isActive,
        getCurrentStage: getCurrentStage
    };

})();

window.BuildProgress = BuildProgress;
