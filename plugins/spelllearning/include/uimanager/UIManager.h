#pragma once

#include "Common.h"

#include <atomic>
#include <chrono>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

#include "treebuilder/TreeBuilder.h"
#include "uimanager/PanelHost.h"
#include "uimanager/PanelOpenState.h"
#include "uimanager/ConfigFile.h"
#include "uimanager/TreeRecord.h"

namespace TreeGraftRun
{
    struct HeldLoadOrder;   // TreeGraftRecord.h
}

class UIManager
{
public:
    static UIManager* GetSingleton();

    // Picks the UI host (PanelHost.h: config "panelHost", PrismaUI by default) and makes the panel
    bool Initialize();

    // Panel visibility (single panel with tabs). Through the open state (PanelOpenState.h):
    // on Magelight an open waits for the host's confirmation
    void TogglePanel();
    void ShowPanel();
    void HidePanel();
    // Open, or on its way to open (the host asked); read by Papyrus off the game thread
    bool IsPanelVisible() const { return m_isPanelVisible; }

    // From the panel's host (PanelHost.h). Game thread, but OnHostConsole (any thread)
    static constexpr int kConsoleLog = 0;
    static constexpr int kConsoleWarning = 1;
    static constexpr int kConsoleError = 2;
    static constexpr int kConsoleDebug = 3;
    static void OnHostDomReady();
    static void OnHostConsole(int level, const char* message);
    void OnHostEntered();
    void OnHostExited(const char* why);
    void OnHostRefused(const char* why);
    void OnHostReloaded();

    // The panel key (DirectInput scan code, 0 = none) and whether Risa holds the panel;
    // the host may take the key itself (Magelight). Game thread
    void SetPanelHotkey(std::uint32_t dxScancode);
    void RefreshPanelHotkey();
    // The host opens and closes the panel on the key: the plugin's input sink leaves it alone
    [[nodiscard]] bool HostHandlesPanelKey() const { return m_hostOwnsKey.load(std::memory_order_relaxed); }
    // Escape reaches the page itself: no native Escape fallback
    [[nodiscard]] bool PageGetsEscape() const { return m_pageGetsEscape.load(std::memory_order_relaxed); }

    // Escape pressed while the panel is open: the panel decides (drop the
    // selected spell, else close). The game's input reaches this whether or
    // not the key also gets through to the view, which it does not always.
    void OnEscapePressed();
    bool IsInitialized() const { return m_isInitialized; }
    // Active UI framework id ("prismaui" / "magelight") currently drawing the panel, or "" before init
    [[nodiscard]] const char* ActivePanelHostId() const { return m_host ? m_host->Id() : ""; }
    
    // Settings (the pause also changes how a host-bound panel key opens it)
    void SetPauseGameOnFocus(bool pause);

    // Developer mode, from the config. The panel's ordinary console lines
    // reach SpellLearning.log only while it is on; warnings and errors always
    // do. Off by default, so a player never pays for hundreds of lines per
    // panel load they will not read.
    static void SetPanelInfoLogging(bool enabled) { s_panelInfoLogging.store(enabled, std::memory_order_relaxed); }
    static bool PanelInfoLogging() { return s_panelInfoLogging.load(std::memory_order_relaxed); }
    bool GetPauseGameOnFocus() const { return m_pauseGameOnFocus; }

    // How the panel's saves treat config.json, from the last load
    // (ConfigFile::SaveModeFor). Set and read under the config file lock:
    // the load on the game thread, the saves on their worker.
    static void SetConfigSaveMode(ConfigFile::SaveMode mode) { s_configSaveMode.store(mode, std::memory_order_relaxed); }
    static ConfigFile::SaveMode ConfigSaveMode() { return s_configSaveMode.load(std::memory_order_relaxed); }

    // Send data to Scanner Tab
    void SendSpellData(const std::string& jsonData);
    void UpdateStatus(const std::string& message);
    void SendPrompt(const std::string& promptContent);

