#pragma once

// What the panel needs from a web UI host, and nothing else. UIManager talks to one
// of these and never to PrismaUI or Magelight directly; each host's types stay in its
// own .cpp (PanelHostPrisma.cpp, PanelHostMagelight.cpp). The host reports back
// through UIManager's OnHost* functions (DOM ready, console lines, opened, closed,
// refused) - on the game thread, but for console lines, which may come on the host's
// render thread and only log.
//
// Which host: config.json "panelHost" ("prismaui" | "magelight"), read when the view
// is made (kDataLoaded); one installed -> that one; none -> no panel (logged).

#include <cstdint>
#include <memory>

class PanelHost
{
public:
    // A page-to-plugin listener: the page's window.<name>(argument)
    using Listener = void (*)(const char* argument);

    virtual ~PanelHost() = default;

    // "prismaui" / "magelight": the config value and the log tag
    [[nodiscard]] virtual const char* Id() const = 0;
    // As the player knows it, for the log and the HUD
    [[nodiscard]] virtual const char* Name() const = 0;

    // The host confirms an open later (Magelight: RequestUIMode queues the entry)
    [[nodiscard]] virtual bool AsyncOpen() const = 0;

    // Makes the panel's view, hidden. Once. False when refused (logged)
    virtual bool Create() = 0;
    // Made, and the host still has it
    [[nodiscard]] virtual bool Valid() const = 0;

    virtual void RegisterListener(const char* name, Listener fn) = 0;
    // Plugin to page: window.<function>(argument)
    virtual void InteropCall(const char* function, const char* argument) = 0;
    // A script into the page (the callCpp bridge at DOM ready)
    virtual void Invoke(const char* script) = 0;

    // Show the panel and give it the keyboard and mouse. False: refused at once
    // (Busy, a failed call; the reason is logged and in LastRefusal())
    virtual bool Open(bool pauseGame) = 0;
    // Give the keyboard and mouse back and hide the panel
    virtual void Close() = 0;
    // Withdraw an open the host has not run yet (async hosts)
    virtual void CancelOpen() {}
    // After a load: whatever focus the host still holds for the panel goes
    virtual void ReleaseFocus() = 0;
    [[nodiscard]] virtual const char* LastRefusal() const { return ""; }
    // The last Open() was refused because another mod holds the screen (the HUD says so)
    [[nodiscard]] virtual bool LastRefusalBusy() const { return false; }

    // The panel key: true when the host now opens and closes the panel on that key
    // itself (Magelight's BindHotkey), so the plugin's own input sink leaves it alone.
    // 0 = no key. Called again whenever the key, the pause setting or Risa's hold changes
    virtual bool BindPanelKey([[maybe_unused]] std::uint32_t dxScancode, [[maybe_unused]] bool pauseGame) { return false; }
    [[nodiscard]] virtual bool OwnsPanelKey() const { return false; }
    // Escape reaches the page itself (the native Escape fallback is for hosts where it may not)
    [[nodiscard]] virtual bool PageGetsEscape() const { return false; }
};

// nullptr when that host is not installed, did not answer, or is too old (logged)
std::unique_ptr<PanelHost> MakePrismaHost();
std::unique_ptr<PanelHost> MakeMagelightHost();
