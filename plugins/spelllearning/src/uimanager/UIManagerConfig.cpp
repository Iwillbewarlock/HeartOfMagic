#include "Common.h"
#include "DataPaths.h"
#include "JsonText.h"
#include "PathText.h"
#include "FileUtils.h"
#include "uimanager/ConfigFile.h"
#include "uimanager/ConfigRenames.h"
#include "uimanager/UIManager.h"
#include "uimanager/UIManagerInternal.h"
#include "FormIdText.h"
#include "ProgressionManager.h"
#include "ProgressionMath.h"
#include "SpellScanner.h"
#include "SpellEffectivenessHook.h"
#include "SpellTomeHook.h"
#include "SpellCastHandler.h"
#include "HudNotify.h"
#include "PassiveLearningSource.h"
#include "ThreadUtils.h"
#include "librarian/SpellResearchMemory.h"
#include "MasteryConfig.h"

// =============================================================================
// SETTINGS (Legacy - now uses Unified Config)
// =============================================================================

// Known higher spells (XPSettings::reverseUnlock): what they open, the XP share of
// the opened spells and their own XP gain rates.
static void ReadReverseUnlockSettings(const nlohmann::json& config, ProgressionManager::XPSettings& xpSettings)
{
    // A share of 0 would make a fresh target need 0 XP, which AddXP ignores for
    // good; the panel's sliders stay within 10 - 100%
    constexpr float kMinShare = 0.01f;
    constexpr float kMaxShare = 1.0f;
    auto share = [&](const char* key, float fallback) {
        return std::clamp(SafeJsonValue<float>(config, key, fallback), kMinShare, kMaxShare);
    };
    auto percent = [&](const char* key, float fallback) {
        return (std::max)(0.0f, SafeJsonValue<float>(config, key, fallback));
    };

    xpSettings.reverseUnlock = SafeJsonValue<bool>(config, "reverseUnlock", true);
    xpSettings.reverseUnlockToRoot = SafeJsonValue<bool>(config, "reverseUnlockToRoot", false);
    xpSettings.reverseUnlockXPNovice = share("reverseUnlockXPNovice", 0.3f);
    xpSettings.reverseUnlockXPApprentice = share("reverseUnlockXPApprentice", 0.4f);
    xpSettings.reverseUnlockXPAdept = share("reverseUnlockXPAdept", 0.5f);
    xpSettings.reverseUnlockXPExpert = share("reverseUnlockXPExpert", 0.7f);
    xpSettings.reverseUnlockXPMaster = share("reverseUnlockXPMaster", 0.8f);

    // Multipliers and caps are percentages in the config, like the xp* keys
    auto& gain = xpSettings.reverseGain;
    xpSettings.reverseXPSeparate = SafeJsonValue<bool>(config, "reverseXpSeparate", false);
    gain.globalMultiplier = percent("reverseXpGlobalMultiplier", 1.0f);
    gain.multiplierDirect = percent("reverseXpMultiplierDirect", 100.0f) / 100.0f;
    gain.multiplierSchool = percent("reverseXpMultiplierSchool", 50.0f) / 100.0f;
    gain.multiplierAny = percent("reverseXpMultiplierAny", 10.0f) / 100.0f;
    gain.capAny = percent("reverseXpCapAny", 5.0f);
    gain.capSchool = percent("reverseXpCapSchool", 15.0f);
    gain.capDirect = percent("reverseXpCapDirect", 50.0f);
}

