#pragma once

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <deque>
#include <exception>
#include <functional>
#include <mutex>
#include <string>
#include <utility>
#include <vector>

// Pure main-thread frame queue core for panel visibility and UI host events.
// No SKSE or CommonLib dependencies so tools/panel-frame-queue-check.cpp tests every
// ordering, epoch, re-entrancy, exception, queue-cap, and shutdown edge case offline.
//
// Contract:
// - PostDeferred(fn): runs at the NEXT frame (minEpoch = m_epoch + 1). Never runs inline,
//   so JS listeners never re-enter Ultralight/Magelight inside a callback.
// - PostOrRunImmediate(fn, onMainThread): if on the real main thread, outside any active
//   dispatch, and no future-epoch deferred item sits at the front of the FIFO queue, drains
//   all ready (minEpoch <= m_epoch) items first and runs fn inline (0-frame latency, strict
//   FIFO). Otherwise enqueues fn at the back (minEpoch = m_epoch) so it NEVER overtakes an
//   earlier deferred item or nests inside an active dispatch.
// - Drain(): advances m_epoch by 1, pops contiguous front items whose minEpoch <= m_epoch
//   (stopping before any item posted for a future epoch), and runs each under an RAII
//   dispatch-depth guard with per-task try/catch.
namespace PanelFrame
{
    class QueueCore
    {
    public:
        static constexpr std::size_t kDefaultMaxQueue = 256;
        static constexpr std::size_t kCriticalReserve = 64;
        using ErrorFn = void (*)(const char* name, const char* what);

        explicit QueueCore(std::size_t maxQueue = kDefaultMaxQueue) noexcept : m_maxQueue(maxQueue) {}

        [[nodiscard]] bool PostDeferred(std::string name, std::function<void()> fn, bool critical = false)
        {
            if (!fn) return false;
            std::scoped_lock lock(m_mutex);
            const std::size_t limit = critical ? (m_maxQueue + kCriticalReserve) : m_maxQueue;
            if (m_shuttingDown || m_queue.size() >= limit) return false;
            m_queue.push_back(Entry{ m_epoch + 1, std::move(name), std::move(fn) });
            m_pending.store(m_queue.size(), std::memory_order_release);
            return true;
        }

        [[nodiscard]] bool PostOrRunImmediate(std::string name, std::function<void()> fn, bool onMainThread,
                                              ErrorFn onError = nullptr, bool critical = false)
        {
            if (!fn) return false;
            const std::size_t limit = critical ? (m_maxQueue + kCriticalReserve) : m_maxQueue;
            if (!onMainThread) {
                std::scoped_lock lock(m_mutex);
                if (m_shuttingDown || m_queue.size() >= limit) return false;
                m_queue.push_back(Entry{ m_epoch, std::move(name), std::move(fn) });
                m_pending.store(m_queue.size(), std::memory_order_release);
                return true;
            }

            std::vector<Entry> ready;
            bool runInline = false;
            bool accepted = true;
            {
                std::scoped_lock lock(m_mutex);
                if (m_shuttingDown) return false;
                const bool blockedByFuture = !m_queue.empty() && m_queue.front().minEpoch > m_epoch;
                if (m_dispatchDepth == 0 && !blockedByFuture) {
                    while (!m_queue.empty() && m_queue.front().minEpoch <= m_epoch) {
                        ready.push_back(std::move(m_queue.front()));
                        m_queue.pop_front();
                    }
                    // Only run inline if nothing with a future epoch remains ahead of fn.
                    // Even if fn cannot be enqueued because the queue is saturated, we STILL
                    // execute all popped `ready` tasks so already-queued state transitions are never lost.
                    if (m_queue.empty()) {
                        runInline = true;
                        ++m_dispatchDepth;
                    } else if (m_queue.size() < limit) {
                        m_queue.push_back(Entry{ m_epoch, std::move(name), std::move(fn) });
                        ++m_dispatchDepth;
                    } else {
                        accepted = false;
                        if (!ready.empty()) ++m_dispatchDepth;
                    }
                    m_pending.store(m_queue.size(), std::memory_order_release);
                } else {
                    if (m_queue.size() >= limit) return false;
                    m_queue.push_back(Entry{ m_epoch, std::move(name), std::move(fn) });
                    m_pending.store(m_queue.size(), std::memory_order_release);
                    return true;
                }
            }

            if (!ready.empty() || runInline) {
                const DepthGuard guard(*this);
                for (auto& entry : ready) {
                    RunOne(entry.name.c_str(), entry.fn, onError);
                }
                if (runInline) {
                    RunOne(name.c_str(), fn, onError);
                }
            }
            return accepted;
        }

