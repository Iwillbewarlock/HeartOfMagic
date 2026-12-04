# Magelight host for the HoM panel - plan v2 (2026-11-21, after the Codex design review)

Review: Codex task-mwphtoxl-nqyu98 (14 findings). Checked against the Magelight clone (0cbe86a):
1 (RequestUIMode only queues; Entered/Refused/Busy), 2 (CancelUIModeRequest before ReleaseUIMode, 1.1.0),
3 (pageThread: plain views load only at the first in-game frame; SetViewMainMenu 1.7.1),
4 (UI mode ends keyboard events for later sinks: Magelight.cpp 12142-12148), 5 (PostGameTask, not SKSE AddTask,
from listener callbacks) all hold. 6-14 not refuted; 8 says no listener touches RE:: before deferring.

User decisions (2026-11-20): both hosts -> panel setting chooses, default PrismaUI; reclassify first (done).
Ships after 1.10.0 (target 1.11.0).

## Design

1. PanelHost (one interface, two implementations), shaped by the panel's life, not by PrismaUI's calls:
   create view, request open (pause), close, InvokeJS, InteropCall, register JS listener, post to game thread,
   has view. PrismaHost = today's calls. MagelightHost = RequestApi4 + RegisterMod("HeartOfMagic"),
   CreateViewEx full screen (Layer Panel, absolute index.html path), raw onEvent.
2. Open state: closed / opening / open / closing (pure header, offline tests). Magelight: RequestUIMode
   (pause flag from the setting) -> opening; UIModeEntered -> open, then today's onPanelShowing + MenuOpened
   ModEvent; UIModeRefused or Busy -> closed (log); UIModeExited -> HidePanel's clean-up. Close while opening:
   CancelUIModeRequest, then ReleaseUIMode. Reopen while closing: kUIModeFlagReclaim (gated on host version).
   PrismaHost: opening -> open at once (today's behaviour).
3. Main menu: SetViewMainMenu(view, true) when the capability is there, so the main-menu auto build still starts;
   without it (VR, pageThread off) the auto build waits for the first in-game frame - logged, documented.
4. Hotkey: on Magelight, BindHotkey(view, the panel key, toggle) and re-bind when the key changes; keep the
   Risa ownership check. Escape: SetEscapeCapture(view, true) + the page's own keydown; the onNativeEscape
   fallback is off on Magelight (IME, review 10).
5. Threads: listener bodies stay as they are (they copy and parse, then defer). AddTaskToGameThread sends
   through the host's poster: PostGameTask on Magelight, SKSE AddTask on PrismaUI. No outer trampoline
   (review 9: the tree parse stays off the game thread, the graft stamp is read at entry).
6. Every m_prismaUI early return (UIManagerTree 315, UIManagerConfig 438, UIManagerScanner 410, UIManagerIO 262,
   UIManagerNotify 17, ViewReady 345) becomes the host-neutral check.
7. Console: Magelight ConsoleMessage -> today's OnConsoleMessage policy (level 0/1/2 mapped).
8. Reload: each DOM ready re-runs the ready flow; if the panel is open, onPanelShowing again (review 11).
9. Choice: config ui.host = "prismaui" | "magelight", read at kDataLoaded before the view exists; a change applies
   after a restart (the panel row says so). Chosen host missing -> the other one, logged. One host -> that one.
10. Packaging: fomod/docs "PrismaUI or Magelight UI"; MagelightUI_API.h vendored (MIT) with the notice in
    THIRD-PARTY-NOTICES and the README credits.
11. Not in v2: user_locale.js vs localStorage order (review 12, cosmetic), typed bridge, AddPageRoot (not needed:
    the page's own folder is allowed).

## Changes after the advisor check (2026-11-21)

- Item 5 narrowed: AddTaskToGameThread has callers all over the plugin (casts, Papyrus, librarian, 25 files).
  As built: a thread_local poster (ThreadUtils.h t_gameTaskPoster) set only for the length of a Magelight listener
  call (PosterScope, the previous value put back), so only the listeners' posts use PostGameTask.
- Review round 1 (reviewer agent, 2026-11-21): DOM ready announces only when open (not opening); a close after the
  entry ran lets that UIModeEntered go (g_dropNextEntered); an older session's Exited does not drop a waiting open;
  a late refusal does not hide an open panel; HUD only for Busy; unchanged key binding kept; the saved key and pause
  read before the view; a host that cannot make the view gives way to the other; off-game-thread callers logged.
  Known limit kept: an entry confirmed before the page's DOM ready gives onPanelShowing twice (a repeated refresh).
  Busy on the panel key itself cannot show the HUD (Magelight swallows other pages' keys while one holds the screen).
- Item 4: kHotkeyActionToggleUIMode(Paused) makes the HOST enter UI mode, so the open state accepts UIModeEntered
  from closed (an open HoM did not request). On Magelight HoM's own input sink ignores the panel key whatever the
  sink order (no double toggle). BindHotkey is process-wide per scancode: Busy at bind or re-bind -> HUD line and
  the log name the key.
- Item 2: the open state is driven from the input thread, the game thread (Entered/Exited/Refused) and the page
  thread (DOM ready, console): one mutex, every transition logged; the offline check has a cross-thread case.
- Busy is live on this install (SkyrimNet holds Magelight UI mode): F8 then shows a HUD line ("another window
  holds the screen") instead of doing nothing.
- Hidden-page release: Magelight's memory guard can release the closed panel's page; HoM pushes state while
  closed (updateSpellState). Each DOM ready / ViewReloaded re-runs the ready flow, and what InteropCall does to a
  released view (queued or dropped) is checked in MagelightUI before coding.
- Minimum host: Magelight 1.7.1 (SetViewMainMenu; CancelUIModeRequest 1.1.0, PostGameTask 0.30.1 are older).
  Below it: PrismaUI if installed, else the panel is off with a log line and a HUD line.
- Prisma host keeps today's calls (Show/Focus off the main thread included); moving them is the separate
  1.10.1 question (SR Prisma freeze), not part of this change.
- Another Magelight consumer exists in D:/DEV/lifecast-kr/plugin-skse (extern/MagelightUI): read it first.
- Branch: feature/magelight-host off speckit-perf (speckit-perf stays = v1.10.0).

## Files (order)

1. include/uimanager/PanelOpenState.h (pure) + tools/panel-open-state-check.cpp (normal, edge, failure cases)
2. include/uimanager/PanelHost.h, src/uimanager/PanelHostPrisma.cpp, src/uimanager/PanelHostMagelight.cpp,
   plugins/MagelightUI_API.h (vendored), CMake
3. UIManager.h, UIManagerCore.cpp (init, show/hide, listeners), UIManagerNotify.cpp, the five early returns,
   ThreadUtils.h (poster)
4. Main.cpp (host choice at kDataLoaded, input path per host)
5. Panel: settings row "Panel host" (13 languages, Neon final review), script.js native-Escape gate
6. Docs, fomod, CHANGELOG, THIRD-PARTY-NOTICES
7. Reviews: reviewer agent + Codex review, second round on what changed

## Checks

Offline: the state check tool (normal, edge, failure, cross-thread), librarian-test, panel tests, a build.
In-game self-test (log PASS/FAIL, Claude judges): open, close, refused/Busy, cancel while opening, reclaim,
main-menu load of the view, console line reaching SpellLearning.log, ready flow after a reload.
Left to the user's eyes (cannot be automated: how it looks and feels): press F8 on each host and look that the
panel opens and closes; Escape closes a selection first, then the panel.