ProgressionManager::XPSettings ReadXPSettingsFromConfig(const nlohmann::json& config)
{
    ProgressionManager::XPSettings xpSettings;
    xpSettings.learningMode = SafeJsonValue<std::string>(config, "learningMode", "perSchool");
    xpSettings.globalMultiplier = SafeJsonValue<float>(config, "xpGlobalMultiplier", 1.0f);
    xpSettings.multiplierDirect = SafeJsonValue<float>(config, "xpMultiplierDirect", 100.0f) / 100.0f;
    xpSettings.multiplierSchool = SafeJsonValue<float>(config, "xpMultiplierSchool", 50.0f) / 100.0f;
    xpSettings.multiplierAny = SafeJsonValue<float>(config, "xpMultiplierAny", 10.0f) / 100.0f;
    // XP caps (max contribution from each source)
    xpSettings.capAny = SafeJsonValue<float>(config, "xpCapAny", 5.0f);
    xpSettings.capSchool = SafeJsonValue<float>(config, "xpCapSchool", 15.0f);
    xpSettings.capDirect = SafeJsonValue<float>(config, "xpCapDirect", 50.0f);
    // Tier XP requirements: a value that is not a positive finite number (0, negative, too large for a float)
    // is the default - no required XP may be one a share is taken against (ProgressionMath::IsUsableRequiredXP)
    const auto tierXP = [&](const char* key, float fallback) {
        const float value = SafeJsonValue<float>(config, key, fallback);
        return ProgressionMath::IsUsableRequiredXP(value) ? value : fallback;
    };
    xpSettings.xpNovice = tierXP("xpNovice", 100.0f);
    xpSettings.xpApprentice = tierXP("xpApprentice", 200.0f);
    xpSettings.xpAdept = tierXP("xpAdept", 400.0f);
    xpSettings.xpExpert = tierXP("xpExpert", 800.0f);
    xpSettings.xpMaster = tierXP("xpMaster", 1500.0f);
    ReadReverseUnlockSettings(config, xpSettings);
    return xpSettings;
}

std::unordered_map<std::string, ProgressionManager::ModdedSourceConfig> ReadModdedSourcesFromConfig(const nlohmann::json& config)
{
    auto* progression = ProgressionManager::GetSingleton();
    auto sources = progression->GetXPSettings().moddedSources;
    if (!config.contains("moddedXPSources") || !config["moddedXPSources"].is_object()) {
        return sources;
    }

    std::size_t fromFile = 0;
    for (const auto& [srcId, srcData] : config["moddedXPSources"].items()) {
        // An internal source (passive) has no panel controls: an entry left in the
        // file would make it an external one, capped at 25% again. A name the
        // co-save cannot hold is refused at registration too (ProgressionCoSave.h)
        if (progression->IsReservedSourceName(srcId) || !ProgressionCoSave::IsWritableSourceName(srcId)) continue;
        const auto known = sources.find(srcId);
        if (known == sources.end() && sources.size() >= ProgressionCoSave::kMaxModdedSources) continue;

        ProgressionManager::ModdedSourceConfig sourceConfig;
        sourceConfig.displayName = SafeJsonValue<std::string>(srcData, "displayName",
            known != sources.end() ? known->second.displayName : srcId);
        sourceConfig.enabled = SafeJsonValue<bool>(srcData, "enabled", true);
        sourceConfig.multiplier = SafeJsonValue<float>(srcData, "multiplier", 100.0f);
        sourceConfig.cap = SafeJsonValue<float>(srcData, "cap", 25.0f);
        // A source only the file names waits for its mod: RegisterModdedXPSource then takes
        // it as a first registration (event, panel row) and keeps these settings
        sourceConfig.registered = known != sources.end() && known->second.registered;
        sources[srcId] = sourceConfig;
        ++fromFile;
    }
    logger::debug("UIManager: {} modded XP source settings from config.json, {} sources in all", fromFile, sources.size());
    return sources;
}