    // Send data to Tree Tab (same panel)
    // False when the view is not there and nothing was sent
    bool SendTreeData(const std::string& jsonData);
    // std::hash of the last text SendTreeData sent (0: none yet, or the dev self-test is off -
    // selftest.json read once), for the tree-graft self-test
    [[nodiscard]] std::size_t LastTreeDataHash() const { return m_lastTreeDataHash; }
    void SendSpellInfo(const std::string& jsonData);
    void SendSpellInfoBatch(const std::string& jsonData);
    void UpdateSpellState(const std::string& formId, const std::string& state);
    void UpdateTreeStatus(const std::string& message);
    void SendDeclutterResult(const std::string& jsonData);  // onDeclutterResult (UIManagerDeclutter.cpp)

    // Clipboard support
    void SendClipboardContent(const std::string& content);

    // Progression system notifications
    // masteryOnly: only the mastery part changed (the panel leaves the learning progress alone)
    void NotifyProgressUpdate(RE::FormID formId, float currentXP, float requiredXP, bool masteryOnly = false);
    void NotifyProgressUpdate(const std::string& formIdStr);  // Triggers UI refresh for spell
    void NotifySpellReady(RE::FormID formId);
    void NotifySpellUnlocked(RE::FormID formId, bool success);
    void NotifyLearningTargetSet(const std::string& school, RE::FormID formId, const std::string& spellName);
    void NotifyLearningTargetCleared(RE::FormID formId);  // When a learning target is switched/cleared
    // A school key no longer holds this spell (it stays the target under another
    // key, or was cleared there too): the panel drops its copy of that key
    void NotifyLearningTargetDropped(const std::string& school, RE::FormID formId);
    
    // Game state notifications
    void NotifyMainMenuLoaded();      // Called on kDataLoaded - reset tree states
    void NotifySaveGameLoaded();      // Called on kPostLoadGame - refresh player data
    void SendProgressData(const std::string& jsonData);
    
    // Focus management for main menu → game transition
    void EnsureFocusReleased();       // Call on game load to fix input lock
    
    // Modded XP source notifications
    void NotifyModdedSourceRegistered(const std::string& sourceId, const std::string& displayName,
                                       float multiplier, float cap, bool enabled = true);

    // Spell Research registrations (SpellResearchPatch::StatusJson) to the panel:
    // when it opens and whenever a run changed them. Nothing when SR has no status.
    void NotifySpellResearchStatus();

