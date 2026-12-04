#pragma once

#include <unordered_set>
#include <utility>
#include <vector>

// =============================================================================
// UNLOCK RULES - Heart of Magic's reverse unlock as a pure rule (no game types):
// tools/magic-menu-hom-block-check runs it, Spells.cpp's looks call it.
// =============================================================================

namespace UnlockRules
{
    /// HoM's ProgressionManager::IsUnlockedByKnownChild (ProgressionManagerTargets.cpp): with reverseUnlock on, a spell is open
    /// when a spell that lists it as a prerequisite (hard or soft) is mastered - with reverseUnlockToRoot, any spell further up
    /// that chain. Walked ring by ring from a_spell, each spell once (a lock can point sideways or back).
    /// a_childrenOf(id) -> a range of ids (the spells listing id as a prerequisite); a_mastered(id) -> bool (HoM's IsSpellMastered).
    template <class Id, class ChildrenOf, class Mastered>
    bool OpenedByMasteredChild(Id a_spell, bool a_reverseUnlock, bool a_toRoot, ChildrenOf&& a_childrenOf, Mastered&& a_mastered)
    {
        if (!a_reverseUnlock) return false;
        std::vector<Id> frontier{ a_spell };
        std::unordered_set<Id> visited{ a_spell };
        while (!frontier.empty()) {
            std::vector<Id> next;
            for (const Id current : frontier) {
                for (const Id child : a_childrenOf(current)) {
                    if (visited.contains(child)) continue;
                    if (a_mastered(child)) return true;
                    visited.insert(child);
                    next.push_back(child);
                }
            }
            if (!a_toRoot) break;  // direct children only
            frontier = std::move(next);
        }
        return false;
    }

    /// The spells OpenedByMasteredChild may ask about for any of a_start: their children, and with a_toRoot every spell up the
    /// chains - each once, a_start's own ids left out. The block reads HoM's state of these with the school's nodes, so a
    /// child in another school is known, not "no state yet". O(spells + links) for the whole school.
    template <class Id, class ChildrenOf>
    std::vector<Id> ChildrenToRead(const std::vector<Id>& a_start, bool a_toRoot, ChildrenOf&& a_childrenOf)
    {
        std::unordered_set<Id> seen(a_start.begin(), a_start.end());
        std::vector<Id> found;
        std::vector<Id> frontier = a_start;
        while (!frontier.empty()) {
            std::vector<Id> next;
            for (const Id current : frontier) {
                for (const Id child : a_childrenOf(current)) {
                    if (!seen.insert(child).second) continue;
                    found.push_back(child);
                    next.push_back(child);
                }
            }
            if (!a_toRoot) break;
            frontier = std::move(next);
        }
        return found;
    }
}
