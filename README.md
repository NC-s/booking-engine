# Sunroom · Booking Engine

[Try the booking conflict](https://nc-s.github.io/booking-engine/?lang=en#conflict) · [繁中示範](https://nc-s.github.io/booking-engine/?lang=zh-Hant#conflict) · [Watch the walkthrough](https://nc-s.github.io/booking-engine/film.html) · [Explore the data model](https://nc-s.github.io/booking-engine/#schema)

**One slot, three guests, one confirmation.** Resend the winning request, cancel the booking as a staff member and give the next guest 60 seconds to accept.

[Booking rules](engine.js) · [Transaction tests](transactions.test.js) · [Browser checks](browser.cjs) · [Run the suite](#verify-locally)

![The staff calendar and guest view show one booking after three guests request the same time.](docs/conflict.webp)

The studios, guests and bookings are fictional. The calendar always shows 7–27 December 2026 in Hong Kong time so you can repeat the same conflict on any date. This bilingual browser simulation uses an in-memory calendar and resets on reload. No registration, payment or network access is required.

## Try a handover

1. Open [the conflict scenario](https://nc-s.github.io/booking-engine/?lang=en#conflict). Every guest read the same version of the slot. Robin's write changes the version and blocks the other two requests.
2. Select **Resend**. The original receipt comes back. Open **Audit log** to check the slot version, then return to **Conflict test**.
3. Select **Join waitlist · Alex**, then **Staff · Cancel booking** and **Release slot**. Alex gets a 60-second offer. Select **Review** and confirm the time. Both calendars now show Alex.
4. Reset the simulation. Choose eight guests, select **Fail first write** and run the test. Expect one rollback, one confirmation and six rejected requests.

**繁中操作**　開啟[搶位測試](https://nc-s.github.io/booking-engine/?lang=zh-Hant#conflict)，重送原有請求，核對收據。讓 Alex 加入候補，再選「職員取消預約」及「釋出時段」。Alex 可於 60 秒內查看及確認時段。所有人物、分店及預約均為虛構。

## How it works

[The engine](engine.js) owns the booking rules and state. [The controller](main.js) handles button presses, keyboard input, drag-and-drop and timers. [The calendar](calendar.js) renders a guest view and a staff view from the same snapshots. Staff can manage bookings made by extra guests in a race.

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

**Why two identifiers?** Alex and Robin can both send `R001`. The [engine](engine.js) stores the result under the pair `(guest_id, request_key)`. Replaying Alex’s request cannot return Robin’s receipt. Audit events keep the guest and, where applicable, the request key. A rolled-back attempt leaves a log entry without a committed receipt, so the diagram shows an optional association. [Run the regression test](transactions.test.js) to see both guests book and Alex retry.

## Verify locally

Open [index.html](index.html) in a browser or generate one self-contained page with `node build.cjs > sunroom.html`. Either version works offline. The hosted walkthrough and portfolio links open external pages only when selected.

The engine suite uses Node.js built-ins. The full browser suite needs Playwright and Chromium. The reference run used Node.js 24.24.0, Playwright 1.62.1 and Chromium 158.0.8127.0.

Install browser tooling once from this directory. If you already have Chromium, set `CHROME` to its executable path and skip the second command.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
```

Run all checks with one command.

```sh
node verify.cjs
```

| Suite | Reference run | What it checks |
| --- | --- | --- |
| [Bookings](bookings.test.js), [conflicts](race.test.js), [queues](state.test.js) and [transactions](transactions.test.js) | 37 passed | Guest-scoped keys, version checks, saved receipts, exact hold expiry and rollback of a failed move |
| [Offline browser](browser.cjs) | 6 passed | Source and standalone pages, each at 1320, 390 and 320 pixels. Includes bilingual controls, waitlist handover and an eight-guest race |

For engine tests only, run `node --test`. To inspect the generated page independently, run `node browser.cjs sunroom.html`.

## Scope

A single writer processes all attempts in a chosen order. This makes failures repeatable. A live multi-user service would also need database concurrency controls, durable receipts and server-side hold expiry.
