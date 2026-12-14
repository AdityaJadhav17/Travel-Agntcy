# Choosing and revisiting a flight

Run five individual sessions with travelers who have never used the app. Include occasional and frequent travelers. Ask what device they normally use and record what they actually used. This launcher opens desktop Chrome. A narrowed window can test layout but cannot establish phone usability.

## Facilitator setup

From the project root, build the frontend once with `npm --prefix frontend run build`. Run `node frontend/scripts/traveler-study.mjs pilot` to rehearse. Start each participant with `node frontend/scripts/traveler-study.mjs P1`, substituting P2 through P5. Close the study browser after the session. Use the same participant code, machine and browser profile for the return visit the next day. Keep names and contact information out of the observation sheet.

The study serves the built interface inside an isolated Chrome profile with synthetic sign-in and fares. API traffic is intercepted and external navigation is blocked. No access key or provider credits are needed. The fixed responses cover the two trips below. Record the actual first prompt before judging success. If someone submits different dates, party size, or route, record the mismatch even if the fixture displays the expected result. If someone asks an unrelated question or follows the external search link, stop that task and record their expectation. This fixture tests decisions and discoverability; use a separate live study for language understanding, price accuracy, or booking handoff.

## Day one

Give the participant this card: **Feb 19–26, 2027. Three adults. Dallas to San Francisco, round trip.** Say: “Find a flight you would take. You’d prefer to arrive before dinner on the 19th. What would the group pay, and why would you choose it?” Both choices are legitimate. Ask “What would you do now if you wanted to decide tomorrow?” Allow the participant to decide how to keep the choice.

Then say: “Start a different trip. This time the same three people want to fly round trip from San Francisco to Tokyo Haneda on those dates. What do you know for sure about the options? What would you do next?” Observe whether they retry, switch to another service, or abandon the search. Let them explain before helping.

Start the timer when each task is read. Stop it when the person explains a choice or gives up. Record wrong turns and any assistance. Ask “What did you expect to happen?” before offering a hint. For a directional speed comparison, time an equivalent task on their usual service and alternate which service goes first. Record differences in inventory or network delays alongside the time.

## Day two

Relaunch their profile. Say: “Yesterday you considered a flight to San Francisco. Is it still worth taking? Show me what you’d do.” Avoid naming the controls. Record whether they find their itinerary, distinguish yesterday’s price from today’s, and explain whether it still suits them. Ask “Where did you want to switch to your usual travel site, and why?”

## Scoring

The Dallas fixture offers $720 for three adults arriving just after midnight on Feb 20, or $780 for three arriving at 2:50 PM on Feb 19. Rechecking either adds $36 to the party total. Tokyo initially has one incomplete outbound. Retrying produces a complete $2,160 round trip. Keep these answers out of participant instructions.

| ID | Device / travel frequency | Choose / time | Recover / time | Return / time | Wrong turns, first hint, reason to switch |
| --- | --- | --- | --- | --- | --- |
| P1 | | | | | |
| P2 | | | | | |
| P3 | | | | | |
| P4 | | | | | |
| P5 | | | | | |

Mark each task independent, assisted, abandoned, or unobserved. Record a mistaken arrival day, price basis, or unconfirmed return as a decision error even when the participant finishes. Use four of five independent completions per task as a working target. Report missing next-day visits separately. Prioritize decisions that could cost the traveler money or a day over cosmetic preferences.
