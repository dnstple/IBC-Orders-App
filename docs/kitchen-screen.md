# Cakes on the kitchen screen

Every cake in an online order goes on the Fitzrovia kitchen screen (Square KDS).

| Order | When it shows | What it says |
|---|---|---|
| To post | 7am on posting day. Ordered that morning before the 10am cut-off: within 5 minutes | "IBC orders" ticket, line starts DELIVERY |
| Pickup or same-day courier, ordered the day before or overnight | 7am, on the same ticket | PICKUP 2pm / COURIER 3:30pm |
| Pickup or courier, ordered two or more days ahead, or after 7am for later that day | 2 hours before (straight away if there's less than that, never before 7am) | Its own "Ready by 2pm" ticket |
| Pickup for today with no time | 7am | PICKUP today, no time given |

- What counts as a cake: `isCake` in `src/lib/kitchen-ticket.ts`. Whole cakes and slices; not topping pots or panettone.
- It runs with the five-minute reminders timer (`src/lib/kitchen-ticket-run.ts`). Each order is told to the kitchen once (`kitchen_tickets` table). An order cancelled, changed or moved after that isn't sent again: someone has to tell the kitchen.
- If Square fails, the same ticket is retried under the same id, so it can't show twice. From 8am staff also get one notification.
- After 10:45pm the £0 orders are closed in Square.

To switch on: run migrations `0013` and `0014`, add `SQUARE_ACCESS_TOKEN` in Vercel (the production token of a separate Square app; these tokens always have full account access, so mark it Sensitive. Limited permissions would need OAuth), redeploy, then tick Settings > Kitchen screen.
