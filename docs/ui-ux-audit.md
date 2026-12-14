# Travel planner UI/UX review

December 13, 2026 · Expert review of the production frontend with simulated travel data

**Baseline verdict — 8/10.** The planner made starting a trip easy. Comparing itineraries on a small screen took more work. The score reflects reviewer judgment.

## Follow-up after the navigation and recovery changes

- **Navigation.** Travelers can find a trip by request, route or date. The desktop sidebar remembers the user's preference and still opens by default on first visit. The compact saved count opens the full list. At 844 × 390 the results area grew from about 110 to 208 pixels. A fare change from $720 to $756 now shows “Up $36 from your saved fare”.
- **Recovery.** A temporary outage offers retry and edit actions. Rate limits survive reload. Retrying a search preserves a newer draft. A separate retry saves trip history without sending another search. Unreadable history stays untouched and the app warns that new changes are temporary.
- **Maintainability.** Separate hooks own sidebar behavior, history storage and render timing. Both saved-flight layouts use the same list. The regression cases in [navigationRecovery.spec.ts](../frontend/e2e/navigationRecovery.spec.ts) cover trip lookup, retry timing, rejected requests and storage failures.
- **Verification.** All 200 Chromium and Firefox test runs passed. Automated axe scans found no violations in the saved list, fare recheck, date editor, landscape results, failed search or mobile trip drawer.

## Visual design follow-up

The planner adapts [OpenAI's Apps SDK UI guidelines](https://developers.openai.com/apps-sdk/concepts/ui-guidelines/) on consistent card structure and action hierarchy, along with [Apple's principles of familiarity and simplicity](https://developer.apple.com/design/human-interface-guidelines/design-principles). The illustrated stamp remains specific to this app.

- The search field and Send button share a single rounded outline. Pencil icons signal that examples open editable drafts. The examples switch from rows to three columns when the available content width reaches 42rem and the window is tall enough.
- Each flight puts the airline on the left and the party fare on the right. At 360 × 640 the sample flight shows both legs above the composer. At 320 × 568 the next-day arrival fits and the return requires scrolling.
- Checking a saved fare gets the strongest emphasis. Google Flights has an external-link icon. Removing a saved option is visually separate from both.
- [Visual checks](../frontend/e2e/quality.spec.ts) cover the light and dark themes, fare alignment, card overflow and overnight arrival visibility. Review the Linux Chromium reference images when changing the palette or layout.

## Flight comparison follow-up

- The desktop layout separates prices and saving from the schedule. Each leg uses the same type size for departure and arrival. Airport codes appear beside the time labels when supplied by the provider.
- The sample shows a $720 fare and a $780 fare for three adults. The latter shows the $60 difference. Switching to earliest arrival puts the 2:50 PM flight ahead of the 12:50 AM flight that arrives the next day. Returning to search order restores the original ranking.
- Earliest arrival requires dated times at the same destination airport. Shortest outbound requires reported outbound durations. A mix of party and per-traveler prices suppresses fare ranking. [Sorting tests](../frontend/e2e/flightOrders.spec.ts) exercise these cases.

## What worked

- The illustrated stamp, headline, single input and editable examples give the first screen a clear purpose. At 320 × 568 the last example and Send were visible.
- Desktop results align times, stops and fares. The fare states the party size, and the overnight arrival shows its actual date.
- The rehearsal completed selecting a flight, saving it, switching trips, retrying an incomplete search, reloading and checking the saved fare.
- The date editor fit at 320 × 568. Escape returned focus to the saved itinerary trigger. Automated axe scans found no violations on the sampled screens.

## Original findings in priority order

| Priority | Observed behavior | Recommended change and acceptance check |
| --- | --- | --- |
| High | At 844 × 390 after saving a fare, the header, saved strip and composer leave about 110 pixels of results visible. At 360 × 640 the first overnight date is partly obscured until scrolling. | Collapse the saved strip to a single row and reduce the space above the composer on short screens. Verify that the full outbound leg, including the next-day date, is readable together. |
| Medium | In the compact saved strip, tapping the Saved flights count did nothing. Only the itinerary row opened the dialog. | Make the count an explicit control for the saved list, or visually separate it from the tappable row. Verify with one and multiple saved flights. |
| Medium | The recheck showed a $720 quote, then a $756 current fare below two actions. The user had to calculate the difference. Two UTC timestamps made the sequence harder to scan. | Put the two prices together with “Up $36 for 3 travelers” and show quote and recheck times with distinct labels. Place the external search action after this comparison. |
| Low | An empty desktop sidebar uses 280 of 1,280 pixels for New trip and empty history. | Try a collapsed sidebar on first visit and restore the user's choice when they return. Check whether first-time travelers can still find recent trips. |

## Limits

Browser emulation cannot establish real phone keyboard behavior or screen-reader usability. Run the traveler study with human participants and real device keyboards before claiming a usability success rate. The fixture exercise does not measure live provider availability or speed.
