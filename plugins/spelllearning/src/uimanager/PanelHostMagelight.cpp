// The panel on Magelight UI (Nexus 193303; plugins/MagelightUI_API.h, MIT). Shaped after
// the author's Lifecast backend (D:/DEV/lifecast-kr plugin-skse/src/Panel/MagelightBackend.cpp).
//
// What differs from PrismaUI (docs/CPP.md of Magelight):
// - RequestUIMode only queues the entry: UIModeEntered confirms it, UIModeRefused or Busy
//   says no. A close before the entry withdraws it (CancelUIModeRequest, then release).
// - Listeners run on Magelight's render/page thread: work for the game goes through
//   PostGameTask (ThreadUtils.h t_gameTaskPoster), never SKSE AddTask.
// - While UI mode is on, keyboard events end at Magelight's sink: the panel key is bound
//   with BindHotkey, and Escape goes to the page (SetEscapeCapture).
// - With its page thread a plain view loads only at the first in-game frame: the panel's
//   view asks for the main menu (SetViewMainMenu, 1.7.1) so the build there still runs.

#include "Common.h"
#include "ThreadUtils.h"
#include "uimanager/PanelFrameQueue.h"
#include "uimanager/PanelHost.h"
#include "uimanager/UIManager.h"

#include "MagelightUI_API.h"

#include <atomic>
#include <filesystem>
#include <memory>
#include <string>
#include <vector>

namespace
{
    namespace ML = MAGELIGHT_API;

    constexpr auto kModId = "HeartOfMagic";
    constexpr auto kViewName = "panel";
    constexpr auto kPanelFile = "Data\\PrismaUI\\views\\SpellLearning\\SpellLearningPanel\\index.html";
    // SetViewMainMenu; PostGameTask (0.30.1) and CancelUIModeRequest (1.1.0) are older
    constexpr std::uint32_t kMinHost = ML::PackVersion(1, 7, 1);

    const ML::MagelightApi4* g_api = nullptr;
    ML::ModId g_mod = 0;
    std::atomic<ML::ViewId> g_view{ 0 };
    std::atomic<bool> g_dead{ false };

    // Main thread (serialized via PanelFrameQueue: events and UIManager's Open/Close calls)
    bool g_requested = false;   // RequestUIMode returned Ok, no Entered/Refused yet
    bool g_own = false;         // UIModeEntered for our view, and neither its Exited nor our Close since
    // A close came after the host had already run our entry (CancelUIModeRequest: Denied):
    // its UIModeEntered is on its way and is not an open - it is let go, not announced
    bool g_dropNextEntered = false;
    // Set when an asynchronous UIModeRefused arrives because another mod holds the screen
    bool g_asyncRefusalBusy = false;

    const char* LastError()
    {
        if (!g_api || !g_mod || !g_api->GetLastErrorMessage) return "";
        const char* e = g_api->GetLastErrorMessage(g_mod);
        return e ? e : "";
    }

    bool OwnsMode() { return g_api && g_mod && g_api->GetUIModeOwner() == g_mod; }

    // ---- page to plugin -------------------------------------------------------------

    void RunPosted(void* user)
    {
        std::unique_ptr<std::function<void()>> task(static_cast<std::function<void()>*>(user));
        (*task)();
    }

    bool PostToGame(std::function<void()>&& task)
    {
        if (!g_api || !g_api->PostGameTask) return false;
        auto boxed = std::make_unique<std::function<void()>>(std::move(task));
        if (g_api->PostGameTask(&RunPosted, boxed.get()) != ML::Result::Ok) {
            return false;
        }
        boxed.release();
        return true;
    }

    struct ListenerBox
    {
        PanelHost::Listener fn;
        const char* name;
    };

    // Render or page thread. HoM's listeners copy or parse the argument and post their
    // game work; inside this call their posts go through PostGameTask
    // Sets the poster for the length of a listener call and puts back what was there (a
    // listener called inside another keeps the outer one's poster after it returns)
    struct PosterScope
    {
        GameTaskPoster previous = t_gameTaskPoster;
        PosterScope() { t_gameTaskPoster = &PostToGame; }
        ~PosterScope() { t_gameTaskPoster = previous; }
        PosterScope(const PosterScope&) = delete;
        PosterScope& operator=(const PosterScope&) = delete;
    };

    void ListenerThunk([[maybe_unused]] ML::ViewId view, const char* argument, void* user)
    {
        const auto* box = static_cast<const ListenerBox*>(user);
        const PosterScope poster;
        try {
            box->fn(argument ? argument : "");
        } catch (const std::exception& e) {
            logger::error("UIManager: panel listener '{}' threw: {}", box->name, e.what());
        } catch (...) {
            logger::error("UIManager: panel listener '{}' threw", box->name);
        }
    }

    // ---- host to plugin -------------------------------------------------------------

