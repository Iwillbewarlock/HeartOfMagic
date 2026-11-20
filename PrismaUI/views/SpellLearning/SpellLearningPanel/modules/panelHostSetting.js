/**
 * PanelHostSetting - Settings > UI Display > "Panel Framework".
 *
 * Which installed UI framework draws the panel: PrismaUI (the default) or Magelight UI.
 * Saved as config.panelHost = 'prismaui' | 'magelight'; the plugin reads it once, when
 * it makes the panel at game start (UIManagerCore.cpp ChosenHostId), so a change takes
 * effect after a restart. If the chosen one is not installed the plugin uses the other.
 * A preference, not a play style: settings presets leave it alone, and a settings reset
 * keeps it (the player would lose the panel they reset it from).
 *
 * Depends on: settings, autoSaveSettings (optional)
 */

var PanelHostSetting = {

    DEFAULT: 'prismaui',
    HOSTS: ['prismaui', 'magelight'],

    init: function() {
        var self = this;
        var select = document.getElementById('panelHostSelect');
        if (select) {
            select.addEventListener('change', function() {
                settings.panelHost = self._host(this.value);
                this.value = settings.panelHost;
                if (typeof autoSaveSettings === 'function') autoSaveSettings();
            });
        }
        this.sync();
    },

    sync: function() {
        var select = document.getElementById('panelHostSelect');
        if (select) select.value = this._host(settings.panelHost);
    },

    loadFrom: function(data) {
        settings.panelHost = this._host(data && data.panelHost);
        this.sync();
    },

    saveTo: function(config) {
        config.panelHost = this._host(settings.panelHost);
        return config;
    },

    /** A known framework, else PrismaUI. */
    _host: function(value) {
        return this.HOSTS.indexOf(value) >= 0 ? value : this.DEFAULT;
    }
};

window.PanelHostSetting = PanelHostSetting;