    // The tree built at game start (UIManagerAutoBuild.cpp; docs/ARCHITECTURE.md,
    // "Tree built at game start"). Game thread.
    enum class StartupTreeState { Missing, Empty, Present, Unreadable };
    // The saved tree's state and the load order fingerprints to the panel
    // (onStartupTreeInfo), at the end of every LoadSpellTree
    void SendStartupTreeInfo(StartupTreeState state, std::size_t nodeCount) noexcept;
    // The load order spell_tree.json was just built and written under, and the spells its
    // build's scan saw (spell_tree_loadorder.json, TreeRecord.h; none: no seen list)
    void RecordTreeLoadOrder(const std::vector<std::string>& seen);
    // An imported tree: the record's seen list belongs to another build - dropped
    void ForgetSeenSpells();
    // A stale edit save dropped spells the session's graft added (`lost`, persistentIds):
    // they leave the seen list and the record's load order and notice go back to `held`
    // (the record's before the graft), so the next start grafts them again
    // (TreeGraftRecord.h StaleGraftSave, RecordAfterLostGraft; Rulings 23, 24). Game thread
    void ForgetLostGraftedSpells(const std::vector<std::string>& lost, const TreeGraftRun::HeldLoadOrder& held);
    // The load order notice the panel asked for, in the corner, at kPostLoadGame;
    // recorded as told only once it was shown
    void ShowPendingLoadOrderNotice();
    // "N new spells joined the spell tree" for the spells a tree graft added (the record's
    // pendingGrafted), in the corner at kPostLoadGame; cleared once it was shown
    void ShowPendingGraftNotice();
    // spell_tree_loadorder.json written (false when it could not be). Game thread
    static bool WriteTreeRecord(const TreeRecordFile::TreeRecord& record);
    // A tree graft made the tree `loadOrder`'s (onTreeGrafted { loadOrder, reload }): the
    // panel's "load order changed" line, decided before the graft, goes (an empty one: not
    // this load order's). `treeReplaced`: a graft journal's recovery moved the tree into
    // place - the panel ends a build at game start and loads the tree again. Game thread
    void NotifyTreeGrafted(const std::string& loadOrder, bool treeReplaced);
    // The main menu opening (at start, or the player quitting a game) to the panel
    // (onMainMenuShown): a run held while a save was loaded goes on there. Once, after Initialize.
    void WatchMainMenu();
    void NotifyMainMenuShown();
    // kNewGame to the panel (onNewGameStarted): a held run waits as for a loaded save
    void NotifyNewGameStarted();
    // The tome pairs changed (SpellTomes.h) to the panel (onSpellTomesChanged): a stale
    // scan is marked, a build at game start that failed is tried once more (autoBuild.js)
    void NotifySpellTomesChanged(const std::string& payload);
    // A game is played: a save loaded or a new game started, until the main menu. Game thread.
    [[nodiscard]] bool IsInGame() const { return m_saveLoaded || m_newGameStarted; }
    // A save is loaded (kPostLoadGame, until the main menu). Game thread.
    [[nodiscard]] bool IsSaveLoaded() const { return m_saveLoaded; }
    // Spells in a saved tree's JSON (every school's nodes), before any validation
    [[nodiscard]] static std::size_t CountTreeNodes(const nlohmann::json& tree);
    // SaveSpellTree's text has spells (a text scan, TreeSaveCheck.h): the check's time in ms,
    // nothing (logged) when it has none
    [[nodiscard]] static std::optional<long long> CheckTreeHasSpells(const std::string& treeText);

    // Game thread: Pre Req Master scoring is over - its result to the panel, or the error (UIManagerPreReqMaster.cpp)
    void FinishPRMScore(const nlohmann::json* result, const std::string& error);

    // File paths
    static std::filesystem::path GetPromptFilePath();
    static std::filesystem::path GetTreeFilePath();
    static std::filesystem::path GetTreeLoadOrderFilePath();

    // The scan at game start (AutoScan.cpp) takes the panel scans' turn: false
    // when a scan runs. Any thread. EndOtherScan lets it go, and starts a scan
    // the panel asked for meanwhile (EndScan).
    [[nodiscard]] bool TryBeginOtherScan();
    void EndOtherScan() noexcept;

private:
    UIManager() = default;
    ~UIManager() = default;
    UIManager(const UIManager&) = delete;
    UIManager& operator=(const UIManager&) = delete;

    // Registers every page-to-plugin listener with the host (UIManagerCore.cpp)
    void RegisterListeners();
    // Runs a step's actions (PanelOpenState.h) outside the open-state lock
    void ApplyOpenActions(std::uint32_t actions);

    // Scanner tab callbacks
    // A scan (UIManagerScanner.cpp): the form reads in one game thread task
    // (CollectScan), the text work on a worker thread (PrepareScanText), the form
    // writes and the panel in a second game thread task (FinishScan). One at a
    // time; a request meanwhile waits (one per mode) and EndScan starts it. The
    // steps pass a ScanTicket along; letting go of its last copy ends the scan.
    struct ScanTicket;
    static void OnScanSpells(const char* argument);
    void RequestScan(std::string argStr);
    // false when it could not start (logged; the running flag is cleared)
    bool LaunchScan(std::string argStr) noexcept;
    void StartScan(std::string argStr, std::shared_ptr<ScanTicket> ticket);
    void CollectScan(const std::string& argStr, std::shared_ptr<ScanTicket> ticket);
    static std::string PrepareScanText(nlohmann::json&& output, bool tomeScan);
    void FinishScan(std::string result, bool tomeScan) noexcept;
    void StoreAndSendFullScan(std::string result);
    void EndScan() noexcept;
    // What the panel is told when a scan throws (onScanFailed); never throws itself
    void ReportScanFailure(const char* what, bool tomeScan) noexcept;
    static void OnSaveOutput(const char* argument);
    static void OnLoadPrompt(const char* argument);
    