    int LevelOf(std::int32_t x)
    {
        switch (x) {
            case 2:
                return UIManager::kConsoleError;
            case 1:
                return UIManager::kConsoleWarning;
            default:
                return UIManager::kConsoleLog;
        }
    }

    // Main-thread handler for copied Magelight event values (runs via PanelFrameQueue so
    // g_requested/g_own/g_dropNextEntered and UIManager open state never race Open/Close).
    void HandleEventOnMainThread(ML::Event type, ML::ViewId evView, std::string detail)
    {
        const ML::ViewId view = g_view.load(std::memory_order_acquire);
        const bool ours = view != 0 && evView == view;
        auto* ui = UIManager::GetSingleton();
        switch (type) {
            case ML::Event::ViewDomReady:
                if (!ours || g_dead.load(std::memory_order_acquire)) return;
                logger::info("UIManager: [magelight] DOM ready - SetEscapeCapture -> {}",
                    static_cast<int>(g_api->SetEscapeCapture(view, true)));
                UIManager::OnHostDomReady();
                return;
            case ML::Event::ViewReloaded:
                if (!ours || g_dead.load(std::memory_order_acquire)) return;
                logger::info("UIManager: [magelight] the page was loaded again ({}) - its ready flow ran again", detail);
                ui->OnHostReloaded();
                return;
            case ML::Event::ViewLoadFailed:
                if (ours) logger::error("UIManager: [magelight] the panel's page did not load: {}", detail);
                return;
            case ML::Event::UIModeEntered:
                if (!ours) return;
                g_requested = false;
                if (g_dead.load(std::memory_order_acquire)) {
                    g_dropNextEntered = false;
                    g_own = false;
                    g_api->ShowView(view, false);
                    if (OwnsMode()) g_api->ReleaseUIMode(g_mod);
                    ui->OnHostExited("Magelight's overlay is off");
                    return;
                }
                if (g_dropNextEntered) {
                    // The entry of an open the panel closed before it ran: give the screen back
                    g_dropNextEntered = false;
                    g_own = false;
                    g_api->ShowView(view, false);
                    if (OwnsMode()) g_api->ReleaseUIMode(g_mod);
                    logger::info("UIManager: [magelight] the entry of an open closed early came in - let go, not announced");
                    return;
                }
                g_own = true;
                g_api->ShowView(view, true);
                ui->OnHostEntered();
                return;
            case ML::Event::UIModeExited:
                if (!ours && !g_own) return;
                if (!g_own && g_requested) {
                    // An older session's exit, arriving after a new open was asked for: that open stands
                    logger::info("UIManager: [magelight] an earlier UI mode ended while a new open waits - kept");
                    return;
                }
                g_own = false;
                g_requested = false;
                if (view) g_api->ShowView(view, false);
                ui->OnHostExited(!detail.empty() ? detail.c_str() : "UI mode ended");
                return;
            case ML::Event::UIModeRefused:
                if (!ours) return;
                g_requested = false;
                g_dropNextEntered = false;
                {
                    const auto owner = (g_api && g_api->GetUIModeOwner) ? g_api->GetUIModeOwner() : 0;
                    g_asyncRefusalBusy = (owner != 0 && owner != g_mod);
                }
                // A late refusal of an older request leaves an open panel on screen
                if (!g_own) g_api->ShowView(view, false);
                ui->OnHostRefused(!detail.empty() ? detail.c_str() : "refused");
                return;
            case ML::Event::FocusDenied:
                logger::info("UIManager: [magelight] another mod ({}) asked for the screen while the panel holds it", detail);
                return;
            case ML::Event::RenderDead:
                logger::error("UIManager: [magelight] Magelight turned its overlay off for this session - no panel");
                g_dropNextEntered = false;
                if (g_own || g_requested || ui->IsPanelVisible()) {
                    g_own = g_requested = false;
                    ui->OnHostExited("Magelight's overlay is off");
                }
                return;
            default:
                return;
        }
    }

    // Magelight delivers CallbackThread::GameThread via SKSE tasks, which can run on job worker
    // threads off Main::Update. Copy all EventData fields by value and serialize on Main::Update.
    void OnEvent(const ML::EventData* ev, void*)
    {
        if (!ev) return;
        const ML::Event type = ev->type;
        const ML::ViewId evView = ev->view;
        const char* detail = ev->detail ? ev->detail : "";
        if (type == ML::Event::ConsoleMessage) {
            const ML::ViewId view = g_view.load(std::memory_order_acquire);
            if (view != 0 && evView == view) UIManager::OnHostConsole(LevelOf(ev->x), detail);
            return;
        }
        if (type == ML::Event::RenderDead) {
            // Immediate kill barrier so no Open() on the main thread touches a dead renderer
            g_dead.store(true, std::memory_order_release);
        }
        const bool critical = (type == ML::Event::UIModeExited || type == ML::Event::UIModeRefused ||
                               type == ML::Event::RenderDead || type == ML::Event::UIModeEntered);
        std::string detailCopy(detail);
        PanelFrameQueue::PostDeferred("Magelight.OnEvent", [type, evView, detailCopy = std::move(detailCopy)]() mutable {
            HandleEventOnMainThread(type, evView, std::move(detailCopy));
        }, critical);
    }

