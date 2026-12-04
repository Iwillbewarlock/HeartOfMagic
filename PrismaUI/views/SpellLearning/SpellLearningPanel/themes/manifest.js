// Preloaded built-in UI themes (mirrors themes/manifest.json + themes/skyrim.json).
// Loaded via <script> so Magelight UI (strict CSP blocking fetch('themes/manifest.json'))
// initializes built-in themes with zero fetch errors; C++ onThemesFromCpp then delivers
// live disk themes (including user-added themes/*.json) on DOM ready.
window._preloadedThemes = [
    {
        id: 'skyrim',
        name: 'Skyrim Edge',
        description: 'Native Skyrim-style flat UI with muted tones',
        cssFile: '../styles-skyrim.css',
        author: 'Heart of Magic',
        version: '1.0'
    }
];