// The panel's per-spell XP overrides ("xpOverrides": persistentId "Plugin.esp|0x000812"
// or, saved before those, a runtime formId -> XP), as the panel's getXPOverride reads
// them: a persistentId key wins over a formId key for the same spell. A key that names
// no loaded spell, or a value that is not a positive number, is skipped.
static RequiredXP::Table::Map ReadXPOverrides(const nlohmann::json& config)
{
    RequiredXP::Table::Map overrides;
    if (!config.contains("xpOverrides") || !config["xpOverrides"].is_object()) return overrides;
    std::size_t skipped = 0;
    for (const bool persistentPass : { false, true }) {
        for (const auto& [key, value] : config["xpOverrides"].items()) {
            const bool persistent = key.find('|') != std::string::npos;
            if (persistent != persistentPass) continue;
            const float xp = value.is_number() ? value.get<float>() : 0.0f;
            RE::FormID formId = 0;
            if (persistent) {
                formId = SpellScanner::ResolvePersistentFormId(key);
            } else if (const auto parsed = FormIdText::Parse(key)) {
                formId = *parsed;
            }
            if (formId == 0 || !ProgressionMath::IsUsableRequiredXP(xp)) {
                ++skipped;
                continue;
            }
            overrides[formId] = xp;
        }
    }
    if (skipped > 0) logger::info("UIManager: {} XP overrides skipped (spell not loaded or not a positive number)", skipped);
    return overrides;
}

