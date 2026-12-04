#include "Common.h"
#include "uimanager/UIManager.h"
#include "uimanager/UIManagerInternal.h"
#include "uimanager/PanelFrameQueue.h"
#include "PapyrusAPI.h"
#include "RisaMenu.h"
#include "ThreadUtils.h"
#include "HudNotify.h"

#include <fstream>

// =============================================================================
// SINGLETON
// =============================================================================

UIManager* UIManager::GetSingleton()
{
    static UIManager singleton;
    return &singleton;
}

// =============================================================================
// FILE PATHS
// =============================================================================

std::filesystem::path UIManager::GetPromptFilePath()
{
    return "Data/SKSE/Plugins/SpellLearning/tree_rules_prompt.txt";
}

std::filesystem::path UIManager::GetTreeFilePath()
{
    return "Data/SKSE/Plugins/SpellLearning/spell_tree.json";
}

std::filesystem::path UIManager::GetTreeLoadOrderFilePath()
{
    return "Data/SKSE/Plugins/SpellLearning/spell_tree_loadorder.json";
}

// =============================================================================
// INITIALIZATION
// =============================================================================

namespace
{
    // What Initialize needs from config.json before the view exists: the host, and the
    // panel key and pause (a host that binds the key takes the saved one from the start,
    // not F8 until the page has loaded its settings)
    struct StartupPanelConfig
    {
        std::string host = "prismaui";
        std::optional<std::uint32_t> hotkey;
        std::optional<bool> pause;
    };

