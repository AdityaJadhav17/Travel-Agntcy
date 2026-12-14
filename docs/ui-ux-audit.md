# Travel planner UI/UX review

December 13, 2026 · Expert review of the production frontend with simulated travel data

**Verdict — 8/10.** The planner makes starting a trip easy. Comparing itineraries on a small screen takes more work. The score reflects reviewer judgment, not a measured task success rate.

## What worked

- The illustrated stamp, headline, single input and editable examples give the first screen a clear purpose. At 320 × 568 the last example and Send were visible.
- Desktop results align times, stops and fares. The fare states the party size, and the overnight arrival shows its actual date.
- The rehearsal completed selecting a flight, saving it, switching trips, retrying an incomplete search, reloading and checking the saved fare.
- The date editor fit at 320 × 568. Escape returned focus to the saved itinerary trigger. Automated axe scans found no violations on the sampled screens.

## Findings in priority order

| Priority | Observed behavior | Recommended change and acceptance check |
| --- | --- | --- |
| High | At 844 × 390 after saving a fare, the header, saved strip and composer leave about 110 pixels of results visible. At 360 × 640 the first overnight date is partly obscured until scrolling. | Collapse the saved strip to a single row and reduce the space above the composer on short screens. Verify that the full outbound leg, including the next-day date, is readable together. |
| Medium | In the compact saved strip, tapping the Saved flights count did nothing. Only the itinerary row opened the dialog. | Make the count an explicit control for the saved list, or visually separate it from the tappable row. Verify with one and multiple saved flights. |
| Medium | The recheck showed a $720 quote, then a $756 current fare below two actions. The user had to calculate the difference. Two UTC timestamps made the sequence harder to scan. | Put the two prices together with “Up $36 for 3 travelers” and show quote and recheck times with distinct labels. Place the external search action after this comparison. |
| Low | An empty desktop sidebar uses 280 of 1,280 pixels for New trip and empty history. | Try a collapsed sidebar on first visit and restore the user's choice when they return. Check whether first-time travelers can still find recent trips. |

## Limits

Browser emulation cannot establish real phone keyboard behavior or screen-reader usability. Run the traveler study with human participants and real device keyboards before claiming a usability success rate. The fixture exercise does not measure live provider availability or speed.