    // Tree tab callbacks
    static void OnLoadSpellTree(const char* argument);
    static void OnGetSpellInfo(const char* argument);
    static void OnGetSpellInfoBatch(const char* argument);
    static void OnGetSpellIcon(const char* argument);
    static void OnSaveSpellTree(const char* argument);
    // A build's Apply (UIManagerAutoBuild.cpp): the same save, and the load order it was built under recorded
    static void OnSaveBuiltSpellTree(const char* argument);
    // An Import (UIManagerAutoBuild.cpp): the same save, and the record's seen list dropped
    static void OnSaveImportedSpellTree(const char* argument);
    // Who saves: an edit, a repair (the record left as it is), a build's Apply, an Import
    enum class TreeSaveKind { Edit, Built, Imported };
    // The three saves (UIManagerTree.cpp); Built: the load order and the seen list recorded
    // (spell_tree_loadorder.json), Imported: the seen list dropped
    static void SaveSpellTreeFromPanel(const char* argument, TreeSaveKind kind);
    
    // Progression callbacks
    static void OnSetLearningTarget(const char* argument);
    static void OnClearLearningTarget(const char* argument);
    static void OnUnlockSpell(const char* argument);
    static void OnGetProgress(const char* argument);
    static void OnCheatUnlockSpell(const char* argument);
    static void OnRelockSpell(const char* argument);
    static void OnSetSpellXP(const char* argument);
    static void OnSetRequiredXP(const char* argument);
    static void OnGetPlayerKnownSpells(const char* argument);
    static void OnSetPauseGameOnFocus(const char* argument);
    static void OnSetTreePrerequisites(const char* argument);
    
    // Unified config callbacks
    static void OnLoadUnifiedConfig(const char* argument);
    static void OnSaveUnifiedConfig(const char* argument);  // UIManagerConfigSave.cpp

    // Clipboard callbacks
    static void OnGetClipboard(const char* argument);
    // The argument is the text itself (UTF-8, at most 64 KB, UIManagerIO.cpp), put on the clipboard as CF_UNICODETEXT
    static void OnSetClipboard(const char* argument);

    // Panel log lines into the plugin log
    static void OnLogMessage(const char* argument);
    // The build at game start's steps, always logged; "notice" queues the corner message
    static void OnAutoBuildEvent(const char* argument);

    // Procedural tree generation (C++ native)
    static void OnProceduralTreeGenerate(const char* argument);

    // Pre Req Master NLP scoring (C++ native, UIManagerPreReqMaster.cpp)
    static void OnPreReqMasterScore(const char* argument);

    // Tree declutter before save (C++ native, UIManagerDeclutter.cpp)
    static void OnDeclutterTree(const char* argument);
    static void OnDeclutterCancel(const char* argument);

    // Panel control callbacks
    static void OnHidePanel(const char* argument);
    static void OnLoadThemes(const char* argument);

    // Main-thread bodies executed via PanelFrameQueue (public methods dispatch here so
    // PrismaUI Show/Focus and Magelight state stay strictly serialized on Main::Update)
    void TogglePanelNow();
    void ShowPanelNow();
    void HidePanelNow();
    void EnsureFocusReleasedNow();
    void OnEscapePressedNow();
    void SetPauseGameOnFocusNow(bool pause);
    void SetPanelHotkeyNow(std::uint32_t dxScancode);
    void RefreshPanelHotkeyNow();
    void OnHostRefusedNow(const char* why);