        // Lock-free idle check for per-frame Main::Update hook (60-240Hz).
        // Always synchronized under m_mutex on every queue mutation.
        [[nodiscard]] bool HasPending() const noexcept
        {
            return m_pending.load(std::memory_order_acquire) != 0;
        }

        // Advance one frame and execute all ready tasks in strict FIFO order.
        // Returns number of tasks executed.
        std::size_t Drain(ErrorFn onError = nullptr)
        {
            if (m_pending.load(std::memory_order_acquire) == 0) {
                return 0;
            }
            std::vector<Entry> batch;
            {
                std::scoped_lock lock(m_mutex);
                if (m_shuttingDown) {
                    m_queue.clear();
                    m_pending.store(0, std::memory_order_release);
                    return 0;
                }
                ++m_epoch;
                if (m_dispatchDepth > 0) return 0;
                while (!m_queue.empty() && m_queue.front().minEpoch <= m_epoch) {
                    batch.push_back(std::move(m_queue.front()));
                    m_queue.pop_front();
                }
                m_pending.store(m_queue.size(), std::memory_order_release);
                if (batch.empty()) return 0;
                ++m_dispatchDepth;
            }

            const DepthGuard guard(*this);
            for (auto& entry : batch) {
                RunOne(entry.name.c_str(), entry.fn, onError);
            }
            return batch.size();
        }

        void Shutdown()
        {
            std::scoped_lock lock(m_mutex);
            m_shuttingDown = true;
            m_queue.clear();
            m_pending.store(0, std::memory_order_release);
        }

        [[nodiscard]] std::size_t Pending() const
        {
            std::scoped_lock lock(m_mutex);
            return m_queue.size();
        }

        [[nodiscard]] std::uint64_t Epoch() const
        {
            std::scoped_lock lock(m_mutex);
            return m_epoch;
        }

        [[nodiscard]] bool IsShuttingDown() const
        {
            std::scoped_lock lock(m_mutex);
            return m_shuttingDown;
        }

    private:
        struct Entry
        {
            std::uint64_t minEpoch = 0;
            std::string name;
            std::function<void()> fn;
        };

        struct DepthGuard
        {
            QueueCore& owner;
            explicit DepthGuard(QueueCore& o) noexcept : owner(o) {}
            ~DepthGuard() noexcept
            {
                std::scoped_lock lock(owner.m_mutex);
                if (owner.m_dispatchDepth > 0) --owner.m_dispatchDepth;
            }
            DepthGuard(const DepthGuard&) = delete;
            DepthGuard& operator=(const DepthGuard&) = delete;
        };

        static void RunOne(const char* name, const std::function<void()>& fn, ErrorFn onError) noexcept
        {
            try {
                fn();
            } catch (const std::exception& e) {
                if (onError) onError(name, e.what());
            } catch (...) {
                if (onError) onError(name, "unknown exception");
            }
        }

        mutable std::mutex m_mutex;
        std::deque<Entry> m_queue;
        std::atomic<std::size_t> m_pending{ 0 };
        std::uint64_t m_epoch = 0;
        std::uint32_t m_dispatchDepth = 0;
        std::size_t m_maxQueue = kDefaultMaxQueue;
        bool m_shuttingDown = false;
    };
}
