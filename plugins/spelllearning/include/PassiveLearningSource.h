#pragma once

#include "XPSource.h"
#include <atomic>
#include <condition_variable>
#include <memory>
#include <thread>
#include <mutex>

namespace SpellLearning {

/**
 * PassiveLearningSource - XP from game time passing
 *
 * Grants XP to active learning targets as in-game time passes.
 * Uses RE::Calendar to track game hours and a background polling thread.
 * All XP grants are dispatched to the game thread via SKSE::GetTaskInterface().
 *
 * Settings (from unified config "passiveLearning"):
 *  - enabled: master toggle
 *  - scope: which spells gain passive XP ("all", "root", "novice")
 *  - xpPerGameDay: XP per in-game day per spell, given out as the hours pass
 *  - maxByTier: cap % per tier (novice/apprentice/adept/expert/master)
 */
class PassiveLearningSource : public BaseXPSource {
public:
    struct Settings {
        bool enabled = false;
        std::string scope = "novice";   // "all", "root", "novice"
        float xpPerGameDay = 5.0f;
        // Max % of required XP grantable from passive source per tier
        float maxNovice = 100.0f;
        float maxApprentice = 75.0f;
        float maxAdept = 50.0f;
        float maxExpert = 25.0f;
        float maxMaster = 5.0f;
    };

    PassiveLearningSource()
        : BaseXPSource(
            "passive",
            "Passive Learning",
            "Gain XP over time while spells are set as learning targets."
          )
    {}

    ~PassiveLearningSource() override;

    void Initialize() override;
    void Shutdown() override;

    int GetPriority() const override { return 50; }

    void SetSettings(const Settings& settings);
    Settings GetSettings() const {
        std::lock_guard<std::mutex> lock(m_settingsMutex);
        return m_settings;
    }

    // Called when game loads (reset time tracking)
    void OnGameLoad();

    static PassiveLearningSource* GetSingleton();

private:
    void StartPolling();
    void StopPolling(bool allowLog);
    void PollLoop();
    void GrantPassiveXP(float gameHoursElapsed);
    static float TierCapFor(const Settings& settings, const std::string& tier);
    static bool IsSpellEligibleFor(const Settings& settings, RE::FormID spellId, const std::string& tier);

    Settings m_settings;
    mutable std::mutex m_settingsMutex;

    // Polling thread (lazy-started only while enabled, woken immediately by m_cv on stop)
    std::atomic<bool> m_running{false};
    std::mutex m_threadMutex;
    std::mutex m_cvMutex;
    std::condition_variable m_cv;
    std::thread m_pollThread;
    std::shared_ptr<std::atomic<bool>> m_alive = std::make_shared<std::atomic<bool>>(true);

    // Game time tracking
    float m_lastGameTime = 0.0f;   // game hours (Calendar::GetHoursPassed)

    static PassiveLearningSource* s_singleton;
};

} // namespace SpellLearning