    void OnHostLog(int level, const char* message, void*)
    {
        const char* m = message ? message : "";
        if (level >= 2) {
            logger::error("UIManager: [magelight] {}", m);
        } else if (level == 1) {
            logger::warn("UIManager: [magelight] {}", m);
        } else {
            logger::info("UIManager: [magelight] {}", m);
        }
    }

    std::string PanelPath()
    {
        wchar_t exe[MAX_PATH] = {};
        ::GetModuleFileNameW(nullptr, exe, MAX_PATH);
        const auto u8 = (std::filesystem::path(exe).parent_path() / kPanelFile).u8string();
        return std::string(reinterpret_cast<const char*>(u8.data()), u8.size());
    }

    class MagelightHost final : public PanelHost
    {
    public:
        const char* Id() const override { return "magelight"; }
        const char* Name() const override { return "Magelight UI"; }
        bool AsyncOpen() const override { return true; }

        bool Create() override
        {
            if (g_view) return true;
            m_path = PanelPath();
            ML::ViewDesc d{};
            d.size = sizeof(ML::ViewDesc);
            d.name = kViewName;
            d.htmlPath = m_path.c_str();
            d.anchor = ML::Anchor::TopLeft;
            d.fullscreen = true;
            d.clickThrough = false;
            d.startVisible = false;
            d.layer = ML::Layer::Panel;
            d.uiScale = 0.0f;
            d.onDomReady = nullptr;  // the ViewDomReady event, on the game thread
            ML::ViewId view = 0;
            const auto r = g_api->CreateViewEx(g_mod, &d, &view);
            logger::info("UIManager: [magelight] CreateViewEx(\"{}\") -> {} view {} {}", m_path, static_cast<int>(r), view,
                r == ML::Result::Ok ? "" : LastError());
            if (r != ML::Result::Ok || !view) {
                // Clean up mod registration immediately on Create failure so fallback to PrismaUI
                // does not leave a dangling OnEvent sink (never call UnregisterMod in static dtor).
                if (g_api && g_mod && g_api->UnregisterMod) {
                    g_api->UnregisterMod(g_mod);
                }
                g_mod = 0;
                return false;
            }
            g_view = view;
            if (g_api->QueryCapability("mainMenu") == 1) {
                logger::info("UIManager: [magelight] SetViewMainMenu -> {}",
                    static_cast<int>(g_api->SetViewMainMenu(g_view, true)));
            } else {
                logger::info("UIManager: [magelight] no main-menu pages on this host (VR, or its page thread is off): "
                             "the panel loads at the first in-game frame, and a build at game start waits for it");
            }
            return true;
        }

        bool Valid() const override { return g_api && g_mod && g_view && !g_dead; }

        void RegisterListener(const char* name, Listener fn) override
        {
            auto box = std::make_unique<ListenerBox>(ListenerBox{ std::move(fn), name });
            const auto r = g_api->RegisterJSListenerEx(g_view, name, &ListenerThunk, box.get());
            if (r != ML::Result::Ok) {
                logger::error("UIManager: [magelight] listener '{}' refused ({}): {}", name, static_cast<int>(r), LastError());
                return;
            }
            // Intentional process-lifetime leak on success: Magelight's render/page thread may
            // invoke ListenerThunk during shutdown after static UIManager destruction.
            (void)box.release();
        }

        void InteropCall(const char* function, const char* argument) override
        {
            g_api->InteropCall(g_view, function, argument ? argument : "");
        }

        void Invoke(const char* script) override { g_api->InvokeJS(g_view, script); }

        bool Open(bool pauseGame) override
        {
            m_refusal.clear();
            m_refusalBusy = false;
            g_asyncRefusalBusy = false;
            if (g_dead.load(std::memory_order_acquire)) {
                m_refusal = "Magelight overlay is off";
                return false;
            }
            g_dropNextEntered = false;
            // Reclaim: a release of ours that has not run yet is withdrawn instead of closing this open
            const std::uint32_t flags = ML::kUIModeFlagReclaim | (pauseGame ? ML::kUIModeFlagPause : 0u);
            g_api->ShowView(g_view, true);
            const auto r = g_api->RequestUIMode(g_view, flags);
            logger::info("UIManager: [magelight] RequestUIMode(pause {}) -> {}", pauseGame, static_cast<int>(r));
            if (r == ML::Result::Ok) {
                g_requested = true;
                return true;
            }
            g_api->ShowView(g_view, false);
            m_refusalBusy = r == ML::Result::Busy;
            m_refusal = m_refusalBusy ? "another mod holds the screen" : LastError();
            if (m_refusal.empty()) m_refusal = "refused";
            return false;
        }

