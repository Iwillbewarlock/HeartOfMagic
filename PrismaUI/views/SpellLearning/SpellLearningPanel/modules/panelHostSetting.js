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
    NAMES: { prismaui: 'PrismaUI', magelight: 'Magelight UI' },
    activeHost: '',

    init: function() {
        var self = this;
        var select = document.getElementById('panelHostSelect');
        if (select) {
            select.addEventListener('change', function() {
                settings.panelHost = self._host(this.value);
                this.value = settings.panelHost;
                self.syncActiveNote();
                if (typeof autoSaveSettings === 'function') autoSaveSettings();
            });
        }
        this.sync();
    },

    sync: function() {
        var select = document.getElementById('panelHostSelect');
        if (select) select.value = this._host(settings.panelHost);
        this.syncActiveNote();
    },

    syncActiveNote: function() {
        var note = document.getElementById('panelHostActive');
        if (!note) return;
        var active = this.HOSTS.indexOf(this.activeHost) >= 0 ? this.activeHost : '';
        if (!active) {
            note.classList.add('hidden');
            note.textContent = '';
            return;
        }
        var activeName = this.NAMES[active] || active;
        var chosen = this._host(settings.panelHost);
        var chosenName = this.NAMES[chosen] || chosen;
        var tt = (typeof tOr === 'function') ? tOr : function(k, p, fb) { return fb || k; };
        var text = (chosen === active)
            ? tt('settings.ui.panelHostActive', { name: activeName }, 'Currently running: ' + activeName)
            : tt('settings.ui.panelHostPending', { active: activeName, chosen: chosenName },
                'Currently running: ' + activeName + ' (switches to ' + chosenName + ' after restart)');
        note.textContent = text;
        note.classList.remove('hidden');
    },

    loadFrom: function(data) {
        settings.panelHost = this._host(data && data.panelHost);
        if (data && typeof data.activePanelHost === 'string' && this.HOSTS.indexOf(data.activePanelHost) >= 0) {
            this.activeHost = data.activePanelHost;
        }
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