// Apply runtime settings from a fully-merged config JSON.
// Shared between OnLoadUnifiedConfig and the config save (UIManagerConfigSave.cpp).
// Handles: early learning, spell tome, passive learning, and notification settings.
// Game thread: every setter here changes state the game thread reads unlocked.
void ApplySettingsFromConfig(const nlohmann::json& config)
{
    UIManager::SetPanelInfoLogging(SafeJsonValue<bool>(config, "developerMode", false));

    // The player's per-spell XP overrides: global settings, kept across saves (RequiredXPTable.h)
    ProgressionManager::GetSingleton()->SetRequiredXPOverrides(ReadXPOverrides(config));

    // Early learning settings
    if (config.contains("earlySpellLearning") && !config["earlySpellLearning"].is_null()) {
        auto& elConfig = config["earlySpellLearning"];
        SpellEffectivenessHook::EarlyLearningSettings elSettings;
        elSettings.enabled = SafeJsonValue<bool>(elConfig, "enabled", true);
        elSettings.unlockThreshold = SafeJsonValue<float>(elConfig, "unlockThreshold", 25.0f);
        elSettings.selfCastRequiredAt = SafeJsonValue<float>(elConfig, "selfCastRequiredAt", 75.0f);
        elSettings.selfCastXPMultiplier = SafeJsonValue<float>(elConfig, "selfCastXPMultiplier", 150.0f) / 100.0f;
        elSettings.binaryEffectThreshold = SafeJsonValue<float>(elConfig, "binaryEffectThreshold", 80.0f);
        elSettings.modifyGameDisplay = SafeJsonValue<bool>(elConfig, "modifyGameDisplay", true);
        const auto oldEarly = SpellEffectivenessHook::GetSingleton()->GetSettings();
        SpellEffectivenessHook::GetSingleton()->SetSettings(elSettings);

        // Load configurable power steps if present
        if (elConfig.contains("powerSteps") && !elConfig["powerSteps"].is_null() && elConfig["powerSteps"].is_array()) {
            std::vector<SpellEffectivenessHook::PowerStep> steps;
            for (const auto& stepJson : elConfig["powerSteps"]) {
                if (stepJson.is_null()) continue;
                SpellEffectivenessHook::PowerStep step;
                step.progressThreshold = SafeJsonValue<float>(stepJson, "xp", 25.0f);
                step.effectiveness = SafeJsonValue<float>(stepJson, "power", 20.0f) / 100.0f;
                step.label = SafeJsonValue<std::string>(stepJson, "label", "Stage");
                steps.push_back(step);
            }
            if (!steps.empty()) {
                SpellEffectivenessHook::GetSingleton()->SetPowerSteps(steps);
            }
        }

        // Early learning switched on or its threshold lowered: a target already past the
        // new threshold crossed none and got nothing - it gets its early grant now, not
        // at its next XP (after the power steps, which name the grant's step)
        if (elSettings.enabled && (!oldEarly.enabled || elSettings.unlockThreshold < oldEarly.unlockThreshold)) {
            ProgressionManager::GetSingleton()->GrantDueEarlySpells();
        }
    }

    // Spell tome settings
    if (config.contains("spellTomeLearning") && !config["spellTomeLearning"].is_null()) {
        auto& tomeConfig = config["spellTomeLearning"];
        SpellTomeHook::Settings tomeSettings;
        tomeSettings.enabled = SafeJsonValue<bool>(tomeConfig, "enabled", true);
        tomeSettings.useProgressionSystem = SafeJsonValue<bool>(tomeConfig, "useProgressionSystem", true);
        tomeSettings.grantXPOnRead = SafeJsonValue<bool>(tomeConfig, "grantXPOnRead", true);
        tomeSettings.autoSetLearningTarget = SafeJsonValue<bool>(tomeConfig, "autoSetLearningTarget", true);
        tomeSettings.showNotifications = SafeJsonValue<bool>(tomeConfig, "showNotifications", true);
        tomeSettings.xpPercentToGrant = SafeJsonValue<float>(tomeConfig, "xpPercentToGrant", 25.0f);
        tomeSettings.tomeInventoryBoost = SafeJsonValue<bool>(tomeConfig, "tomeInventoryBoost", true);
        tomeSettings.tomeInventoryBoostPercent = SafeJsonValue<float>(tomeConfig, "tomeInventoryBoostPercent", 25.0f);
        tomeSettings.requirePrereqs = SafeJsonValue<bool>(tomeConfig, "requirePrereqs", true);
        tomeSettings.requireSkillLevel = SafeJsonValue<bool>(tomeConfig, "requireSkillLevel", false);
        tomeSettings.studySkillXP = SafeJsonValue<bool>(tomeConfig, "studySkillXP", true);
        SpellTomeHook::GetSingleton()->SetSettings(tomeSettings);
        logger::info("UIManager: Applied SpellTomeHook settings - useProgressionSystem: {}, requirePrereqs: {}",
            tomeSettings.useProgressionSystem, tomeSettings.requirePrereqs);
    }

    // Passive learning settings
    if (config.contains("passiveLearning") && !config["passiveLearning"].is_null()) {
        auto& plConfig = config["passiveLearning"];
        SpellLearning::PassiveLearningSource::Settings plSettings;
        plSettings.enabled = SafeJsonValue<bool>(plConfig, "enabled", false);
        plSettings.scope = SafeJsonValue<std::string>(plConfig, "scope", "novice");
        plSettings.xpPerGameDay = SafeJsonValue<float>(plConfig, "xpPerGameDay", 5.0f);
        if (plConfig.contains("maxByTier") && plConfig["maxByTier"].is_object()) {
            auto& tiers = plConfig["maxByTier"];
            plSettings.maxNovice = SafeJsonValue<float>(tiers, "novice", 100.0f);
            plSettings.maxApprentice = SafeJsonValue<float>(tiers, "apprentice", 75.0f);
            plSettings.maxAdept = SafeJsonValue<float>(tiers, "adept", 50.0f);
            plSettings.maxExpert = SafeJsonValue<float>(tiers, "expert", 25.0f);
            plSettings.maxMaster = SafeJsonValue<float>(tiers, "master", 5.0f);
        }
        auto* passiveSource = SpellLearning::PassiveLearningSource::GetSingleton();
        if (passiveSource) {
            passiveSource->SetSettings(plSettings);
        }
        logger::info("UIManager: Applied passive learning settings - enabled: {}, scope: {}",
            plSettings.enabled, plSettings.scope);
    }

    // Notification settings. "enabled" (Settings > XP Alerts) turns the XP corner
    // messages off (HudNotify::IsXPAlert); the corner messages' text follows the panel's language,
    // or English when "language" says so (Notification Language: the game draws the
    // corner with its own font, which may not have the panel language's letters)
    static constexpr const char* kHudLanguageEnglish = "en";
    bool notificationsOn = true;
    bool hudInEnglish = false;
    if (config.contains("notifications") && config["notifications"].is_object()) {
        notificationsOn = SafeJsonValue<bool>(config["notifications"], "enabled", true);
        hudInEnglish = SafeJsonValue<std::string>(config["notifications"], "language", "panel") == kHudLanguageEnglish;
    }
    const auto locale = hudInEnglish ? std::string(kHudLanguageEnglish) : ResolvePanelLocale(config);
    HudNotify::Configure(notificationsOn, locale, PanelLanguageFile(locale));

    if (config.contains("notifications") && !config["notifications"].is_null()) {
        auto& notifConfig = config["notifications"];
        auto* castHandler = SpellCastHandler::GetSingleton();
        if (castHandler) {
            castHandler->SetWeakenedNotificationsEnabled(SafeJsonValue<bool>(notifConfig, "weakenedSpellNotifications", true));
            castHandler->SetNotificationInterval(SafeJsonValue<float>(notifConfig, "weakenedSpellInterval", 10.0f));
            logger::info("UIManager: Applied notification settings - interval: {}s",
                castHandler->GetNotificationInterval());
        }
    }

    // Spell Research practice and memory (spellResearch.memoryExchange; missing keys are the defaults)
    Librarian::SpellResearchMemory::ApplyConfig(config);

    // Mastery ranks ("mastery"; missing keys are the defaults, a bad value the default and logged)
    std::vector<std::string> masteryProblems;
    ProgressionManager::GetSingleton()->SetMasterySettings(MasteryMath::ReadSettings(config, &masteryProblems));
    for (const auto& problem : masteryProblems) logger::warn("UIManager: config.json {} - the default is used", problem);
}

