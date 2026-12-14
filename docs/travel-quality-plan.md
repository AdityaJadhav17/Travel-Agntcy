# Travel app quality plan

1. **Make trip edits usable on short screens.** Separate editing from the saved flight panel on phones. Keep submit, cancel and keyboard dismissal available at 320×568, 375×667 and 667×375. Preserve the result position and draft.
2. **Improve comparison and onboarding.** Show the fare and its coverage early, preserve overnight labels, fix saved text and distinguish editable examples from immediate actions. Check both themes.
3. **Improve navigation.** Give the workspace a main landmark, order the headings, and distinguish recent trips by route, date and trip details. Verify keyboard focus and run automated accessibility checks.
4. **Simplify the implementation.** Remove disconnected modules and imports, retire the unused composer path, preserve stored trip history and framework signatures, and defer the diagnostic graph. Compare the initial JS transfer with the 240.99 kB gzip baseline.
5. **Verify.** Run lint, formatting, type checks, the production build, local browser tests, the traveler rehearsal and Python checks. Capture regression cases for simultaneous panel use and short screens. Distinguish simulated search results from live provider validation.

## Results

- Compact layouts now use separate native dialogs for saved itineraries and trip edits. The regression test covers dates, eight child age fields, focus return and draft retention at four sizes including 844×390. A completed turn is persisted before the browser paints it to prevent reload races.
- The production entry script went from 240.99 to 140.92 kB gzip. The 97.32 kB graph script loads when the traveler requests diagnostics.
- The static import scan found no disconnected TypeScript modules or unused direct runtime dependencies after cleanup. The scan follows the app entry point, dynamic imports and CSS plugins. The obsolete chat_messages key is left untouched. Active history uses travel_chat_history.
- Frontend lint, formatting, types and build passed. Ruff passed, including a separate unused import and local variable check covering integration tests. The default Python suite passed 286 tests with two dependency deprecation warnings.
- A local production build served with fixture responses passed 70 selected Playwright cases each on Chrome and Windows WebKit. The pilot covered save, switch, retry, reload and recheck. Automated accessibility checks reported no violations on the sampled home, results, saved itinerary and editor views.

## Planner redesign

The planner uses a locally drawn alpine postage stamp, a serif title and editable examples. The desktop input comes first in the tab order. On phones the input stays near the bottom to keep Send and Stop aligned. Flight prices and save controls share a column on wide screens. Narrow cards put the price above the schedule.

After the redesign, the initial JavaScript was 142.88 kB gzip. All 71 selected tests passed on each of Chrome and Windows WebKit with simulated responses. The new viewport test checks the input, send button and last example at five screen sizes. Reduced-motion checks cover the progress indicator.

## Remaining release checks

Exercise the full integration stack with live providers and measure latency. Check real phone keyboards, screen readers and Firefox. The local fixture runs do not cover these. Preserve framework callback signatures and review external callers before retiring public Python entry points.
