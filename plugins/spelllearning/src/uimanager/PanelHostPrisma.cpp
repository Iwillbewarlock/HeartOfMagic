// The panel on PrismaUI: the calls UIManager made before the panel had a choice of host,
// unchanged (Show/Focus and Unfocus/Hide from the caller's thread included; whether to
// move them onto the main thread is a separate question, docs/ARCHITECTURE.md).

#include "Common.h"
#include "uimanager/PanelHost.h"
#include "uimanager/UIManager.h"

#include "PrismaUI_API.h"

namespace
{
    constexpr auto kPagePath = "SpellLearning/SpellLearningPanel/index.html";

    PRISMA_UI_API::IVPrismaUI1* g_api = nullptr;

    int LevelOf(PRISMA_UI_API::ConsoleMessageLevel level)
    {
        switch (level) {
            case PRISMA_UI_API::ConsoleMessageLevel::Error:
                return UIManager::kConsoleError;
            case PRISMA_UI_API::ConsoleMessageLevel::Warning:
                return UIManager::kConsoleWarning;
            case PRISMA_UI_API::ConsoleMessageLevel::Debug:
                return UIManager::kConsoleDebug;
            default:
                return UIManager::kConsoleLog;
        }
    }

    void OnDomReady([[maybe_unused]] PrismaView view) { UIManager::OnHostDomReady(); }

    void OnConsole([[maybe_unused]] PrismaView view, PRISMA_UI_API::ConsoleMessageLevel level, const char* message)
    {
        UIManager::OnHostConsole(LevelOf(level), message);
    }

    class PrismaHost final : public PanelHost
    {
    public:
        const char* Id() const override { return "prismaui"; }
        const char* Name() const override { return "PrismaUI"; }
        bool AsyncOpen() const override { return false; }

        bool Create() override
        {
            m_view = g_api->CreateView(kPagePath, OnDomReady);
            if (!g_api->IsValid(m_view)) {
                logger::error("UIManager: PrismaUI refused the panel's view");
                return false;
            }
            if (auto* v2 = PRISMA_UI_API::RequestPluginAPI<PRISMA_UI_API::IVPrismaUI2>()) {
                v2->RegisterConsoleCallback(m_view, OnConsole);
                logger::info("UIManager: Console callback registered");
            } else {
                logger::warn("UIManager: PrismaUI v2 API not available - console callback not registered");
            }
            g_api->Hide(m_view);
            return true;
        }

        bool Valid() const override { return g_api && g_api->IsValid(m_view); }

        void RegisterListener(const char* name, Listener fn) override { g_api->RegisterJSListener(m_view, name, fn); }
        void InteropCall(const char* function, const char* argument) override
        {
            g_api->InteropCall(m_view, function, argument);
        }
        void Invoke(const char* script) override { g_api->Invoke(m_view, script, nullptr); }

        bool Open(bool pauseGame) override
        {
            g_api->Show(m_view);
            g_api->Focus(m_view, pauseGame);
            logger::info("UIManager: Show + Focus applied (hasFocus={})", g_api->HasFocus(m_view));
            return true;
        }

        void Close() override
        {
            g_api->Unfocus(m_view);
            g_api->Hide(m_view);
        }

        void ReleaseFocus() override { g_api->Unfocus(m_view); }

    private:
        PrismaView m_view = 0;
    };
}

std::unique_ptr<PanelHost> MakePrismaHost()
{
    if (!g_api) g_api = PRISMA_UI_API::RequestPluginAPI<PRISMA_UI_API::IVPrismaUI1>();
    if (!g_api) {
        logger::info("UIManager: PrismaUI is not loaded or did not answer");
        return nullptr;
    }
    return std::make_unique<PrismaHost>();
}
