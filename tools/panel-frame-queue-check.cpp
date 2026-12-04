// Offline check for PanelFrameQueueCore.h (no SKSE / game runtime).
// Compile: cl /std:c++20 /EHsc /I plugins/spelllearning/include tools/panel-frame-queue-check.cpp
#include "uimanager/PanelFrameQueueCore.h"

#include <atomic>
#include <iostream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace
{
    int g_pass = 0;
    int g_fail = 0;

    void Check(bool ok, const char* label)
    {
        if (ok) {
            ++g_pass;
            std::cout << "  [PASS] " << label << "\n";
        } else {
            ++g_fail;
            std::cout << "  [FAIL] " << label << "\n";
        }
    }

    int g_errors = 0;
    void CountError(const char*, const char*) { ++g_errors; }
}

int main()
{
    // 1. Normal: off-main posts drain in strict FIFO order on next frame
    {
        PanelFrame::QueueCore q;
        std::vector<int> order;
        Check(q.PostOrRunImmediate("a", [&] { order.push_back(1); }, false), "off-main PostOrRun queues 1");
        Check(q.PostOrRunImmediate("b", [&] { order.push_back(2); }, false), "off-main PostOrRun queues 2");
        Check(order.empty(), "off-main items do not run before Drain");
        Check(q.Drain(&CountError) == 2, "Drain executes both off-main items");
        Check(order == std::vector<int>({ 1, 2 }), "FIFO order preserved");
    }

    // 2. Contract: PostDeferred waits for next frame, and same-frame main PostOrRun MUST NOT overtake it
    {
        PanelFrame::QueueCore q;
        std::vector<std::string> order;
        Check(q.PostDeferred("hide", [&] { order.push_back("hide"); }), "PostDeferred enqueues for epoch+1");
        Check(q.PostOrRunImmediate("toggle", [&] { order.push_back("toggle"); }, true), "main PostOrRun after PostDeferred");
        Check(order.empty(), "PostOrRun did NOT overtake future-epoch PostDeferred");
        Check(q.Pending() == 2, "both wait for next frame");
        Check(q.Drain(&CountError) == 2, "next frame drains hide then toggle");
        Check(order == std::vector<std::string>({ "hide", "toggle" }), "hide ran strictly before toggle");
    }

    // 3. Normal: ready off-main item followed by main PostOrRun drains off-main first then runs inline
    {
        PanelFrame::QueueCore q;
        std::vector<std::string> order;
        q.PostOrRunImmediate("entered", [&] { order.push_back("entered"); }, false);
        q.PostOrRunImmediate("close", [&] { order.push_back("close"); }, true);
        Check(order == std::vector<std::string>({ "entered", "close" }),
              "main PostOrRun drains ready off-main item first, then runs inline");
        Check(q.Pending() == 0, "queue empty after inline flush");
    }

    // 4. Edge: PostDeferred inside a running task waits for the NEXT frame, not current Drain
    {
        PanelFrame::QueueCore q;
        std::vector<int> order;
        q.PostDeferred("first", [&] {
            order.push_back(1);
            q.PostDeferred("second", [&] { order.push_back(2); });
        });
        Check(q.Drain(&CountError) == 1, "first Drain runs only first task");
        Check(order == std::vector<int>({ 1 }), "re-queued deferred task waits for next frame");
        Check(q.Drain(&CountError) == 1, "second Drain runs deferred follow-up");
        Check(order == std::vector<int>({ 1, 2 }), "deferred follow-up ran on frame 2");
    }

    // 5. Edge: re-entrant PostOrRunImmediate inside an active task queues rather than nesting
    {
        PanelFrame::QueueCore q;
        std::vector<int> order;
        q.PostOrRunImmediate("outer", [&] {
            order.push_back(1);
            q.PostOrRunImmediate("nested", [&] { order.push_back(3); }, true);
            order.push_back(2);
        }, true);
        Check(order == std::vector<int>({ 1, 2 }), "nested PostOrRun did not re-enter outer task");
        Check(q.Drain(&CountError) == 1, "nested task runs on next Drain");
        Check(order == std::vector<int>({ 1, 2, 3 }), "nested task completed after outer");
    }

    // 6. Failure: exception in task 1 does NOT lose task 2 or wedge dispatchDepth
    {
        PanelFrame::QueueCore q;
        g_errors = 0;
        bool secondRan = false;
        q.PostDeferred("boom", [] { throw std::runtime_error("boom"); });
        q.PostDeferred("survivor", [&] { secondRan = true; });
        Check(q.Drain(&CountError) == 2, "Drain processes all tasks despite exception");
        Check(g_errors == 1 && secondRan, "exception logged and subsequent task still ran");
        bool afterRan = false;
        q.PostOrRunImmediate("after", [&] { afterRan = true; }, true);
        Check(afterRan, "dispatchDepth restored after exception");
    }

    // 7. Boundary: queue cap drops excess non-critical tasks safely, while critical tasks use reserve
    {
        PanelFrame::QueueCore q(3);
        Check(q.PostDeferred("1", [] {}), "cap 1/3 ok");
        Check(q.PostDeferred("2", [] {}), "cap 2/3 ok");
        Check(q.PostDeferred("3", [] {}), "cap 3/3 ok");
        Check(!q.PostDeferred("4", [] {}), "cap 4/3 non-critical rejected");
        bool critRan = false;
        Check(q.PostDeferred("crit", [&] { critRan = true; }, true), "critical close/exit accepted past soft cap");
        Check(q.Drain(&CountError) == 4 && critRan, "capped + critical items all drain cleanly");
    }

    // 7b. Regression: saturated queue in PostOrRunImmediate still executes popped ready items
    {
        PanelFrame::QueueCore q(2);
        bool readyRan = false;
        Check(q.PostOrRunImmediate("ready", [&] { readyRan = true; }, false), "queue ready off-main item");
        Check(q.PostDeferred("future1", [] {}), "queue future item 1");
        // Queue size is now 2 (max). Pop ready -> 1 remaining (future1), add future2 via critical -> 2 remaining
        Check(q.PostDeferred("future2", [] {}, true), "queue future item 2 (critical reserve)");
        // Now queue has [ready(e=0), future1(e=1), future2(e=1)] -> after popping ready, 2 >= maxQueue(2) remain
        const bool ok = q.PostOrRunImmediate("extra", [] {}, true);
        Check(!ok && readyRan, "PostOrRunImmediate rejected excess non-critical fn without dropping ready item");
        Check(q.Drain(&CountError) == 2, "remaining future items still drain");
    }

    // 8. Failure/Lifecycle: Shutdown drops pending and rejects future posts
    {
        PanelFrame::QueueCore q;
        bool ran = false;
        q.PostDeferred("stale", [&] { ran = true; });
        q.Shutdown();
        Check(q.IsShuttingDown() && q.Pending() == 0, "Shutdown clears pending tasks");
        Check(!q.PostDeferred("after", [&] { ran = true; }), "PostDeferred rejected after Shutdown");
        Check(!q.PostOrRunImmediate("after2", [&] { ran = true; }, true), "PostOrRun rejected after Shutdown");
        Check(q.Drain(&CountError) == 0 && !ran, "Drain is no-op after Shutdown");
    }

    // 9. Concurrency: cross-thread producer + main-thread Drain
    {
        PanelFrame::QueueCore q(4096);
        std::atomic<int> count{ 0 };
        constexpr int kThreads = 4;
        constexpr int kPerThread = 200;
        std::vector<std::thread> workers;
        for (int t = 0; t < kThreads; ++t) {
            workers.emplace_back([&] {
                for (int i = 0; i < kPerThread; ++i) {
                    q.PostDeferred("mt", [&] { count.fetch_add(1, std::memory_order_relaxed); });
                }
            });
        }
        for (auto& w : workers) w.join();
        q.Drain(&CountError);
        Check(count.load() == kThreads * kPerThread, "cross-thread posts all drained intact");
        Check(!q.HasPending(), "HasPending is false after draining all worker tasks");
    }

    // 10. Lock-free HasPending fast-path stays synchronized across idle Drain, PostDeferred, and Shutdown
    {
        PanelFrame::QueueCore q(2);
        Check(!q.HasPending(), "fresh queue HasPending is false");
        Check(q.Drain(&CountError) == 0, "idle Drain returns 0 without mutating pending");
        int ran = 0;
        std::thread producer([&]() {
            (void)q.PostDeferred("bg", [&]() { ++ran; });
        });
        producer.join();
        Check(q.HasPending() && q.Pending() == 1, "HasPending sees cross-thread PostDeferred");
        Check(q.Drain(&CountError) == 1 && ran == 1, "next Drain executes deferred task after idle skip");
        Check(!q.HasPending(), "HasPending clears to false after Drain");
        (void)q.PostDeferred("a", [&]() {});
        (void)q.PostDeferred("b", [&]() {});
        Check(q.HasPending() && q.Pending() == 2, "queue at cap reports HasPending true");
        q.Shutdown();
        Check(!q.HasPending() && q.Pending() == 0, "Shutdown clears HasPending to false");
    }

    std::cout << "PanelFrameQueueCheck: " << g_pass << " passed, " << g_fail << " failed\n";
    return g_fail == 0 ? 0 : 1;
}