        void Close() override
        {
            if (g_requested) {
                // An open the host may not have run: withdraw it before any release, as the header asks.
                // Denied: the entry already ran and its UIModeEntered is on its way - let that one go
                const auto c = g_api->CancelUIModeRequest(g_mod);
                logger::info("UIManager: [magelight] close while an open waits - CancelUIModeRequest -> {}", static_cast<int>(c));
                if (c != ML::Result::Ok) g_dropNextEntered = true;
            }
            g_requested = false;
            if (OwnsMode()) {
                logger::info("UIManager: [magelight] ReleaseUIMode -> {}", static_cast<int>(g_api->ReleaseUIMode(g_mod)));
            }
            // The panel gave the screen up: its UIModeExited, still on its way, must not close an
            // open asked for after this (the stale-exit check in OnEvent reads g_own)
            g_own = false;
            g_api->ShowView(g_view, false);
        }

        void CancelOpen() override { Close(); }

        void ReleaseFocus() override
        {
            if (g_requested || g_own || OwnsMode()) Close();
        }

        const char* LastRefusal() const override { return m_refusal.c_str(); }
        bool LastRefusalBusy() const override { return m_refusalBusy || g_asyncRefusalBusy; }

        bool BindPanelKey(std::uint32_t dxScancode, bool pauseGame) override
        {
            if (!Valid()) return false;
            // Every settings save comes through here: an unchanged binding stays (no unbind gap)
            if (m_ownsKey && dxScancode == m_boundKey && pauseGame == m_boundPause) return true;
            if (m_ownsKey || m_boundKey != 0) {
                // Scancode 0: every binding of the view. Magelight.json may have moved the key to
                // another scancode at bind time (MagelightApi4.cpp BindHotkey), and an unbind of
                // the asked one would leave that one bound
                g_api->BindHotkey(g_view, 0, ML::kHotkeyActionUnbind);
                m_boundKey = 0;
            }
            m_ownsKey = false;
            if (dxScancode == 0) return false;
            const auto action = pauseGame ? ML::kHotkeyActionToggleUIModePaused : ML::kHotkeyActionToggleUIMode;
            const auto r = g_api->BindHotkey(g_view, dxScancode, action);
            if (r == ML::Result::Ok) {
                m_boundKey = dxScancode;
                m_boundPause = pauseGame;
                m_ownsKey = true;
                logger::info("UIManager: [magelight] panel key {} bound (pause {})", dxScancode, pauseGame);
            } else {
                logger::warn("UIManager: [magelight] panel key {} not bound ({}): {} - the plugin's own key handler "
                             "opens the panel; close it with Escape or its close button",
                    dxScancode, static_cast<int>(r), LastError());
            }
            return m_ownsKey;
        }

        bool OwnsPanelKey() const override { return m_ownsKey; }
        bool PageGetsEscape() const override { return true; }

    private:
        std::string m_path;
        std::string m_refusal;
        bool m_refusalBusy = false;
        std::uint32_t m_boundKey = 0;
        bool m_boundPause = false;
        bool m_ownsKey = false;
    };
}

std::unique_ptr<PanelHost> MakeMagelightHost()
{
    g_api = ML::RequestApi4();
    if (!g_api) {
        logger::info("UIManager: Magelight UI is not loaded or did not answer");
        return nullptr;
    }
    logger::info("UIManager: [magelight] host \"{}\" ({})", g_api->hostVersion ? g_api->hostVersion : "?",
        g_api->hostVersionNumber);
    if (g_api->hostVersionNumber < kMinHost) {
        logger::warn("UIManager: [magelight] host {} is older than 1.7.1 - not used for the panel", g_api->hostVersionNumber);
        return nullptr;
    }
    ML::ModDesc d{};
    d.size = sizeof(ML::ModDesc);
    d.modId = kModId;
    d.displayName = "Heart of Magic";
    d.modVersion = 0;
    d.minHostVersion = kMinHost;
    d.callbackThread = ML::CallbackThread::GameThread;
    d.onEvent = &OnEvent;
    d.onLog = &OnHostLog;
    d.user = nullptr;
    d.sessionName = nullptr;
    const auto r = g_api->RegisterMod(&d, &g_mod);
    if (r != ML::Result::Ok || !g_mod) {
        logger::warn("UIManager: [magelight] RegisterMod(\"{}\") -> {}", kModId, static_cast<int>(r));
        g_mod = 0;
        return nullptr;
    }
    return std::make_unique<MagelightHost>();
}
