#include "PassiveLearningSource.h"
#include "ThreadUtils.h"

#include <chrono>

#include "ProgressionManager.h"
#include "ProgressionMath.h"
#include "SpellScanner.h"

namespace SpellLearning {

PassiveLearningSource* PassiveLearningSource::s_singleton = nullptr;

PassiveLearningSource* PassiveLearningSource::GetSingleton() {
    return s_singleton;
}

PassiveLearningSource::~PassiveLearningSource() {
    // Static singleton destructor runs during DLL_PROCESS_DETACH: do not call logger::info
    // (another thread terminated by ExitProcess could hold spdlog's mutex).
    if (m_alive) m_alive->store(false, std::memory_order_release);
    StopPolling(false);
}

void PassiveLearningSource::Initialize() {
    s_singleton = this;
    if (m_alive) m_alive->store(true, std::memory_order_release);

    // Register as an internal XP source for per-spell cap tracking (not shown in modded UI)
    ProgressionManager::GetSingleton()->RegisterModdedXPSource(ProgressionManager::kPassiveSource, "Passive Learning", true);

    auto* calendar = RE::Calendar::GetSingleton();
    if (calendar) {
        m_lastGameTime = calendar->GetHoursPassed();  // hours: GetCurrentGameTime is days
    }
    m_initialized.store(true, std::memory_order_release);

    bool shouldStart = false;
    {
        std::lock_guard<std::mutex> lock(m_settingsMutex);
        shouldStart = m_settings.enabled;
        logger::info("PassiveLearningSource: Initialized (enabled: {}, scope: {}, xp/day: {})",
            m_settings.enabled, m_settings.scope, m_settings.xpPerGameDay);
    }
    if (shouldStart) {
        StartPolling();
    }
}

void PassiveLearningSource::StartPolling() {
    std::lock_guard<std::mutex> lock(m_threadMutex);
    if (m_pollThread.joinable()) return;
    m_running.store(true, std::memory_order_release);
    m_pollThread = std::thread(&PassiveLearningSource::PollLoop, this);
}

void PassiveLearningSource::StopPolling(bool allowLog) {
    {
        std::lock_guard<std::mutex> cvLock(m_cvMutex);
        m_running.store(false, std::memory_order_release);
    }
    m_cv.notify_all();
    std::lock_guard<std::mutex> lock(m_threadMutex);
    if (m_pollThread.joinable()) {
        m_pollThread.join();
    }
    if (allowLog) {
        logger::info("PassiveLearningSource: Polling stopped");
    }
}

void PassiveLearningSource::Shutdown() {
    BaseXPSource::Shutdown();
    if (m_alive) m_alive->store(false, std::memory_order_release);
    StopPolling(true);
    logger::info("PassiveLearningSource: Shutdown");
}

// Game thread: ApplySettingsFromConfig (the startup config at kDataLoaded, the panel's load
// and saves through game thread tasks), so the Calendar and m_lastGameTime are ours here
void PassiveLearningSource::SetSettings(const Settings& settings) {
    bool wasEnabled = false;
    {
        std::lock_guard<std::mutex> lock(m_settingsMutex);
        wasEnabled = m_settings.enabled;
        if (settings.enabled && !wasEnabled) {
            // Switched on: align clock to now so time passed while disabled is never paid
            if (auto* calendar = RE::Calendar::GetSingleton()) {
                m_lastGameTime = ProgressionMath::PassiveTickFor(m_lastGameTime, calendar->GetHoursPassed(), false).lastHours;
            }
        }
        m_settings = settings;
        m_enabled = settings.enabled;
    }
    logger::info("PassiveLearningSource: Settings updated - enabled: {}, scope: {}, xp/day: {}",
        settings.enabled, settings.scope, settings.xpPerGameDay);

    if (m_initialized.load(std::memory_order_acquire)) {
        if (settings.enabled) {
            StartPolling();
        } else if (wasEnabled) {
            StopPolling(false);
        }
    }
}

void PassiveLearningSource::OnGameLoad() {
    auto* calendar = RE::Calendar::GetSingleton();
    if (calendar) {
        m_lastGameTime = calendar->GetHoursPassed();
        m_initialized.store(true, std::memory_order_release);
        logger::info("PassiveLearningSource: Game loaded, game time: {:.2f} hours", m_lastGameTime);
    }
}

void PassiveLearningSource::PollLoop() {
    auto alive = m_alive;
    while (m_running.load(std::memory_order_acquire)) {
        // Wait up to 3 real-time seconds, waking immediately when disabled or shutting down
        {
            std::unique_lock<std::mutex> cvLock(m_cvMutex);
            m_cv.wait_for(cvLock, std::chrono::seconds(3), [this]() {
                return !m_running.load(std::memory_order_acquire);
            });
        }

        if (!m_running.load(std::memory_order_acquire)) break;
        if (!m_initialized.load(std::memory_order_acquire)) continue;

        // Must read Calendar on the game thread; guarded by `alive` so shutdown never touches a dead `this`
        AddTaskToGameThread("PassiveLearningTick", [this, alive]() {
            if (!alive || !alive->load(std::memory_order_acquire)) return;
            if (auto* ui = RE::UI::GetSingleton()) {
                if (ui->GameIsPaused() || ui->IsMenuOpen(RE::MainMenu::MENU_NAME)) return;
            }
            auto* calendar = RE::Calendar::GetSingleton();
            if (!calendar) return;
            bool enabled = false;
            {
                std::lock_guard<std::mutex> lock(m_settingsMutex);
                enabled = m_settings.enabled;
            }
            if (!enabled) return;

            // Game hours (the 0.1 h floor): GetCurrentGameTime is in days
            const auto tick = ProgressionMath::PassiveTickFor(m_lastGameTime, calendar->GetHoursPassed(), enabled);
            m_lastGameTime = tick.lastHours;
            if (tick.grantHours > 0.0f) {
                GrantPassiveXP(tick.grantHours);
            }
        });
    }
}

void PassiveLearningSource::GrantPassiveXP(float gameHoursElapsed) {
    Settings currentSettings;
    {
        std::lock_guard<std::mutex> lock(m_settingsMutex);
        currentSettings = m_settings;
    }

    if (!currentSettings.enabled || currentSettings.xpPerGameDay <= 0.0f) return;

    auto* pm = ProgressionManager::GetSingleton();
    if (!pm) return;

    float baseXP = ProgressionMath::PassiveXPFor(currentSettings.xpPerGameDay, gameHoursElapsed);

    // Iterate all learning targets and grant passive XP
    // m_learningTargets is school -> formId, access via public API
    static constexpr const char* kSchools[] = {"Alteration", "Conjuration", "Destruction", "Illusion", "Restoration"};

    int granted = 0;
    for (const char* school : kSchools) {
        RE::FormID targetId = pm->GetLearningTarget(school);
        if (targetId == 0) continue;

        // Single LookupByID + tier determination per active target
        const std::string tier = SpellScanner::DetermineSpellTier(RE::TESForm::LookupByID<RE::SpellItem>(targetId));

        // Check if spell is eligible for passive learning based on scope
        if (!IsSpellEligibleFor(currentSettings, targetId, tier)) continue;

        auto progress = pm->GetProgress(targetId);

        // Skip if already mastered
        if (progress.unlocked && progress.progressPercent >= 1.0f) continue;

        // Check tier cap for passive source
        float tierCap = TierCapFor(currentSettings, tier);
        if (tierCap <= 0.0f) continue;

        // Calculate max XP allowed from passive for this spell
        float maxPassiveXP = (tierCap / 100.0f) * progress.requiredXP;

        // Check how much passive XP has already been granted
        float alreadyGranted = 0.0f;
        auto it = progress.shareModded.find(ProgressionManager::kPassiveSource);
        if (it != progress.shareModded.end()) {
            alreadyGranted = progress.XPOfShare(it->second);   // kept as a share of the required XP
        }

        float remaining = ProgressionMath::CapRemaining(maxPassiveXP, alreadyGranted);
        if (remaining <= 0.0f) continue;

        // The tier cap is this source's only cap: AddInternalSourcedXP tracks "passive" (an
        // internal source) but neither caps it nor scales it beyond the overall
        // multiplier, which it applies after this - so ask for the amount that
        // lands inside the cap once multiplied
        const float xpToGrant =
            ProgressionMath::PreMultiplierGrant(baseXP, remaining, pm->GetGainRates(targetId).globalMultiplier);
        if (xpToGrant <= 0.0f) continue;

        float actual = pm->AddInternalSourcedXP(targetId, xpToGrant, ProgressionManager::kPassiveSource);
        if (actual > 0.0f) {
            granted++;
            logger::trace("PassiveLearningSource: Granted {:.1f} XP to {:08X} ({:.1f} hrs elapsed)",
                actual, targetId, gameHoursElapsed);
        }
    }

    if (granted > 0) {
        logger::info("PassiveLearningSource: Granted passive XP to {} spell(s) ({:.1f} game hours, {:.1f} base XP)",
            granted, gameHoursElapsed, baseXP);
    }
}

float PassiveLearningSource::TierCapFor(const Settings& currentSettings, const std::string& tier) {
    if (tier == "Apprentice") return currentSettings.maxApprentice;
    if (tier == "Adept") return currentSettings.maxAdept;
    if (tier == "Expert") return currentSettings.maxExpert;
    if (tier == "Master") return currentSettings.maxMaster;
    return currentSettings.maxNovice;
}

bool PassiveLearningSource::IsSpellEligibleFor(const Settings& currentSettings, RE::FormID spellId, const std::string& tier) {
    // "all" - every learning target gets passive XP
    if (currentSettings.scope == "all") return true;

    auto* pm = ProgressionManager::GetSingleton();

    // "root" - only spells with no prerequisites (root/starting spells)
    if (currentSettings.scope == "root") {
        if (!pm) return false;
        auto reqs = pm->GetPrereqRequirements(spellId);
        return reqs.hardPrereqs.empty() && reqs.softPrereqs.empty();
    }

    // "novice" - only novice-tier spells (by the spell's tier, see TierCapFor)
    if (currentSettings.scope == "novice") {
        return tier == "Novice";
    }

    return false;
}

} // namespace SpellLearning
