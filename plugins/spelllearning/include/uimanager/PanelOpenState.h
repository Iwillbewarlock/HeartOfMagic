#pragma once

// The panel's open state, kept apart from any UI host so it can be checked offline
// (tools/panel-open-state-check). PrismaUI opens a view at once; Magelight only queues
// the request (RequestUIMode), confirms it later (UIModeEntered), may refuse it
// (UIModeRefused, or Busy while another mod holds the screen), and can open or close
// the panel itself (its hotkey binding, Escape, PageUp, a load). Each input below
// returns the next state and what the caller must do, as bits.
//
// Not thread-safe: UIManager holds its mutex around every call. In practice every caller
// is on the game thread (the input sink runs there on SE/AE, Papyrus, Risa and the page's
// HidePanel post their work there, Magelight's events come as game-thread tasks); the
// host calls after a step run outside the lock, so two threads driving it at once could
// reorder them - UIManager logs a warning when a caller is off the game thread.

#include <cstdint>

namespace PanelOpen
{
    enum class State : std::uint8_t
    {
        kClosed,
        kOpening,  // asked the host; it has not confirmed (Magelight only)
        kOpen
    };

    // What the caller does, in this order: ask or tell the host, then the panel's own
    // side (onPanelShowing and the MenuOpened event; onPanelHiding and MenuClosed)
    enum Action : std::uint32_t
    {
        kNone = 0,
        kHostOpen = 1u << 0,    // Show + Focus / RequestUIMode
        kHostClose = 1u << 1,   // Unfocus + Hide / ReleaseUIMode + hide
        kHostCancel = 1u << 2,  // withdraw a request the host has not run (CancelUIModeRequest)
        kAnnounce = 1u << 3,    // the panel is now open: tell the page and other mods
        kCleanUp = 1u << 4,     // the panel is now closed: tell the page and other mods
        kSayRefused = 1u << 5   // the host would not open it: a HUD line and a log line
    };

    struct Step
    {
        State next;
        std::uint32_t actions;
    };

    // The player or a mod asks to open. asyncHost: the host confirms later (Magelight)
    [[nodiscard]] constexpr Step RequestOpen(State s, bool asyncHost) noexcept
    {
        if (s != State::kClosed) return { s, kNone };
        return asyncHost ? Step{ State::kOpening, kHostOpen } : Step{ State::kOpen, kHostOpen | kAnnounce };
    }

    // The player, the page or a mod asks to close
    [[nodiscard]] constexpr Step RequestClose(State s) noexcept
    {
        switch (s) {
            case State::kOpen:
                return { State::kClosed, kHostClose | kCleanUp };
            case State::kOpening:
                return { State::kClosed, kHostCancel };  // never announced: nothing for the page
            default:
                return { s, kNone };
        }
    }

    [[nodiscard]] constexpr Step Toggle(State s, bool asyncHost) noexcept
    {
        return s == State::kClosed ? RequestOpen(s, asyncHost) : RequestClose(s);
    }

    // The host says the panel holds the screen now. From kClosed too: the host's own
    // hotkey opened it, or a request withdrawn too late (Denied) ran anyway
    [[nodiscard]] constexpr Step HostEntered(State s) noexcept
    {
        if (s == State::kOpen) return { s, kNone };
        return { State::kOpen, kAnnounce };
    }

    // The host would not open it (UIModeRefused, Busy, a failed call)
    [[nodiscard]] constexpr Step HostRefused(State s) noexcept
    {
        if (s != State::kOpening) return { s, kNone };
        return { State::kClosed, kSayRefused };
    }

    // The host closed it (Escape, PageUp, its hotkey, a load, another mod took the screen)
    [[nodiscard]] constexpr Step HostExited(State s) noexcept
    {
        switch (s) {
            case State::kOpen:
                return { State::kClosed, kCleanUp };
            case State::kOpening:
                return { State::kClosed, kNone };
            default:
                return { s, kNone };
        }
    }

    [[nodiscard]] constexpr const char* Name(State s) noexcept
    {
        switch (s) {
            case State::kClosed:
                return "closed";
            case State::kOpening:
                return "opening";
            default:
                return "open";
        }
    }
}