    StartupPanelConfig ReadStartupPanelConfig()
    {
        StartupPanelConfig out;
        std::error_code ec;
        const auto path = GetUnifiedConfigPath();
        if (!std::filesystem::exists(path, ec)) return out;
        std::ifstream file(path, std::ios::binary);
        const std::string text((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
        const auto config = nlohmann::json::parse(text, nullptr, false);
        if (config.is_discarded() || !config.is_object()) return out;
        const auto value = SafeJsonValue<std::string>(config, "panelHost", "prismaui");
        if (value == "prismaui" || value == "magelight") {
            out.host = value;
        } else {
            logger::warn("UIManager: config.json panelHost '{}' is not prismaui or magelight - PrismaUI is asked first", value);
        }
        if (config.contains("hotkeyCode") && config["hotkeyCode"].is_number_unsigned()) {
            out.hotkey = config["hotkeyCode"].get<std::uint32_t>();
        }
        if (config.contains("pauseGameOnFocus") && config["pauseGameOnFocus"].is_boolean()) {
            out.pause = config["pauseGameOnFocus"].get<bool>();
        }
        return out;
    }

    // The open state's host calls run outside its lock (PanelOpenState.h): every caller is
    // expected on the real main thread (via PanelFrameQueue) or the game thread fallback; one
    // that is not is logged once
    void WarnIfOffGameThread(const char* where)
    {
        static std::atomic<bool> s_warned{ false };
        const bool ok = PanelFrameQueue::IsInstalled() ? PanelFrameQueue::IsOnMainThread() : IsOnGameThread();
        if (ok || s_warned.exchange(true)) return;
        logger::warn("UIManager: {} called off the {} thread (thread {}) - the panel's open and close could "
                     "reach the host out of order",
                     where, PanelFrameQueue::IsInstalled() ? "main" : "game", REX::W32::GetCurrentThreadId());
    }

    std::unique_ptr<PanelHost> MakeHost(const std::string& id)
    {
        return id == "magelight" ? MakeMagelightHost() : MakePrismaHost();
    }
}

bool UIManager::Initialize()
{
    if (m_isInitialized) {
        return true;
    }

    const auto startup = ReadStartupPanelConfig();
    if (startup.hotkey) m_panelHotkey = *startup.hotkey;
    if (startup.pause) m_pauseGameOnFocus = *startup.pause;

    // The page reads its language file as it loads, and holds it from then on:
    // bring it in line with the saved settings first (UIManagerLocale.cpp)
    SetPanelViewActive(false);
    WritePanelLocaleFromSavedConfig();
    // Pre-warm the themes cache on startup so JS OnLoadThemes never stalls render threads
    (void)ReadPanelThemesJson();

    // The chosen host, else the other one (one installed, or the chosen one would not make
    // the view: the other)
    const auto& chosen = startup.host;
    const std::string other = chosen == "magelight" ? "prismaui" : "magelight";
    logger::info("UIManager: panel host - {} chosen", chosen);
    for (const auto* id : { &chosen, &other }) {
        m_host = MakeHost(*id);
        if (!m_host) continue;
        if (m_host->Create()) break;
        logger::error("UIManager: {} would not make the panel's view", m_host->Name());
        m_host.reset();
    }
    if (!m_host) {
        logger::error("UIManager: neither PrismaUI nor Magelight UI made the panel - no panel");
        return false;
    }
    SetPanelViewActive(true);
    if (m_host->Id() != chosen) logger::warn("UIManager: {} is not usable - the panel uses {}", chosen, m_host->Name());
    logger::info("UIManager: Panel view created on {}", m_host->Name());

    RegisterListeners();
    logger::info("UIManager: JS listeners registered");

    m_isPanelVisible = false;
    m_pageGetsEscape = m_host->PageGetsEscape();
    m_isInitialized = true;
    RefreshPanelHotkey();
    logger::info("UIManager: Initialization complete");
    return true;
}

void UIManager::RegisterListeners()
{
    auto& host = *m_host;
    // Scanner tab
    host.RegisterListener("ScanSpells", OnScanSpells);
    host.RegisterListener("SaveOutput", OnSaveOutput);
    host.RegisterListener("LoadPrompt", OnLoadPrompt);

    // Tree tab
    host.RegisterListener("LoadSpellTree", OnLoadSpellTree);
    host.RegisterListener("GetSpellInfo", OnGetSpellInfo);
    host.RegisterListener("GetSpellInfoBatch", OnGetSpellInfoBatch);
    host.RegisterListener("GetSpellIcon", OnGetSpellIcon);
    host.RegisterListener("SaveSpellTree", OnSaveSpellTree);

    // Progression system
    host.RegisterListener("SetLearningTarget", OnSetLearningTarget);
    host.RegisterListener("ClearLearningTarget", OnClearLearningTarget);
    host.RegisterListener("UnlockSpell", OnUnlockSpell);
    host.RegisterListener("GetProgress", OnGetProgress);
    host.RegisterListener("CheatUnlockSpell", OnCheatUnlockSpell);
    host.RegisterListener("RelockSpell", OnRelockSpell);
    host.RegisterListener("GetPlayerKnownSpells", OnGetPlayerKnownSpells);
    host.RegisterListener("SetSpellXP", OnSetSpellXP);
    host.RegisterListener("SetRequiredXP", OnSetRequiredXP);
    host.RegisterListener("SetTreePrerequisites", OnSetTreePrerequisites);

    // Settings (unified config)
    host.RegisterListener("LoadUnifiedConfig", OnLoadUnifiedConfig);
    host.RegisterListener("SaveUnifiedConfig", OnSaveUnifiedConfig);
    host.RegisterListener("SetPauseGameOnFocus", OnSetPauseGameOnFocus);

    // Clipboard
    host.RegisterListener("GetClipboard", OnGetClipboard);
    host.RegisterListener("SetClipboard", OnSetClipboard);

    // Panel log lines
    host.RegisterListener("LogMessage", OnLogMessage);
    host.RegisterListener("AutoBuildEvent", OnAutoBuildEvent);
    host.RegisterListener("SaveBuiltSpellTree", OnSaveBuiltSpellTree);
    host.RegisterListener("SaveImportedSpellTree", OnSaveImportedSpellTree);

    // Procedural tree generation (C++ native)
    host.RegisterListener("ProceduralTreeGenerate", OnProceduralTreeGenerate);

    // Pre Req Master NLP scoring (C++ native)
    host.RegisterListener("PreReqMasterScore", OnPreReqMasterScore);

    // Tree declutter before save (C++ native)
    host.RegisterListener("DeclutterTree", OnDeclutterTree);
    host.RegisterListener("DeclutterCancel", OnDeclutterCancel);

    // Preset file I/O
    host.RegisterListener("SavePreset", OnSavePreset);
    host.RegisterListener("DeletePreset", OnDeletePreset);
    host.RegisterListener("RenamePreset", OnRenamePreset);
    host.RegisterListener("LoadPresets", OnLoadPresets);

    // Panel control
    host.RegisterListener("HidePanel", OnHidePanel);
    host.RegisterListener("LoadThemes", OnLoadThemes);
}

// =============================================================================
// PANEL VISIBILITY
// =============================================================================

void UIManager::OnEscapePressed()
{
    PanelFrameQueue::PostOrRun("OnEscapePressed", [this]() { OnEscapePressedNow(); });
}

void UIManager::OnEscapePressedNow()
{
    if (!m_isPanelVisible) return;
    CallView("onNativeEscape", "");
}

// Every open and close goes through PanelFrameQueue (Main::Update main thread) and the open
// state (PanelOpenState.h) under m_openMutex; the host calls and the panel's own side run
// after the lock is let go (they call into the page and other mods, which may call back in)

void UIManager::TogglePanel()
{
    PanelFrameQueue::PostOrRun("TogglePanel", [this]() { TogglePanelNow(); });
}

void UIManager::TogglePanelNow()
{
    WarnIfOffGameThread("TogglePanel");
    if (!ViewReady()) {
        logger::warn("UIManager: Cannot toggle panel - not initialized");
        return;
    }
    std::uint32_t actions = 0;
    {
        const std::scoped_lock lock(m_openMutex);
        const auto step = PanelOpen::Toggle(m_openState, m_host->AsyncOpen());
        logger::info("UIManager: toggle - {} -> {}", PanelOpen::Name(m_openState), PanelOpen::Name(step.next));
        m_openState = step.next;
        m_isPanelVisible = step.next != PanelOpen::State::kClosed;
        actions = step.actions;
    }
    ApplyOpenActions(actions);
}

void UIManager::ShowPanel()
{
    PanelFrameQueue::PostOrRun("ShowPanel", [this]() { ShowPanelNow(); });
}

void UIManager::ShowPanelNow()
{
    WarnIfOffGameThread("ShowPanel");
    if (!ViewReady()) {
        logger::warn("UIManager: Cannot show panel - not initialized");
        return;
    }
    std::uint32_t actions = 0;
    {
        const std::scoped_lock lock(m_openMutex);
        const auto step = PanelOpen::RequestOpen(m_openState, m_host->AsyncOpen());
        if (step.actions == PanelOpen::kNone) return;
        logger::info("UIManager: Showing Panel (pauseGame={}, {})", m_pauseGameOnFocus, m_host->Name());
        m_openState = step.next;
        m_isPanelVisible = true;
        actions = step.actions;
    }
    ApplyOpenActions(actions);
}

void UIManager::HidePanel()
{
    PanelFrameQueue::PostOrRun("HidePanel", [this]() { HidePanelNow(); }, true);
}

void UIManager::HidePanelNow()
{
    WarnIfOffGameThread("HidePanel");
    if (!ViewReady()) {
        logger::warn("UIManager: Cannot hide panel - not initialized");
        return;
    }
    std::uint32_t actions = 0;
    {
        const std::scoped_lock lock(m_openMutex);
        const auto step = PanelOpen::RequestClose(m_openState);
        if (step.actions == PanelOpen::kNone) return;
        logger::info("UIManager: Hiding Panel ({})", PanelOpen::Name(m_openState));
        m_openState = step.next;
        m_isPanelVisible = false;
        actions = step.actions;
    }
    ApplyOpenActions(actions);
}

void UIManager::OnHostEntered()
{
    WarnIfOffGameThread("OnHostEntered");
    std::uint32_t actions = 0;
    {
        const std::scoped_lock lock(m_openMutex);
        const auto step = PanelOpen::HostEntered(m_openState);
        logger::info("UIManager: {} opened the panel ({} -> {})", m_host ? m_host->Name() : "the host",
            PanelOpen::Name(m_openState), PanelOpen::Name(step.next));
        m_openState = step.next;
        m_isPanelVisible = true;
        actions = step.actions;
    }
    ApplyOpenActions(actions);
}

void UIManager::OnHostExited(const char* why)
{
    WarnIfOffGameThread("OnHostExited");
    std::uint32_t actions = 0;
    {
        const std::scoped_lock lock(m_openMutex);
        const auto step = PanelOpen::HostExited(m_openState);
        if (m_openState != PanelOpen::State::kClosed) {
            logger::info("UIManager: the host closed the panel ({}; {} -> {})", why ? why : "", PanelOpen::Name(m_openState),
                PanelOpen::Name(step.next));
        }
        m_openState = step.next;
        m_isPanelVisible = false;
        actions = step.actions;
    }
    ApplyOpenActions(actions);
}

void UIManager::OnHostRefused(const char* why)
{
    OnHostRefusedNow(why);
}

void UIManager::OnHostRefusedNow(const char* why)
{
    WarnIfOffGameThread("OnHostRefused");
    std::uint32_t actions = 0;
    {
        const std::scoped_lock lock(m_openMutex);
        const auto step = PanelOpen::HostRefused(m_openState);
        if (m_openState == PanelOpen::State::kOpening) {
            logger::warn("UIManager: {} would not open the panel: {}", m_host ? m_host->Name() : "the host", why ? why : "");
        }
        m_openState = step.next;
        m_isPanelVisible = step.next != PanelOpen::State::kClosed;
        actions = step.actions;
    }
    ApplyOpenActions(actions);
}

void UIManager::ApplyOpenActions(std::uint32_t actions)
{
    if (!m_host) return;
    if (actions & PanelOpen::kHostOpen) {
        if (!m_host->Open(m_pauseGameOnFocus)) {
            // Refused at once (Busy, a failed call): the open state goes back to closed
            const std::string why = m_host->LastRefusal();
            OnHostRefusedNow(why.c_str());
            return;
        }
        m_hasFocus = true;
    }
    if (actions & PanelOpen::kHostCancel) {
        m_host->CancelOpen();
    }
    if (actions & PanelOpen::kHostClose) {
        m_host->Close();
    }
    if (actions & (PanelOpen::kHostClose | PanelOpen::kHostCancel | PanelOpen::kCleanUp)) {
        m_hasFocus = false;
    }
    if (actions & PanelOpen::kAnnounce) {
        {
            // Which page load this announce reaches (OnHostDomReady: no second one at its DOM ready)
            const std::scoped_lock lock(m_openMutex);
            m_announcedAtDomReady = m_domReadyCount;
        }
        // Notify JS that panel is now visible - triggers refresh of known spells
        CallView("onPanelShowing", "");
        NotifySpellResearchStatus();
        // Send ModEvent for other mods listening
        PapyrusAPI::SendMenuOpenedEvent();
    }
    if (actions & PanelOpen::kCleanUp) {
        CallView("onPanelHiding", "");
        PapyrusAPI::SendMenuClosedEvent();
        // A hotkey changed in the settings re-registers with Risa only now
        RisaMenu::OnPanelClosed();
    }
    // Only when another mod holds the screen (Busy): the notice says so. Other refusals (low
    // memory, a load starting) are rare and logged with their reason
    if ((actions & PanelOpen::kSayRefused) && m_host->LastRefusalBusy()) {
        AddTaskToGameThread("PanelHostBusy", []() {
            HudNotify::Show("hud.panelHostBusy", "The spell panel cannot open now: another window holds the screen");
        });
    }
}

void UIManager::EnsureFocusReleased()
{
    PanelFrameQueue::PostOrRun("EnsureFocusReleased", [this]() { EnsureFocusReleasedNow(); }, true);
}

void UIManager::EnsureFocusReleasedNow()
{
    if (!ViewReady()) {
        return;
    }

    if (m_isPanelVisible) {
        logger::info("UIManager: Game loaded with panel visible - hiding panel");
        HidePanelNow();
        return;
    }

    logger::info("UIManager: Ensuring focus is released");
    m_host->ReleaseFocus();
    m_hasFocus = false;
}

void UIManager::SetPauseGameOnFocus(bool pause)
{
    PanelFrameQueue::PostOrRun("SetPauseGameOnFocus", [this, pause]() { SetPauseGameOnFocusNow(pause); });
}

void UIManager::SetPauseGameOnFocusNow(bool pause)
{
    const bool changed = m_pauseGameOnFocus != pause;
    m_pauseGameOnFocus = pause;
    if (changed) RefreshPanelHotkeyNow();
}

void UIManager::SetPanelHotkey(std::uint32_t dxScancode)
{
    PanelFrameQueue::PostOrRun("SetPanelHotkey", [this, dxScancode]() { SetPanelHotkeyNow(dxScancode); });
}

void UIManager::SetPanelHotkeyNow(std::uint32_t dxScancode)
{
    m_panelHotkey = dxScancode;
    RefreshPanelHotkeyNow();
}

void UIManager::RefreshPanelHotkey()
{
    PanelFrameQueue::PostOrRun("RefreshPanelHotkey", [this]() { RefreshPanelHotkeyNow(); });
}

void UIManager::RefreshPanelHotkeyNow()
{
    if (!m_host || !m_isInitialized) return;
    // While Risa holds the panel the key is Risa's (RisaMenu.h): the host binds none
    const std::uint32_t key = RisaMenu::NativeHotkeyEnabled() ? m_panelHotkey : 0;
    m_hostOwnsKey = m_host->BindPanelKey(key, m_pauseGameOnFocus);
}

// =============================================================================
// PRISMAUI DOM READY CALLBACK
// =============================================================================

// Every page load (the first, and on Magelight a page its memory guard released and loaded
// again): the bridge, then the page's own ready flow; an open panel is told it shows
void UIManager::OnHostDomReady()
{
    logger::info("UIManager: Panel DOM ready - setting up JS bridge");

    auto* instance = GetSingleton();
    if (!instance->m_host) {
        return;
    }

    // Inject callCpp bridge wrapper
    const char* setupScript = R"(
        window.callCpp = function(functionName, argument) {
            if (window.skyrimBridge && typeof window.skyrimBridge[functionName] === 'function') {
                window.skyrimBridge[functionName](argument);
                return true;
            }
            if (typeof window[functionName] === 'function') {
                window[functionName](argument);
                return true;
            }
            console.warn('[SpellLearning] callCpp: function not found:', functionName);
            return false;
        };

        window._cppBridgeReady = true;
        console.log('[SpellLearning] C++ bridge ready');
    )";

    instance->m_host->Invoke(setupScript);

    // Deliver disk UI themes (manifest.json + themes/*.json) without fetch() so Magelight's
    // strict CSP never blocks user-added themes
    const std::string themesJson = ReadPanelThemesJson();
    if (!themesJson.empty() && themesJson != "[]") {
        instance->m_host->InteropCall("onThemesFromCpp", themesJson.c_str());
    }

    // Notify JS that we're ready; the argument is the version for the corner tag
    instance->m_host->InteropCall("onPrismaReady", PluginVersionText().c_str());

    // A page loaded while the panel is open starts hidden: tell it it shows - once. Only when
    // open, not opening (an open still waiting is announced when the host confirms; one
    // refused is never announced, so the page would get no hide). On Magelight not when the
    // open was announced since the previous DOM ready: Magelight held that call for this page
    // and delivers it after this DOM ready (Magelight.cpp queues calls made before it; the
    // page runs it before onPrismaReady, and its _panelShownOnce keeps it shown). A page
    // Magelight loads again while open (a ReloadView, its dev-mode reload, another mod's
    // RebuildViewAtScale) is told by OnHostReloaded. PrismaUI: whenever open, as before
    bool announce = false;
    {
        const std::scoped_lock lock(instance->m_openMutex);
        ++instance->m_domReadyCount;
        const bool heldForThisLoad = instance->m_host->AsyncOpen() &&
                                     instance->m_announcedAtDomReady + 1 >= instance->m_domReadyCount;
        announce = instance->m_openState == PanelOpen::State::kOpen && !heldForThisLoad;
        if (announce) instance->m_announcedAtDomReady = instance->m_domReadyCount;
    }
    if (announce) {
        instance->CallView("onPanelShowing", "");
        instance->NotifySpellResearchStatus();
    }
}

// Magelight's ViewReloaded (after the new page's DOM ready): a page replaced while the panel
// is open is told it shows. After a hidden page released for memory and opened again this
// can be a second onPanelShowing - a repeated refresh, never a panel left hidden
void UIManager::OnHostReloaded()
{
    WarnIfOffGameThread("OnHostReloaded");
    bool open = false;
    {
        const std::scoped_lock lock(m_openMutex);
        open = m_openState == PanelOpen::State::kOpen;
        if (open) m_announcedAtDomReady = m_domReadyCount;
    }
    if (!open) return;
    CallView("onPanelShowing", "");
    NotifySpellResearchStatus();
}

// =============================================================================
// PANEL CONTROL CALLBACKS
// =============================================================================

void UIManager::OnHidePanel([[maybe_unused]] const char* argument)
{
    logger::info("UIManager: HidePanel callback triggered from JS");
    // Deferred to the next Main::Update frame: HidePanel calls back into JS (onPanelHiding),
    // and an InteropCall from inside a RegisterJSListener callback does not work in Ultralight
    // (re-entrant, see OnProceduralTreeGenerate) - the panel's close handlers (settings,
    // prerequisites saved on close) then did not run
    PanelFrameQueue::PostDeferred("HidePanel", []() {
        if (auto* instance = GetSingleton()) instance->HidePanelNow();
    }, true);
}

void UIManager::OnLoadThemes([[maybe_unused]] const char* argument)
{
    const std::string themesJson = ReadPanelThemesJson();
    PanelFrameQueue::PostDeferred("LoadThemes", [themesJson]() {
        if (auto* instance = GetSingleton()) {
            instance->CallView("onThemesFromCpp", themesJson.c_str());
        }
    });
}

// =============================================================================
// HOTKEY / PAUSE CALLBACKS
// =============================================================================

void UIManager::OnSetPauseGameOnFocus(const char* argument)
{
    if (!argument || strlen(argument) == 0) {
        logger::warn("UIManager: SetPauseGameOnFocus - no value provided");
        return;
    }

    std::string value(argument);
    bool pause = (value == "true" || value == "1");
    logger::info("UIManager: Setting pauseGameOnFocus to {}", pause);
    // On the main thread, which reads it (ShowPanel / focus / BindPanelKey)
    PanelFrameQueue::PostDeferred("SetPauseGameOnFocus", [pause]() {
        if (auto* instance = GetSingleton()) instance->SetPauseGameOnFocusNow(pause);
    });
}

// =============================================================================
// LOG MESSAGE CALLBACK
// =============================================================================

void UIManager::OnLogMessage(const char* argument)
{
    if (!argument || strlen(argument) == 0) return;

    try {
        json data = json::parse(argument);
        std::string level = SafeJsonValue<std::string>(data, "level", "info");
        std::string message = SafeJsonValue<std::string>(data, "message", "");

        if (level == "warn" || level == "warning") {
            logger::warn("{}", message);
        } else if (level == "error") {
            logger::error("{}", message);
        } else {
            if (!PanelInfoLogging()) return;
            logger::info("{}", message);
        }
    } catch (...) {
        // Fallback: just log the raw argument
        if (!PanelInfoLogging()) return;
        logger::info("JS: {}", argument);
    }
}

// =============================================================================
// CONSOLE MESSAGE CALLBACK
// =============================================================================

void UIManager::OnHostConsole(int level, const char* message)
{
    if (!message) return;
    switch (level) {
        case kConsoleError:
            logger::error("[JS]: {}", message);
            break;
        case kConsoleWarning:
            logger::warn("[JS]: {}", message);
            break;
        case kConsoleDebug:
            if (!PanelInfoLogging()) break;
            logger::debug("[JS]: {}", message);
            break;
        default:
            if (!PanelInfoLogging()) break;
            logger::info("[JS]: {}", message);
            break;
    }
}
