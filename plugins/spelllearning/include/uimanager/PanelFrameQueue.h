#pragma once

#include <functional>

// Main::Update frame queue for panel open/close/focus and Magelight host events.
// Ensures PrismaUI Show/Focus/Hide/Unfocus and PanelHostMagelight state (g_requested,
// g_own, g_dropNextEntered) are touched on the real game main thread in strict FIFO order,
// even while paused or at the main menu.
//
// When the Main::Update hook is not installed (e.g. VR or an unrecognised runtime), callers
// fall back to AddTaskToGameThread (never inline under a mutex).
namespace PanelFrameQueue
{
    // Install the Main::Update write_call<5> frame hook once (SKSEPluginLoad).
    bool Install();
    [[nodiscard]] bool IsInstalled() noexcept;

    // True only on the real engine main thread (RE::Main::threadID), not SKSE worker tasks.
    [[nodiscard]] bool IsOnMainThread() noexcept;

    // Queue work for the next Main::Update frame (never inline; safe from JS listeners and
    // Magelight event callbacks). critical=true reserves extra headroom so close/exit/refusal
    // transitions are never dropped under burst traffic.
    void PostDeferred(const char* name, std::function<void()> fn, bool critical = false);

    // Run inline on the real main thread if FIFO allows (no future-epoch deferred item ahead
    // and not already dispatching); otherwise enqueue for the next Main::Update frame.
    // Note: calls made re-entrantly from inside an active Drain() task are queued for the next frame.
    void PostOrRun(const char* name, std::function<void()> fn, bool critical = false);
}
