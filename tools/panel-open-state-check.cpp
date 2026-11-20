// panel-open-state-check - offline check of the panel's open state
// (plugins/spelllearning/include/uimanager/PanelOpenState.h).
//
//   panel-open-state-check --self-test
//
// PrismaUI: open and close at once. Magelight: an open waits for the host; a close
// before that withdraws it and tells the page nothing; a refusal closes it and says
// so; the host may open (its hotkey) or close (Escape, a load) on its own; duplicate
// events change nothing. Last, four threads drive one state under a mutex and every
// announce must be matched by a clean-up (or the panel ends open).
//
// Exit 0 when every case passes, 1 on a failure, 2 on a bad argument.

#include "uimanager/PanelOpenState.h"

#include <atomic>
#include <cstdio>
#include <mutex>
#include <random>
#include <string_view>
#include <thread>
#include <vector>

namespace
{
    using namespace PanelOpen;

    constexpr int kExitOk = 0;
    constexpr int kExitFailed = 1;
    constexpr int kExitUsage = 2;
    constexpr int kThreads = 4;
    constexpr int kStepsPerThread = 20000;
    constexpr unsigned kSeed = 20261121;  // fixed: the run is the same every time

    int g_failures = 0;
    int g_checks = 0;

    void Check(bool ok, const char* what)
    {
        ++g_checks;
        if (!ok) {
            ++g_failures;
            std::printf("FAIL %s\n", what);
        }
    }

    void CheckStep(Step got, State next, std::uint32_t actions, const char* what)
    {
        Check(got.next == next && got.actions == actions, what);
    }

    void Prisma()
    {
        CheckStep(RequestOpen(State::kClosed, false), State::kOpen, kHostOpen | kAnnounce, "prisma: open at once");
        CheckStep(RequestClose(State::kOpen), State::kClosed, kHostClose | kCleanUp, "prisma: close at once");
        CheckStep(RequestOpen(State::kOpen, false), State::kOpen, kNone, "prisma: second open does nothing");
        CheckStep(Toggle(State::kClosed, false), State::kOpen, kHostOpen | kAnnounce, "prisma: toggle opens");
        CheckStep(Toggle(State::kOpen, false), State::kClosed, kHostClose | kCleanUp, "prisma: toggle closes");
    }

    void MagelightNormal()
    {
        CheckStep(RequestOpen(State::kClosed, true), State::kOpening, kHostOpen, "magelight: open waits for the host");
        CheckStep(HostEntered(State::kOpening), State::kOpen, kAnnounce, "magelight: entered announces");
        CheckStep(HostExited(State::kOpen), State::kClosed, kCleanUp, "magelight: host exit cleans up");
        CheckStep(RequestClose(State::kOpen), State::kClosed, kHostClose | kCleanUp, "magelight: own close");
        CheckStep(HostExited(State::kClosed), State::kClosed, kNone, "magelight: exit after own close does nothing");
    }

    void MagelightEdges()
    {
        CheckStep(RequestClose(State::kOpening), State::kClosed, kHostCancel, "close while opening withdraws, no clean-up");
        CheckStep(Toggle(State::kOpening, true), State::kClosed, kHostCancel, "toggle while opening withdraws");
        CheckStep(HostEntered(State::kClosed), State::kOpen, kAnnounce, "host hotkey opens from closed");
        CheckStep(HostEntered(State::kOpen), State::kOpen, kNone, "duplicate entered does nothing");
        CheckStep(HostExited(State::kOpening), State::kClosed, kNone, "exit while opening: nothing was announced");
        CheckStep(RequestOpen(State::kOpening, true), State::kOpening, kNone, "second open while opening does nothing");
    }

    void MagelightFailures()
    {
        CheckStep(HostRefused(State::kOpening), State::kClosed, kSayRefused, "refused says so and closes");
        CheckStep(HostRefused(State::kClosed), State::kClosed, kNone, "late refusal after a withdraw does nothing");
        CheckStep(HostRefused(State::kOpen), State::kOpen, kNone, "refusal of an older request keeps the open panel");
    }

    // Four threads (input, game, page, a mod) drive one state under a mutex, as UIManager does
    void CrossThread()
    {
        std::mutex lock;
        State state = State::kClosed;
        long long announces = 0;
        long long cleanUps = 0;
        std::atomic<int> bad{ 0 };

        auto worker = [&](unsigned seed) {
            std::mt19937 rng(seed);
            std::uniform_int_distribution<int> pick(0, 5);
            for (int i = 0; i < kStepsPerThread; ++i) {
                const std::scoped_lock guard(lock);
                Step step{};
                switch (pick(rng)) {
                    case 0: step = RequestOpen(state, true); break;
                    case 1: step = RequestClose(state); break;
                    case 2: step = Toggle(state, true); break;
                    case 3: step = HostEntered(state); break;
                    case 4: step = HostRefused(state); break;
                    default: step = HostExited(state); break;
                }
                if ((step.actions & kAnnounce) && step.next != State::kOpen) ++bad;
                if ((step.actions & kCleanUp) && step.next != State::kClosed) ++bad;
                if (step.actions & kAnnounce) ++announces;
                if (step.actions & kCleanUp) ++cleanUps;
                state = step.next;
            }
        };

        std::vector<std::thread> threads;
        for (int t = 0; t < kThreads; ++t) threads.emplace_back(worker, kSeed + static_cast<unsigned>(t));
        for (auto& th : threads) th.join();

        Check(bad.load() == 0, "cross-thread: announce only into open, clean-up only into closed");
        const long long open = state == State::kOpen ? 1 : 0;
        Check(announces - cleanUps == open, "cross-thread: every announce has its clean-up (or the panel is open)");
        std::printf("cross-thread: %lld announces, %lld clean-ups, ends %s\n", announces, cleanUps, Name(state));
    }
}

int main(int argc, char** argv)
{
    if (argc != 2 || std::string_view(argv[1]) != "--self-test") {
        std::printf("usage: panel-open-state-check --self-test\n");
        return kExitUsage;
    }
    Prisma();
    MagelightNormal();
    MagelightEdges();
    MagelightFailures();
    CrossThread();
    std::printf("panel-open-state-check: %d checks, %d failed\n", g_checks, g_failures);
    return g_failures == 0 ? kExitOk : kExitFailed;
}
