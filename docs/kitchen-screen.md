# Cakes on the kitchen screen

At 7am the app puts one ticket, "IBC deliveries", on the Fitzrovia kitchen screen (Square KDS) with the cakes being posted that day. A cake ordered later but before the 10am cut-off goes on a second ticket. No cakes, no ticket.

- What counts as a cake: `isCake` in `src/lib/kitchen-ticket.ts`. Whole cakes and slices; not topping pots or panettone.
- It runs with the five-minute reminders timer (`src/lib/kitchen-ticket-run.ts`). Each order is told to the kitchen once (`kitchen_tickets` table).
- If Square fails, the same ticket is retried under the same id, so it can't show twice. From 8am staff also get one notification.
- After 7pm the £0 order is closed in Square.

To switch on: run migration `0013_kitchen_tickets.sql`, add `SQUARE_ACCESS_TOKEN` in Vercel (the production token of a separate Square app; these tokens always have full account access, so mark it Sensitive. Limited permissions would need OAuth), redeploy, then tick Settings > Kitchen screen. It is off until then.