void ApplyGameplayConfig(const nlohmann::json& config)
{
    ProgressionManager::XPSettings xpSettings = ReadXPSettingsFromConfig(config);
    // The sources mods registered before this, with the player's saved settings for
    // them (BookXP off, a multiplier) over them
    xpSettings.moddedSources = ReadModdedSourcesFromConfig(config);
    ProgressionManager::GetSingleton()->SetXPSettings(xpSettings);

    // Early learning, tome, passive, and notification settings
    ApplySettingsFromConfig(config);
}

std::filesystem::path GetSettingsFilePath()
{
    return "Data/SKSE/Plugins/SpellLearning/settings.json";
}

std::filesystem::path GetUnifiedConfigPath()
{
    return DataPaths::kConfig;
}

// =============================================================================
// UNIFIED CONFIG (All settings in one file)
// =============================================================================

// Generate a complete default config with all required fields
json GenerateDefaultConfig() {
    return json{
        {"hotkey", "F8"},
        {"hotkeyCode", 66},
        {"panelHost", "prismaui"},
        {"pauseGameOnFocus", true},  // If false, game continues running when UI is open
        {"cheatMode", false},
        {"verboseLogging", false},
        // Heart animation settings
        {"heartAnimationEnabled", true},
        {"heartPulseSpeed", 0.06},
        {"heartBgOpacity", 1.0},
        {"heartBgColor", "#0a0a14"},
        {"heartRingColor", "#b8a878"},
        {"learningPathColor", "#00ffff"},
        {"activeProfile", "normal"},
        {"learningMode", "perSchool"},
        {"xpGlobalMultiplier", 1},
        {"xpMultiplierDirect", 100},
        {"xpMultiplierSchool", 50},
        {"xpMultiplierAny", 10},
        {"xpCapAny", 5},
        {"xpCapSchool", 15},
        {"xpCapDirect", 50},
        {"xpNovice", 100},
        {"xpApprentice", 200},
        {"xpAdept", 400},
        {"xpExpert", 800},
        {"xpMaster", 1500},
        // Known higher spells (ReadReverseUnlockSettings)
        {"reverseUnlock", true},
        {"reverseUnlockToRoot", false},
        {"reverseUnlockXPNovice", 0.3},
        {"reverseUnlockXPApprentice", 0.4},
        {"reverseUnlockXPAdept", 0.5},
        {"reverseUnlockXPExpert", 0.7},
        {"reverseUnlockXPMaster", 0.8},
        {"reverseXpSeparate", false},
        {"reverseXpGlobalMultiplier", 1},
        {"reverseXpMultiplierDirect", 100},
        {"reverseXpMultiplierSchool", 50},
        {"reverseXpMultiplierAny", 10},
        {"reverseXpCapAny", 5},
        {"reverseXpCapSchool", 15},
        {"reverseXpCapDirect", 50},
        {"revealName", 10},
        {"revealEffects", 25},
        {"revealDescription", 50},
        {"discoveryMode", false},
        {"hideAboveSkillTier", false},
        {"nodeSizeScaling", true},
        {"earlySpellLearning", {
            {"enabled", true},
            {"unlockThreshold", 25.0f},
            {"selfCastRequiredAt", 75.0f},
            {"selfCastXPMultiplier", 150.0f},
            {"binaryEffectThreshold", 80.0f},
            {"modifyGameDisplay", true},
            {"powerSteps", json::array({
                {{"xp", 25}, {"power", 20}, {"label", "Budding"}},
                {{"xp", 40}, {"power", 35}, {"label", "Developing"}},
                {{"xp", 55}, {"power", 50}, {"label", "Practicing"}},
                {{"xp", 70}, {"power", 65}, {"label", "Advancing"}},
                {{"xp", 85}, {"power", 80}, {"label", "Refining"}},
                {{"xp", 100}, {"power", 100}, {"label", "Mastered"}}
            })}
        }},
        {"spellTomeLearning", {
            {"enabled", true},
            {"useProgressionSystem", true},
            {"grantXPOnRead", true},
            {"autoSetLearningTarget", true},
            {"showNotifications", true},
            {"xpPercentToGrant", 25.0f},
            {"tomeInventoryBoost", true},
            {"tomeInventoryBoostPercent", 25.0f},
            {"requirePrereqs", true},
            {"requireSkillLevel", false},
            {"studySkillXP", true}
        }},
        {"passiveLearning", {
            {"enabled", false},
            {"scope", "novice"},
            {"xpPerGameDay", 5},
            {"maxByTier", {
                {"novice", 100},
                {"apprentice", 75},
                {"adept", 50},
                {"expert", 25},
                {"master", 5}
            }}
        }},
        {"notifications", {
            {"enabled", true},
            {"weakenedSpellNotifications", true},
            {"weakenedSpellInterval", 10.0f},
            {"language", "panel"}
        }},
        // Spell Research practice and memory (SpellResearchMemoryMath.h). "enabled" (the registrations,
        // LibrarianSpellResearchPatch.cpp) is left out: absent means on, and a player's false stays in the file
        {"spellResearch", {
            {"memoryExchange", {
                {"practiceToMemory", true},
                {"memoryMinutes", 25},
                {"memoryToPractice", true},
                {"maxPracticeBoost", 25}
            }}
        }},
        // Mastery ranks (MasteryMath.h): only the switch; the numbers' defaults live in the code
        // until a player writes them (MasteryConfig.h reads every key)
        {"mastery", {{"enabled", MasteryMath::kDefaultEnabled}}},
        {"schoolColors", json::object()},
        {"customProfiles", json::object()}
    };
}

