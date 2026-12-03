#include "Common.h"
#include "ThreadUtils.h"
#include "uimanager/PanelFrameQueue.h"
#include "uimanager/PanelFrameQueueCore.h"

#include <atomic>
#include <cstdint>
#include <memory>
#include <vector>

namespace PanelFrameQueue
{
    namespace
    {
        PanelFrame::QueueCore g_core;
        REL::Relocation<void (*)()> g_originalFrame;
        std::atomic<bool> g_installed{ false };
        std::atomic<std::uint32_t> g_mainThreadId{ 0 };
        // Tracks in-flight fallback tasks (VR / unverified game versions) so PostOrRun
        // never overtakes an earlier PostDeferred queued on AddTaskToGameThread.
        std::atomic<std::size_t> g_fallbackInFlight{ 0 };

        void LogTaskError(const char* name, const char* what)
        {
            logger::error("PanelFrameQueue: task '{}' threw: {}", name ? name : "?", what ? what : "unknown");
        }

        void EnqueueFallbackTask(const char* label, std::function<void()> fn)
        {
            struct InFlightGuard
            {
                std::atomic<bool> released{ false };
                void Release() noexcept
                {
                    if (!released.exchange(true, std::memory_order_acq_rel)) {
                        g_fallbackInFlight.fetch_sub(1, std::memory_order_acq_rel);
                    }
                }
                ~InFlightGuard() noexcept { Release(); }
            };
            g_fallbackInFlight.fetch_add(1, std::memory_order_acq_rel);
            auto sharedGuard = std::make_shared<InFlightGuard>();
            AddTaskToGameThread(label, [labelStr = std::string(label), fn = std::move(fn), sharedGuard = std::move(sharedGuard)]() mutable {
                // Decrement on task start (FIFO guarantees prior fallback tasks already completed)
                // so nested PostOrRun inside this task runs inline instead of deferring a frame.
                sharedGuard->Release();
                try {
                    if (fn) fn();
                } catch (const std::exception& e) {
                    LogTaskError(labelStr.c_str(), e.what());
                } catch (...) {
                    LogTaskError(labelStr.c_str(), "unknown exception");
                }
            });
        }

        // Runs on EVERY Main::Update frame (main menu, paused, and live gameplay) so the panel
        // opens, closes, and processes Magelight events in all game states.
        void FrameThunk()
        {
            g_originalFrame();
            if (g_mainThreadId.load(std::memory_order_relaxed) == 0) {
                g_mainThreadId.store(REX::W32::GetCurrentThreadId(), std::memory_order_relaxed);
            }
            if (!g_core.HasPending()) return;
            const GameThreadFlag::Scope onMainScope;
            g_core.Drain(&LogTaskError);
        }

        std::uintptr_t FindMainUpdateCallSite()
        {
            // VR has a different Main::Update layout; fall back cleanly to AddTaskToGameThread.
            if (REL::Module::IsVR()) {
                logger::info("PanelFrameQueue: Skyrim VR detected - using SKSE game task fallback");
                return 0;
            }

            const auto& version = REL::Module::get().version();
            std::vector<std::size_t> candidates;
            if (REL::Module::IsSE()) {
                candidates = { 0x748 };
            } else if (version >= REL::Version{ 1, 7, 0, 0 }) {
                // 1.7.x Main::Update call-site offsets are not yet verified; use the SKSE fallback
                // rather than risking a patch on a non-matching 0xE8 byte.
                logger::info("PanelFrameQueue: Skyrim {} detected (unverified Main::Update offset) - using SKSE game task fallback",
                    version.string("."));
                return 0;
            } else if (version >= REL::Version{ 1, 6, 1130, 0 }) {
                candidates = { 0xC26, 0xC2B };
            } else {
                candidates = { 0xC26 };
            }

            const std::uintptr_t base = REL::Relocation<std::uintptr_t>{ REL::RelocationID(35565, 36564) }.address();
            if (!base) {
                logger::warn("PanelFrameQueue: Main::Update address unavailable - using SKSE game task fallback");
                return 0;
            }

            for (const auto offset : candidates) {
                const std::uintptr_t site = base + offset;
                // Accept any 0xE8 near CALL at the known offset so other SKSE plugins chaining
                // the same Main::Update slot (e.g. SCSSoulCharge, SCS) stay intact.
                const auto opcode = *reinterpret_cast<const std::uint8_t*>(site);
                if (opcode == 0xE8) {
                    logger::info("PanelFrameQueue: Main::Update CALL verified at +0x{:X} (addr {:X})", offset, site);
                    return site;
                }
                logger::warn("PanelFrameQueue: Main::Update +0x{:X} opcode is 0x{:02X} (expected 0xE8)", offset, opcode);
            }

            logger::warn("PanelFrameQueue: no verified Main::Update CALL found for {} - using SKSE game task fallback",
                version.string("."));
            return 0;
        }
    }

    bool Install()
    {
        if (g_installed.load(std::memory_order_acquire)) return true;
        const std::uintptr_t site = FindMainUpdateCallSite();
        if (!site) return false;

        SKSE::AllocTrampoline(64);
        g_originalFrame = SKSE::GetTrampoline().write_call<5>(site, FrameThunk);
        g_installed.store(true, std::memory_order_release);
        logger::info("PanelFrameQueue: hooked Main::Update at {:X}", site);
        return true;
    }

    bool IsInstalled() noexcept
    {
        return g_installed.load(std::memory_order_acquire);
    }

    bool IsOnMainThread() noexcept
    {
        const std::uint32_t current = REX::W32::GetCurrentThreadId();
        if (const auto* main = RE::Main::GetSingleton(); main && main->threadID != 0) {
            return main->threadID == current;
        }
        const std::uint32_t seen = g_mainThreadId.load(std::memory_order_relaxed);
        return seen != 0 && seen == current;
    }

    void PostDeferred(const char* name, std::function<void()> fn, bool critical)
    {
        const char* label = name ? name : "panel";
        if (!IsInstalled()) {
            EnqueueFallbackTask(label, std::move(fn));
            return;
        }
        if (!g_core.PostDeferred(label, std::move(fn), critical)) {
            logger::warn("PanelFrameQueue: dropped deferred task '{}' (queue full or shutting down)", label);
        }
    }

    void PostOrRun(const char* name, std::function<void()> fn, bool critical)
    {
        const char* label = name ? name : "panel";
        if (!IsInstalled()) {
            if (IsOnGameThread() && g_fallbackInFlight.load(std::memory_order_acquire) == 0) {
                try {
                    if (fn) fn();
                } catch (const std::exception& e) {
                    LogTaskError(label, e.what());
                } catch (...) {
                    LogTaskError(label, "unknown exception");
                }
            } else {
                EnqueueFallbackTask(label, std::move(fn));
            }
            return;
        }
        if (!g_core.PostOrRunImmediate(label, std::move(fn), IsOnMainThread(), &LogTaskError, critical)) {
            logger::warn("PanelFrameQueue: dropped task '{}' (queue full or shutting down)", label);
        }
    }
}