    // Preset file I/O callbacks
    static void OnSavePreset(const char* argument);
    static void OnDeletePreset(const char* argument);
    // {type, oldName, newName, data}: the new file written first, the old one deleted only once it is
    static void OnRenamePreset(const char* argument);
    static void OnLoadPresets(const char* argument);

    // Every call into the panel goes through here. Work that finished on a
    // background thread reaches the panel some time later, and by then the
    // view may have been torn down - and a call on a dead view is not
    // something the hosts define. Valid is cheap; the Notify functions
    // already did this by hand, the completion paths did not.
    bool ViewReady() const;
    void CallView(const char* function, const char* payload);
    // A host was found and the panel made (the old m_prismaUI checks)
    [[nodiscard]] bool HasHost() const { return m_host != nullptr; }

    // The panel's host (PanelHost.h); set once in Initialize, never replaced
    std::unique_ptr<PanelHost> m_host;
    // The open state, under m_openMutex (input, game and host threads drive it)
    std::mutex m_openMutex;
    PanelOpen::State m_openState = PanelOpen::State::kClosed;
    // Page loads seen (DOM ready) and the count when the last open was announced; under
    // m_openMutex. An announce made before a load's DOM ready reaches that load
    std::uint64_t m_domReadyCount = 0;
    std::uint64_t m_announcedAtDomReady = 0;
    std::atomic<bool> m_isPanelVisible{false};  // open or opening; read by Papyrus off the game thread
    std::atomic<bool> m_hostOwnsKey{false};
    std::atomic<bool> m_pageGetsEscape{false};
    std::uint32_t m_panelHotkey = 66;   // F8, until the config says otherwise. Game thread
    static inline std::atomic<bool> s_panelInfoLogging{false};
    static inline std::atomic<ConfigFile::SaveMode> s_configSaveMode{ConfigFile::SaveMode::Normal};
    std::atomic<bool> m_isInitialized{false};  // read by Risa's Open callback off the game thread (RisaMenu.cpp)
    bool m_hasFocus = false;  // Track if we have focus (for main menu → game fix)
    bool m_pauseGameOnFocus = false;  // Default false to avoid input conflicts with menu mods in heavy modlists
    
    // Background computation guards - prevent concurrent builds/scoring
    std::atomic<bool> m_treeBuildInProgress{false};

    // The last full scan, exactly as sent to the panel, and its number. A tree
    // build names the spells it wants by id and scan number instead of sending
    // the 9-20 MB back; the text is parsed on the build thread, not here.
    // Game thread only.
    std::shared_ptr<const std::string> m_scanText;
    std::uint32_t m_scanId = 0;
    std::atomic<bool> m_prmScoreInProgress{false};

    // Whether a scan is between RequestScan and EndScan, and the requests that
    // came in meanwhile (the latest of each mode). Under m_scanMutex.
    std::mutex m_scanMutex;
    bool m_scanRunning = false;
    std::optional<std::string> m_queuedFullScan;
    std::optional<std::string> m_queuedTomeScan;

    // The load order the panel asked to be told about; shown at the next save
    // load (the main menu has no corner messages), then cleared. Game thread only.
    std::string m_pendingLoadOrderNotice;
    // A save is loaded (NotifySaveGameLoaded, kPostLoadGame; false again when the main
    // menu opens): a notice asked for meanwhile is shown at once. Game thread only.
    bool m_saveLoaded = false;
    bool m_newGameStarted = false;   // kNewGame (m_saveLoaded stays false there), until the main menu
    std::size_t m_lastTreeDataHash = 0;   // SendTreeData's last text, only while the dev self-test
                                          // (selftest.json) is on; 0 otherwise. Game thread only.

};