// Recursively merge src into dst, only overwriting non-null values
void MergeJsonNonNull(json& dst, const json& src) {
    if (!src.is_object()) return;
    for (auto& [key, value] : src.items()) {
        if (value.is_null()) continue;  // Skip null values
        if (value.is_object() && dst.contains(key) && dst[key].is_object()) {
            MergeJsonNonNull(dst[key], value);  // Recursive merge for objects
        } else {
            dst[key] = value;  // Overwrite with non-null value
        }
    }
}

void UIManager::OnLoadUnifiedConfig([[maybe_unused]] const char* argument)
{
    logger::info("UIManager: LoadUnifiedConfig requested");

    AddTaskToGameThread("LoadUnifiedConfig", []() {
        auto* instance = GetSingleton();
        if (!instance || !instance->HasHost()) return;

        auto path = GetUnifiedConfigPath();

    // Saves are written off this thread. One still queued would make this read
    // stale, and one halfway through its write has config.json moved aside -
    // which would look like "no file" and have the defaults written over it.
    auto configFileLock = LockUnifiedConfigFile();

    // Start with complete defaults - this ensures all fields exist
    json unifiedConfig = GenerateDefaultConfig();

    // What the file held decides what is merged and written (ConfigFile.h)
    const auto loaded = ConfigFile::Load(path);
    // Old setting names under their new ones, before the defaults (new names) could stand in
    json fileConfig = loaded.config;
    ConfigRenames::Migrate(fileConfig);
    switch (loaded.state) {
        case ConfigFile::State::Loaded:
            MergeJsonNonNull(unifiedConfig, fileConfig);
            logger::info("UIManager: Loaded and merged unified config");
            break;
        case ConfigFile::State::Missing:
            logger::info("UIManager: No config file found, using defaults");
            break;
        case ConfigFile::State::Unreadable:
            // Held by another program or blocked: not moved, not written over
            logger::error("UIManager: config.json could not be read ({}) - left as it is, settings are the defaults "
                          "this session and are not saved", loaded.detail);
            break;
        case ConfigFile::State::MovedAside:
            if (loaded.fromBackup) {
                // The last good save stands in; the .bak stays as it is
                MergeJsonNonNull(unifiedConfig, fileConfig);
                logger::warn("UIManager: config.json is {} - kept as {}, config.json.bak (the last good save) is written as the new one",
                    loaded.detail, PathText::Utf8(loaded.movedTo.filename()));
            } else {
                logger::warn("UIManager: config.json is {} - kept as {}, config.json.bak not used ({}), a new one with only the "
                             "defaults is written; saves this session leave any .bak as it is",
                    loaded.detail, PathText::Utf8(loaded.movedTo.filename()), loaded.backupDetail);
            }
            break;
        case ConfigFile::State::Broken:   // Peek only: Load moves it (MovedAside) or keeps it (BrokenKept)
        case ConfigFile::State::BrokenKept:
            logger::error("UIManager: config.json is {} and could not be moved aside - left as it is, settings are the defaults "
                          "this session and are not saved", loaded.detail);
            break;
    }
    // Every load decides again: one that reads the file lifts an earlier block
    const auto saveMode = ConfigFile::SaveModeFor(loaded);
    UIManager::SetConfigSaveMode(saveMode);

    // Migrate legacy settings only into a first config.json (never over a broken one)
    if (ConfigFile::MergesLegacy(loaded.state) && MergeLegacySettings(unifiedConfig)) {
        logger::info("UIManager: Migrated legacy settings.json");
    }

    // Create the file when there was none or the old one was moved aside
    if (ConfigFile::WritesDefaults(loaded.state)) {
        std::error_code dirError;
        std::filesystem::create_directories(path.parent_path(), dirError);
        if (FileUtils::WriteAtomically(path, JsonText::Dump(unifiedConfig, 2))) {
            logger::info("UIManager: Created default config file at {}", PathText::Utf8(path));
        } else {
            logger::warn("UIManager: Failed to save default config at {}", PathText::Utf8(path));
        }
    }
    configFileLock.unlock();

    // One value of the wrong type (a hand-edited "hotkeyCode": "F5") used to
    // throw here and skip every setting below it; it now falls back to the default
    const json defaults = GenerateDefaultConfig();

    // Update InputHandler with loaded hotkey
    const auto keyCode = SafeJsonValue<uint32_t>(unifiedConfig, "hotkeyCode", defaults["hotkeyCode"].get<uint32_t>());
    UpdateInputHandlerHotkey(keyCode);
    logger::info("UIManager: Updated hotkey from config: {}", keyCode);

    // Update pause game on focus setting
    const bool pauseGame = SafeJsonValue<bool>(unifiedConfig, "pauseGameOnFocus", defaults["pauseGameOnFocus"].get<bool>());
    GetSingleton()->SetPauseGameOnFocus(pauseGame);
    logger::info("UIManager: Updated pauseGameOnFocus from config: {}", pauseGame);

    // XP settings, modded sources, early learning, tome, passive and notification settings
    // (the same as at game start, UIManagerStartupConfig.cpp)
    ApplyGameplayConfig(unifiedConfig);

    // The panel's language, for the page to read before it draws next time. Not
    // from a file that was never read: the defaults have no language, and ''
    // would reset the player's choice in user_locale.js.
    if (saveMode != ConfigFile::SaveMode::Blocked) {
        WritePanelLocale(unifiedConfig);
    }

    // The removed LLM (OpenRouter) feature kept its API key and model under "llm".
    // An older config may still have that section: the file keeps it (saves merge
    // and never delete keys), but the panel is not sent it, so the key stays out
    // of the page.
    unifiedConfig.erase("llm");

    // Strip internal sources from config before sending to UI (they have their own UI sections)
    if (unifiedConfig.contains("moddedXPSources") && unifiedConfig["moddedXPSources"].is_object()) {
        auto& sources = ProgressionManager::GetSingleton()->GetXPSettings().moddedSources;
        for (auto it = unifiedConfig["moddedXPSources"].begin(); it != unifiedConfig["moddedXPSources"].end();) {
            if (sources.count(it.key()) && sources.at(it.key()).internal) {
                it = unifiedConfig["moddedXPSources"].erase(it);
            } else {
                ++it;
            }
        }
    }

    // The defaults stand in for a file that was not read: the panel must not take
    // them for the player's choices where acting on them cannot be undone - the
    // tree built at game start (autoBuild.js) does nothing this session
    if (saveMode == ConfigFile::SaveMode::Blocked) {
        unifiedConfig["configNotRead"] = true;
        logger::warn("UIManager: config sent to the panel marked configNotRead - no automatic tree build this session "
                     "(the player's \"Build Spell Tree at Start\" choice is in the file that could not be read)");
    }

    // Report which UI framework is actually drawing this session (read-only transient field,
    // never persisted to config.json; lets Settings > UI Display show active vs pending host).
    if (const char* activeHost = instance->ActivePanelHostId(); activeHost && *activeHost) {
        unifiedConfig["activePanelHost"] = activeHost;
    }

    // Send to UI
    std::string configStr = JsonText::Dump(unifiedConfig);
    logger::info("UIManager: Sending unified config to UI ({} bytes)", configStr.size());
    instance->CallView("onUnifiedConfigLoaded", configStr.c_str());
    if (saveMode == ConfigFile::SaveMode::Blocked) {
        // The scan status bar; "Error" gives it the error look, but only with no
        // "saved" in the text (cppCallbacks.js updateStatus tests that first)
        instance->UpdateStatus("Error: config.json could not be read - settings are the defaults and changes are NOT "
                               "written to it until the next game start (see SpellLearning.log)");
    }

    // Re-notify all registered external modded XP sources to the UI.
    // Sources registered before PrismaUI was ready had their notifications dropped,
    // so we push them all now that the view is live. Skip internal sources (e.g. passive).
    auto& moddedSources = ProgressionManager::GetSingleton()->GetXPSettings().moddedSources;
    int notifiedCount = 0;
    for (auto& [srcId, srcConfig] : moddedSources) {
        if (srcConfig.internal) continue;
        instance->NotifyModdedSourceRegistered(srcId, srcConfig.displayName, srcConfig.multiplier, srcConfig.cap,
            srcConfig.enabled);
        notifiedCount++;
    }
    if (notifiedCount > 0) {
        logger::info("UIManager: Re-notified {} modded XP sources to UI", notifiedCount);
    }
    });
}
