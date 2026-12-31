# Printing at the shop from any device

"Print slip at the shop" on an order prints the packing slip on the Munbyn, through the Mac it is plugged into.
"Print label at the shop" on the shipping label page does the same with the label already bought (`print-label`). It never buys one.

1. `POST /api/orders/[id]/print-slip` builds the slip as a PDF (`src/lib/order-slip-pdf.ts`) and adds a row to `print_jobs`.
2. A small background program on the Mac (`src/lib/mac-print-script.ts`) asks the database for work every 10 seconds, or
   every minute from 22:00 to 07:00. It calls Supabase directly, so it uses none of Vercel's allowance.
3. It prints with the Mac's own `lp` command, then reports printed, stuck or failed. The PDF is wiped at that point.

## Going live
1. Run `supabase/migrations/0009_shop_printing.sql` in the Supabase SQL editor.
2. Deploy. Until step 3 is done the button stays hidden.
3. On the Mac, sign in as an admin: Settings → Shop printer → **Set up the Mac** → Copy. Paste it into Terminal and press Return.
4. Press **Print a test slip**, then try practice order #1123.

## Good to know
- The Mac must be on, logged in and online. The program stops it sleeping when idle; closing a MacBook's lid still will.
- Slips waiting more than 12 hours are cancelled, so old ones don't print when the Mac is switched back on.
- If the printer doesn't respond for a minute, the job is cancelled and staff are told, so a retry can't print two.
- "Printed" means the Mac handed the whole slip to the printer. It can't see a jam or a label that came out blank.
- Labels must already be label-sized (`src/lib/label-pdf-check.ts`). Anything else is refused, not shrunk, so postage always scans.
- Emoji can't be printed: they are left off and staff are warned.
- "Set up again" makes a new key and retires the old one. "Turn off" stops all shop printing.
- On the Mac, everything is in `~/Library/Application Support/IBC Print` (`log.txt` is the log). To remove it, run
  `bash ~/"Library/Application Support/IBC Print/uninstall.sh"`.
- The slip's design lives in `order-slip-layout.ts`. `order-slip-html.ts` (browser) and `order-slip-pdf.ts` (shop Mac) only draw it.
