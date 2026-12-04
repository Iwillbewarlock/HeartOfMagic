#pragma once

#include "Common.h"
#include <atomic>
#include <cstdint>
#include <mutex>
#include <string>
#include <unordered_map>
#include <unordered_set>

// =============================================================================
// SpellTomeHook
// =============================================================================
// Hooks TESObjectBOOK::ProcessBook to intercept spell tome reading.
// When a spell tome is read:
//   - If spell is in our learning system: grant XP, set as target, DON'T teach, keep book
//   - If spell is NOT in our system: let vanilla proceed (teach + consume)
//
// Based on "Don't Eat Spell Tomes" by Exit-9B (MIT License)
// =============================================================================

class SpellTomeHook
{
public:
    static SpellTomeHook* GetSingleton();

    // Install the hook - call during kPostLoad
    static bool Install();

    // Settings
    struct Settings {
        bool enabled = true;                    // Enable tome interception
        bool useProgressionSystem = true;       // true = our XP/weakened spell system, false = vanilla instant learn
        bool grantXPOnRead = true;              // Grant XP when reading tome
        bool autoSetLearningTarget = true;      // Auto-set spell as learning target
        bool showNotifications = true;          // Show in-game notifications
        float xpPercentToGrant = 25.0f;         // % of required XP to grant (matches early access threshold)
        
        // Tome inventory XP boost - bonus XP while tome is in inventory
        bool tomeInventoryBoost = true;         // Enable inventory boost feature
        float tomeInventoryBoostPercent = 25.0f;// % bonus XP when tome is in inventory
        
        // Learning requirements
        bool requirePrereqs = true;             // Require tree prerequisites to be mastered
        bool requireSkillLevel = false;         // Require minimum skill level for spell tier
        bool studySkillXP = true;               // ISL patch: a study session raises the school's skill
    };

    void SetSettings(const Settings& settings) { m_settings = settings; }
    const Settings& GetSettings() const { return m_settings; }

    // Check if hook is installed and active
    bool IsInstalled() const { return m_installed; }
    bool IsActive() const { return m_installed && m_settings.enabled; }
    
    // Check if player has a spell tome for a specific spell in their inventory.
    // Walks the whole inventory every time - GetXPMultiplier asks the cache instead.
    static bool PlayerHasSpellTome(RE::FormID spellFormId);

    // Get XP multiplier for spell (includes tome inventory boost if applicable).
    // Game thread (ProgressionManager::OnSpellCast runs as an SKSE task).
    float GetXPMultiplier(RE::FormID spellFormId) const;

    // Tome inventory cache (SpellTomeHookInventory.cpp). The answer to "does the
    // player carry a tome for this spell" is kept per spell until the player's
    // inventory changes or the tree does. RegisterInventoryEvents listens for
    // container changes (call once at kDataLoaded, game thread);
    // InvalidateTomeInventoryCache is also called on revert and load, and when
    // the tree's nodes are cleared or set (a copy's tome counts for the spell
    // that is a node, SpellScanner::TreeSpellForTome); safe from any thread.
    void RegisterInventoryEvents();
    void InvalidateTomeInventoryCache();
    
    // Check if XP has already been granted for this spell from a tome
    bool HasGrantedTomeXP(RE::FormID spellFormId) const;
    
    // Mark that XP has been granted for this spell from a tome
    void MarkTomeXPGranted(RE::FormID spellFormId);
    // Cheat-mode Relock: the spell's tome gives its XP again (SpellTomeHookSave.cpp)
    void UnmarkTomeXPGranted(RE::FormID spellFormId);
    
    // Clear tome XP tracking (SKSE revert: a new game, or before any save loads)
    void ClearTomeXPTracking();

    // The spells a tome already gave XP live in the co-save, so a save loaded
    // earlier gets its own list and a restart does not give the XP again
    // (SpellTomeHookSave.cpp; layout in ProgressionCoSave.h). A save from before
    // this record has none: the list starts empty, as it did on every load.
    static constexpr std::uint32_t kTomeXPRecord = 'SLTX';  // Spell Learning Tome XP
    void OnGameSaved(SKSE::SerializationInterface* a_intfc) const;
    // True when the record was ours (see ProgressionManager::ReadRecord)
    bool ReadRecord(SKSE::SerializationInterface* a_intfc, std::uint32_t type, std::uint32_t version,
                    std::uint32_t length);

private:
    SpellTomeHook() = default;
    ~SpellTomeHook() = default;
    SpellTomeHook(const SpellTomeHook&) = delete;
    SpellTomeHook& operator=(const SpellTomeHook&) = delete;

    // The entry point the patched engine code jumps to. It only guards; the work
    // is in OnSpellTomeReadImpl. That frame sits above hand-written machine code
    // with no unwind information, so an exception that left it would end the
    // process rather than reach any handler.
    static void OnSpellTomeRead(RE::TESObjectBOOK* a_book, RE::SpellItem* a_spell);
    // Handles tome reading: grants XP, sets target, keeps book.
    // Falls through to vanilla if the spell is not in our system.
    static void OnSpellTomeReadImpl(RE::TESObjectBOOK* a_book, RE::SpellItem* a_spell);

    // Check prereqs + skill level — returns true if player can learn, false if blocked
    // Shows notification if blocked. Used by both ISL and non-ISL paths.
    static bool CheckLearningRequirements(RE::SpellItem* a_spell, RE::FormID spellFormId);

    // The player holds the spell weakened: early-learned and not mastered (a known copy counts as mastered).
    // Its tome is read again (XP once, the learning target), never answered "already known"
    static bool IsWeakenedOwned(RE::SpellItem* a_spell, RE::FormID spellFormId);

    // SetLearningTargetFromTome when autoSetLearningTarget is on; true when the spell's school
    // target was another spell (or none) before and is this one after
    static bool RetargetFromTome(const std::string& a_formIdStr, RE::SpellItem* a_spell);

    // A re-read that gave no XP: "now set as your learning target" when it switched the target,
    // else "no additional insight"
    static void ShowReview(RE::SpellItem* a_spell, bool a_targetSwitched);

    // Get the container the book is in (if reading from container)
    static RE::TESObjectREFR* GetBookContainer();

    // Internal state
    Settings m_settings;
    bool m_installed = false;
    
    // Track which spells have already received XP from tome reading
    // Prevents exploit of reading same tome multiple times
    std::unordered_set<RE::FormID> m_tomeXPGranted;
    mutable std::mutex m_mutex;

    // Tome inventory cache. The container event can arrive on any thread, so
    // it only bumps m_inventoryGeneration; the cache notices the new number on
    // its next lookup and starts over. m_tomeCacheMutex guards the two below.
    bool PlayerHasSpellTomeCached(RE::FormID spellFormId) const;
    std::atomic<std::uint64_t> m_inventoryGeneration{0};
    mutable std::mutex m_tomeCacheMutex;
    mutable std::unordered_map<RE::FormID, bool> m_tomeInInventory;
    mutable std::uint64_t m_tomeCacheGeneration = 0;
    bool m_inventoryEventsRegistered = false;
};
