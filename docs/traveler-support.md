# Traveler and room constraints

## Planning with search results

Choose **Compare** to see two or three priced flight options side by side.
The panel starts with the first two complete quotes from the original search.
Use the checkboxes to swap options. On narrow screens, scroll across to see
the third flight. **Save option** keeps a quote with the trip. Check its
current fare before booking.

Use **Sort stays** to order hotels by full-stay price, overall rating or
location rating. **Max stay (USD)** applies to the full stay. Setting a limit
hides properties that only have a nightly price. **Clear limit** restores
all stays. Sorting and filtering use the existing results.

Open **Timeline** to preview flights and hotel dates together. Pick a flight
or hotel and assign activities to dates within the trip. If the flight arrives
after the check-in date, confirm that the property will hold the room.
The preview doesn't update the quoted trip or book anything. You can close
and reopen it while viewing the same result. Switching trips or reloading
clears preview edits.

Under **Edit trip**, choose **Change dates** to move the dates together by
one day at a time or enter new dates directly. Review any separately saved
hotel dates. Add a USD budget here or choose **Set budget** to update just
the budget. The limit covers the party's quoted airfare, full hotel stay, or
both, depending on the search. **Search with changes** sends the request.

## Nearby arrival airports

After a priced flight or trip result, choose **Compare nearby arrival airports**
or ask for cheaper flights to nearby airports. The requested destination remains
the reference point; the app searches up to six other scheduled-service airports
within 200 straight-line miles and in the same country. Only actual complete USD
flight quotes for your dates and traveler counts are compared. The requested
airport is searched again so airfare differences use current quotes.

If routing is available, results show approximate driving miles and time from
each alternative airport to the destination city. If routing is unavailable,
results show straight-line miles to the originally requested airport, explicitly
labeled as such. Neither measure is a promise about your exact hotel or final
ground route. Ground-transfer fare, rental car, tolls and other costs are not
priced, so a lower airfare does not establish a cheaper total journey. Confirm
route availability and all prices before booking. Airport candidates come from
the [OurAirports snapshot](../data/README.md), which can be incomplete or stale.

US7 adds `adults`, `children`, `children_ages` and `rooms` to the persisted trip.
A new trip defaults explicitly to one adult, no children, and one room. The
assistant preserves these values during destination/date corrections and displays
the selection alongside results and budget assessments. Removing children clears
their ages; an invalid extraction preserves the previous trip.

The app accepts up to nine travelers, with at least one adult aged 18 or older.
Children's ages are whole years at travel time, from 0 through 17. Missing or
inconsistent ages prompt clarification before any provider request. Counts and
ages are validated in the supervisor and again at the provider boundary.

Flight searches map ages 2–11 to child passengers and 12–17 to adult fares, while
retaining the original ages for hotel occupancy. The outbound and selected return
search both receive the same passenger counts. Infant flight seating is not yet
supported, so the assistant discloses that limitation and offers hotel-only search.
Hotel searches receive adults, children, and each child's age; ages below one are
sent as one, following the provider's documented convention.

The requested `rooms` value describes party occupancy and the provider's room
count support. It is not evidence that a quote is private. A private-room request
is tracked separately and is considered matched only when normalized
provider-supported room evidence identifies a private room. A hotel/property
label alone does not prove room privacy. Known hostels can be excluded when the
user asked for hotels only; a broad accommodation request can allow hostels.
Missing or conflicting property/room details remain unknown or contradicted and
are shown with that status rather than being described as private. When no
confirmed result meets a requirement, the assistant explains the limitation
instead of silently substituting shared accommodation.

Hotel check-in and check-out dates are persisted independently from flight
departure and return dates. A next-day arrival at a prior-night booking is
provisional unless evidence confirms late-arrival handling or reservation
retention. Arrival before check-in may mean waiting; arrival at or after checkout
cannot be represented as a usable stay. The card shows the hotel dates and any
timing confirmation notice separately from the flight itinerary.

The documented hotel API has no room-count parameter. Multiple requested rooms
remain saved, but hotel/full-trip search pauses with an explicit limitation and
offers one room or flights only. It never multiplies a single-room quote to invent
a multi-room total. Unsupported room counts do not block a flight-only search.

A2A messages carry a validated JSON party alongside the existing route/date fields.
Legacy requests without it use the explicit default. Returned quotes carry the
searched party, and the supervisor rejects results whose party metadata differs.
Provider-returned flight fares and full-stay hotel totals are used directly;
the app does not multiply them again by passenger or room count. Final occupancy,
availability and prices still need confirmation with the booking provider.

## Verification

- 109 backend tests pass, including 23 traveler regressions covering count/age
  validation, missing ages, unsupported combinations, A2A propagation, selected
  return requests, quote totals and wrong-party rejection.
- Coverage includes the new traveler module; the combined branch-inclusive
  coverage is 97.73%, above the existing 90% gate.
- Frontend lint, formatting, TypeScript and production build pass.
- The CI process-restart probe preserves adult/child counts, ages, room count and
  the route, then applies a destination correction after restart.
- All 14 browser tests pass across Chromium and Firefox. The family journey uses
  real API, SQLite, A2A/NATS and agent services.
  Only model/provider responses are fixtures. It verifies age/room clarification,
  reload, destination correction, isolation and price changes on traveler removal.
- The opt-in `scripts/conversation_smoke_test.py --party` passed with the configured
  model using a temporary conversation, without a priced provider search.

Provider references: [SerpAPI Flights](https://serpapi.com/google-flights-api),
[SerpAPI Hotels](https://serpapi.com/google-hotels-api),
[Google's passenger selector](https://www.google.com.sg/travel/explore),
[Google's multiple-passenger pricing](https://travel.googleblog.com/2013/01/now-you-can-use-flight-search-to-plan.html).
