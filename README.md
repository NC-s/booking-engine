# Sunroom · Booking Engine

[Open the guest and staff calendar](https://nc-s.github.io/booking-engine/) · [Watch the original walkthrough](https://nc-s.github.io/booking-engine/film.html)

[Run the conflict test](https://nc-s.github.io/booking-engine/?lang=en#conflict) · [繁中示範](https://nc-s.github.io/booking-engine/?lang=zh-Hant#conflict) · [Explore the data model](https://nc-s.github.io/booking-engine/#schema)

What happens when several people book the same studio at the same time? Sunroom lets you choose the arrival order and follow each request through a shared calendar. The reservations, studios and guests are fictional. The simulation runs entirely in one browser tab and resets on reload.

![Sunroom shows the winning request, two rejected writes and the shared calendar.](docs/conflict.webp)

## Try a failure and a retry

1. Open the conflict test. Three guests have already read the same open slot. One write changes its version. The other two requests are stale.
2. Choose eight guests, select **Fail first write** and run again. The first write rolls back, the second commits and six requests are rejected. Both the old booking and its waiting list survive a failed move.
3. Press **Resend** beside the winning request ID. The request retrieves its original receipt without a second write. **Audit log** shows the version the guest read and the version after each attempt.
4. Join the waitlist as a guest who missed out. Select **Staff · Cancel booking**, then **Release slot**. The guest at the front of the queue gets a 60-second hold. Select **Review** to confirm the new booking. The original receipt stays in the audit log.

## How it works

The [booking engine](./engine.js) runs independently of the [interface](./main.js). Two guest views and the staff calendar share the same in-memory state. Extra participants in a race are simulated guests whose bookings can be managed in the staff calendar.

- **Concurrent drafts.** The simulator takes all snapshots before processing any writes. It serialises the writes in the selected order. This makes contention reproducible without network timing or a database server.
- **Version checks.** A change to the slot increments its version, so a stale request cannot reclaim it even after cancellation. Reset advances the simulation epoch to invalidate outstanding drafts.
- **Transactions.** A savepoint covers slot revisions, reservations, the guest index, holds, queues and their pending notifications. An injected failure restores the savepoint before the next request runs. Copying these small maps keeps rollback easy to inspect. Its cost grows with the calendar size.
- **Idempotency.** A guest ID and request key identify a receipt. The target and original slot snapshots identify the payload. Reusing the key with a different payload fails. A transient rollback leaves the key available for retry.
- **Audit trail.** An event records the actor, time, slot and observed versions. Replaying a receipt records that action even if the booking was later cancelled. Reset clears all events and receipts.

## Conceptual data model

```mermaid
erDiagram
    STUDIO ||--o{ SLOT : offers
    SLOT ||--o| BOOKING : confirms
    SLOT ||--o| HOLD : reserves
    SLOT ||--o{ WAITLIST_ENTRY : queues
    SLOT ||--o{ REQUEST : receives
    SLOT ||--o{ AUDIT_EVENT : records
    REQUEST o|--|{ AUDIT_EVENT : generates
```

A slot is identified by studio, day and hour. A booking and a hold are mutually exclusive. Queue order determines who receives the next offer. A replay adds an audit event against the same request.

## Run the tests

From this directory, use a recent Node.js release with the built-in test runner. No additional packages are required.

```sh
node --test *.test.js
```

[Bookings](./bookings.test.js) · [Conflicts](./race.test.js) · [Holds and queues](./state.test.js) · [Transactions and retries](./transactions.test.js)

## Browser verification

Run `node build.cjs > sunroom.html` to generate a standalone browser page. The script embeds the styles, language switch, calendar, interface and two illustrations. Refresh to reset the fictional data.

For a local check, run `python3 -m http.server 8080 --bind 127.0.0.1` in this directory and visit [the local conflict scenario](http://127.0.0.1:8080/sunroom.html?lang=en#conflict). To exercise the bilingual workflow automatically with Playwright installed, use `node browser.cjs sunroom.html`. Set `CHROME` to a Chromium executable if needed.

The browser check runs at 1320, 390 and 320 pixels. It verifies a replay, waitlist promotion, the replacement booking, the audit trail and an eight-way race with one failed write. The engine suite covers expiry with a controlled clock.
