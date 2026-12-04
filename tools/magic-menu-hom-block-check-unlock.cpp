// magic-menu-hom-block-check, reverse unlock (2026-12-04): UnlockRules.h - HoM's IsUnlockedByKnownChild
// (ProgressionManagerTargets.cpp) as the block's tree looks use it: a mastered spell listing this one as a prerequisite opens it,
// with reverseUnlockToRoot any spell further up; off, nothing opens; a known spell HoM does not count mastered (known early)
// opens nothing; a cycle ends. And ChildrenToRead, the spells the block reads HoM's state of besides the school's nodes. See
// magic-menu-hom-block-check.cpp for the tool's usage.

#include "magic-menu-hom-block-check.h"

#include "UnlockRules.h"

#include <algorithm>
#include <cstdint>
#include <map>
#include <set>
#include <vector>

namespace HomBlockCheck
{
    namespace
    {
        using Id = std::uint32_t;

        // A made-up chain: 1 <- 2 <- 3 <- 4 (2 lists 1 as a prerequisite, ...), 5 lists 1 too (soft), a lock loop 6 <-> 7, 8 alone
        struct MadeUp
        {
            std::map<Id, std::vector<Id>> requiredBy{ { 1, { 2, 5 } }, { 2, { 3 } }, { 3, { 4 } }, { 6, { 7 } }, { 7, { 6 } } };
            std::set<Id> mastered;
            int asked = 0;

            [[nodiscard]] const std::vector<Id>& ChildrenOf(Id a_id) const
            {
                static const std::vector<Id> kNone;
                const auto it = requiredBy.find(a_id);
                return it != requiredBy.end() ? it->second : kNone;
            }

            bool Opened(Id a_spell, bool a_reverse, bool a_toRoot)
            {
                return UnlockRules::OpenedByMasteredChild(a_spell, a_reverse, a_toRoot, [&](Id a_id) -> const std::vector<Id>& { return ChildrenOf(a_id); },
                    [&](Id a_id) {
                        ++asked;
                        return mastered.contains(a_id);
                    });
            }
        };
    }

    void Unlock()
    {
        std::printf("reverse unlock (UnlockRules.h)\n");
        {
            MadeUp m;
            m.mastered = { 2 };
            Expect(m.Opened(1, true, false), "a direct child (2) mastered opens 1");
            Expect(!m.Opened(1, false, false) && !m.Opened(1, false, true), "reverseUnlock off: nothing opens, whatever reverseUnlockToRoot");
        }
        {
            MadeUp m;
            m.mastered = { 5 };
            Expect(m.Opened(1, true, false), "a child that lists it as a soft prerequisite (5) opens it too");
        }
        {
            MadeUp m;
            m.mastered = { 4 };
            Expect(!m.Opened(1, true, false), "a great-grandchild (4) mastered: not with direct children only");
            Expect(m.Opened(1, true, true), "... but with reverseUnlockToRoot (4 -> 3 -> 2 -> 1)");
            Expect(m.Opened(3, true, false), "4 opens 3, its direct prerequisite");
        }
        {
            MadeUp m;  // a spell known early is not HoM-mastered (IsSpellMastered false): the predicate says no, nothing opens
            Expect(!m.Opened(1, true, true), "no child mastered (a known-early child is not mastered): 1 stays closed, to the root too");
            Expect(!m.Opened(8, true, true), "a spell no one lists: closed");
        }
        {
            MadeUp m;
            Expect(!m.Opened(6, true, true) && m.asked == 1, Text("a lock loop 6 <-> 7: the walk ends, 7 asked once (%d)", m.asked));
            m.mastered = { 6 };
            Expect(!m.Opened(6, true, true), "6 itself mastered does not open 6 (only spells above it count)");
            Expect(m.Opened(7, true, false), "6 mastered opens 7 (7 is 6's prerequisite in the loop)");
        }
        {
            MadeUp m;
            const auto children = [&](Id a_id) -> const std::vector<Id>& { return m.ChildrenOf(a_id); };
            auto direct = UnlockRules::ChildrenToRead(std::vector<Id>{ 1, 2 }, false, children);
            std::ranges::sort(direct);
            Expect(direct == std::vector<Id>{ 3, 5 }, "ChildrenToRead {1, 2}, direct: 3 and 5 (2 is a start spell, read already)");
            auto all = UnlockRules::ChildrenToRead(std::vector<Id>{ 1 }, true, children);
            std::ranges::sort(all);
            Expect(all == std::vector<Id>{ 2, 3, 4, 5 }, "ChildrenToRead {1}, to the root: 2, 3, 4, 5, each once");
            Expect(UnlockRules::ChildrenToRead(std::vector<Id>{ 6 }, true, children) == std::vector<Id>{ 7 }, "the lock loop: 7 once, 6 not again");
        }
    }
}
