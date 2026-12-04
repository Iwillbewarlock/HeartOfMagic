/**
 * i18n - Internationalization / Translation Engine for Heart of Magic
 * 
 * Provides:
 *   t(key, params)      - Look up a translated string with optional {{param}} interpolation
 *   initI18n(locale)     - Load a language JSON file (synchronous, call before other scripts use t())
 *   applyI18nToDOM()     - Scan the DOM for data-i18n attributes and apply translations
 *   getLocale()          - Returns the currently loaded locale code
 *   getLoadedKeys()      - Returns array of all loaded translation keys (for debugging)
 * 
 * Usage in HTML:
 *   <span data-i18n="settings.devDebug.title">Developer & Debug</span>
 *   <input data-i18n-placeholder="modals.presetName.placeholder" placeholder="Enter preset name...">
 *   <button data-i18n-title="tabs.scanTitle" title="Spell Scanner">
 * 
 * Usage in JS:
 *   t('progression.stageN', { n: 3 })      =>  "Stage 3"
 *   t('progression.masteredFixed')         =>  "Mastered (fixed)"
 * 
 * Fallback: If a key is missing, t() returns the key itself so gaps are obvious.
 *           English text left in HTML acts as a visual fallback if JSON fails to load.
 */

(function() {
    'use strict';

    var _translations = {};
    var _locale = 'en';
    var _loaded = false;

    /** Read a _meta field from either flattened ("_meta.locale") or nested ({ _meta: { locale } }) preloads. */
    function _readMeta(obj, field) {
        if (!obj || typeof obj !== 'object') return undefined;
        var flat = obj['_meta.' + field];
        if (flat !== undefined) return flat;
        return (obj._meta && typeof obj._meta === 'object') ? obj._meta[field] : undefined;
    }

    /**
     * Load a translation JSON file synchronously.
     * @param {string} [locale='en'] - Locale code (matches filename in lang/ folder)
     */
    function initI18n(locale) {
        locale = locale || 'en';
        _locale = locale;
        // The page says which language it is in, so a design's stylesheet can pick a font
        // per language with :lang() (a handwriting font rarely covers every script)
        try { document.documentElement.setAttribute('lang', locale); } catch (e) { /* no DOM */ }

        // Prefer preloaded data from <script src="lang/en.js"> (avoids sync XHR issues in Ultralight/USVFS)
        // Only use preload if the locale matches (prevents loading English when another locale is requested)
        if (window._i18nPreload && typeof window._i18nPreload === 'object') {
            var preloadLocale = _readMeta(window._i18nPreload, 'locale') || 'en';
            if (preloadLocale === locale) {
                _translations = window._i18nPreload;
                _loaded = true;
                console.log('[i18n] Loaded locale "' + locale + '" from preload (' + Object.keys(_translations).length + ' keys)');
                return;
            } else {
                console.log('[i18n] Preload is "' + preloadLocale + '" but requested "' + locale + '", loading via XHR');
            }
        }

        // Fallback: sync XHR (works in browsers, may truncate in Ultralight file://)
        var basePath = _detectBasePath();
        var url = basePath + 'lang/' + locale + '.json';

        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', url, false); // synchronous
            xhr.send(null);

            if (xhr.status === 200 || xhr.status === 0) { // status 0 for file:// protocol
                var text = xhr.responseText;
                if (!text || text.length < 2) {
                    console.warn('[i18n] Empty response for "' + locale + '" (length=' + (text ? text.length : 0) + '). Using HTML fallback text.');
                } else {
                    var data = JSON.parse(text);
                    _translations = data;
                    _loaded = true;
                    console.log('[i18n] Loaded locale "' + locale + '" via XHR (' + Object.keys(data).length + ' keys)');
                }
            } else if (locale !== 'en') {
                console.warn('[i18n] Locale "' + locale + '" not found (HTTP ' + xhr.status + '), falling back to "en"');
                initI18n('en');
                return;
            } else {
                console.warn('[i18n] Could not load en.json (HTTP ' + xhr.status + '). Using HTML fallback text.');
            }
        } catch (e) {
            if (locale !== 'en') {
                console.warn('[i18n] Error loading "' + locale + '": ' + e.message + '. Falling back to "en".');
                initI18n('en');
                return;
            }
            console.warn('[i18n] Error loading en.json: ' + e.message + '. Using HTML fallback text.');
        }
    }

    /**
     * Detect the base path to the SpellLearningPanel folder.
     * Works whether loaded from file:// or via CEF/HTTP.
     */
    function _detectBasePath() {
        // Find the script tag that loaded this file
        var scripts = document.getElementsByTagName('script');
        for (var i = 0; i < scripts.length; i++) {
            var src = scripts[i].src || '';
            var idx = src.indexOf('modules/i18n.js');
            if (idx !== -1) {
                return src.substring(0, idx);
            }
        }
        // Fallback: assume relative to current page
        return '';
    }

    /**
     * {{name}} replaced by a value. The value goes in as written: a replacer function, so an
     * error text with $&, $1 or $$ in it is not read as a replacement pattern.
     */
    function replaceParam(str, name, value) {
        var text = String(value);
        return str.replace(new RegExp('\\{\\{' + name + '\\}\\}', 'g'), function() { return text; });
    }

    /**
     * Look up a translation key with optional interpolation.
     * @param {string} key - Dot-notation key (e.g. "settings.devDebug.title")
     * @param {Object} [params] - Key-value pairs for {{variable}} replacement
     * @returns {string} Translated string, or the key itself if not found
     */
    function t(key, params) {
        var str = _translations[key];

        if (str === undefined || str === null) {
            // Key not found - return key itself so missing translations are visible
            return key;
        }

        // Interpolate {{variable}} placeholders
        if (params) {
            for (var name in params) {
                if (params.hasOwnProperty(name)) {
                    str = replaceParam(str, name, params[name]);
                }
            }
        }

        return str;
    }

    /** An element's translation, with the values setI18n left on it (data-i18n...-params) */
    function textFor(el, name, key) {
        if (!key || _translations[key] === undefined) return undefined;
        var raw = el.getAttribute(name + '-params');
        if (!raw) return _translations[key];
        try { return t(key, JSON.parse(raw)); } catch (e) { return _translations[key]; }
    }

    /**
     * Scan the DOM and apply translations to elements with data-i18n attributes.
     * Call this after DOMContentLoaded or after dynamically adding translated elements.
     * 
     * Supports:
     *   data-i18n="key"              -> sets textContent
     *   data-i18n-placeholder="key"  -> sets placeholder attribute
     *   data-i18n-title="key"        -> sets title attribute
     *   data-i18n-html="key"         -> sets innerHTML (use sparingly, for rich text)
     * 
     * @param {Element} [root=document] - Optional root element to scan within
     */
    function applyI18nToDOM(root) {
        if (!_loaded) return;

        root = root || document;

        // textContent
        var elements = root.querySelectorAll('[data-i18n]');
        for (var i = 0; i < elements.length; i++) {
            var text = textFor(elements[i], 'data-i18n', elements[i].getAttribute('data-i18n'));
            if (text !== undefined) elements[i].textContent = text;
        }

        // placeholder
        var placeholders = root.querySelectorAll('[data-i18n-placeholder]');
        for (var j = 0; j < placeholders.length; j++) {
            var pText = textFor(placeholders[j], 'data-i18n-placeholder', placeholders[j].getAttribute('data-i18n-placeholder'));
            if (pText !== undefined) placeholders[j].placeholder = pText;
        }

        // title / tooltip
        var titles = root.querySelectorAll('[data-i18n-title]');
        for (var k = 0; k < titles.length; k++) {
            var tText = textFor(titles[k], 'data-i18n-title', titles[k].getAttribute('data-i18n-title'));
            if (tText !== undefined) titles[k].title = tText;
        }

        // innerHTML (for rich text like cheat mode info)
        var htmlElements = root.querySelectorAll('[data-i18n-html]');
        for (var h = 0; h < htmlElements.length; h++) {
            var hKey = htmlElements[h].getAttribute('data-i18n-html');
            if (hKey && _translations[hKey] !== undefined) {
                htmlElements[h].innerHTML = _translations[hKey];
            }
        }
    }

    /**
     * Change language while the panel is open. Loads lang/<locale>.js the same
     * way the page does at start - a script tag, the one way the game's browser
     * reads these files reliably - then re-labels everything marked data-i18n.
     * Text that a script already built with t() stays as it was; the caller
     * (languageSetting.js, refreshScriptTexts) builds the Settings and scan page
     * texts again and tells the player the rest changes at the next start.
     * @param {string} locale
     * @param {function(boolean)} [onDone] - true when the language is now active
     */
    function switchLocale(locale, onDone) {
        var done = function(ok) { if (typeof onDone === 'function') onDone(ok); };
        if (!locale || locale === _locale) { done(true); return; }

        var previous = window._i18nPreload;
        var script = document.createElement('script');
        script.id = 'i18n-switch-script';   // one tag, reused on every switch
        script.src = _detectBasePath() + 'lang/' + locale + '.js';
        script.onload = function() {
            var loaded = _readMeta(window._i18nPreload, 'locale');
            if (loaded !== locale) {
                // The file is there but it is not the language it was filed
                // under. Put the old preload back: leaving the wrong one in
                // place would make a later initI18n reject it and fall through
                // to the XHR path, which truncates in the game's browser.
                window._i18nPreload = previous;
                done(false);
                return;
            }
            initI18n(locale);
            applyI18nToDOM();
            // The language's fonts and names: the next tree repaint is not a measure of it
            if (typeof LayerBuild !== 'undefined') LayerBuild.noteRestyle();
            done(true);
        };
        script.onerror = function() {
            console.warn('[i18n] No preload file for "' + locale + '"');
            window._i18nPreload = previous;
            done(false);
        };
        var old = document.getElementById('i18n-switch-script');
        if (old && old.parentNode) old.parentNode.removeChild(old);
        document.head.appendChild(script);
    }

    /**
     * The languages the picker offers: lang/languages.js, plus the pack's own
     * default if its maker did not list it there.
     * @returns {Array<{code:string, name:string}>}
     */
    function getLanguages() {
        var list = (window._i18nLanguages || []).slice();
        var known = function(code) {
            for (var i = 0; i < list.length; i++) if (list[i].code === code) return true;
            return false;
        };
        if (!known('en')) list.unshift({ code: 'en', name: 'English' });
        if (!known(_locale)) list.push({ code: _locale, name: _readMeta(_translations, 'language') || _locale });
        return list;
    }

    /**
     * Get the currently loaded locale code.
     * @returns {string}
     */
    function getLocale() {
        return _locale;
    }

    /**
     * Get all loaded translation keys (useful for debugging/tooling).
     * @returns {string[]}
     */
    function getLoadedKeys() {
        return Object.keys(_translations);
    }

    /**
     * t() for text built by script: a translation that does not have the key
     * yet shows the English fallback instead of the raw key.
     * @param {string} key
     * @param {Object|null} params - {{variable}} values, also applied to the fallback
     * @param {string} fallback - English text, may contain the same {{variables}}
     * @returns {string}
     */
    function tOr(key, params, fallback) {
        var s = t(key, params);
        if (s !== key) return s;
        var str = fallback;
        if (params) {
            for (var name in params) {
                if (params.hasOwnProperty(name)) {
                    str = replaceParam(str, name, params[name]);
                }
            }
        }
        return str;
    }

    /**
     * Text a script writes that a language switch writes again: sets the element's
     * text (or its attribute attr, 'title' or 'placeholder') with tOr and leaves the
     * key and values on it (data-i18n[-attr], data-i18n[-attr]-params) for
     * applyI18nToDOM, which switchLocale runs over the page.
     * @param {Element} el
     * @param {string} key
     * @param {Object|null} params - {{variable}} values
     * @param {string} fallback - English, shown when the language lacks the key
     * @param {string} [attr] - 'title' or 'placeholder'; the text when left out
     */
    function setI18n(el, key, params, fallback, attr) {
        if (!el) return;
        var name = attr ? 'data-i18n-' + attr : 'data-i18n';
        el.setAttribute(name, key);
        if (params) el.setAttribute(name + '-params', JSON.stringify(params));
        else el.removeAttribute(name + '-params');
        var text = tOr(key, params, fallback === undefined ? key : fallback);
        if (attr) el.setAttribute(attr, text);
        else el.textContent = text;
    }

    /** Text written without a key: a language switch leaves the element alone. */
    function clearI18n(el, attr) {
        if (!el) return;
        var name = attr ? 'data-i18n-' + attr : 'data-i18n';
        el.removeAttribute(name);
        el.removeAttribute(name + '-params');
    }

    // Expose globally
    window.t = t;
    window.tOr = tOr;
    window.setI18n = setI18n;
    window.clearI18n = clearI18n;
    window.initI18n = initI18n;
    window.applyI18nToDOM = applyI18nToDOM;
    window.getLocale = getLocale;
    window.switchLocale = switchLocale;
    window.getLanguages = getLanguages;
    window.getLoadedKeys = getLoadedKeys;

})();
