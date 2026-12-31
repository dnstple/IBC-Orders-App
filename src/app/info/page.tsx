import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/**
 * Staff help, opened from the QR label in the delivery room. PUBLIC: anyone
 * can read this page, so never put logins, customer details or anything
 * private on it. Button names must match the app.
 */
export const metadata: Metadata = {
  title: 'How to post an order',
  description: 'Simple steps for posting an online order.',
  robots: { index: false, follow: false },
};

const Btn = ({ children }: { children: ReactNode }) => (
  <span className="mx-0.5 inline-block rounded-md bg-cocoa-700 px-2 py-0.5 text-[15px] font-semibold leading-snug text-white">{children}</span>
);

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="mt-3 flex rounded-2xl border border-cocoa-100 bg-white p-4">
      <span aria-hidden className="mr-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cocoa-700 text-xl font-bold text-white">{n}</span>
      <div className="min-w-0 flex-1">
        <h2 className="text-xl font-semibold text-cocoa-900">{title}</h2>
        <div className="mt-1 space-y-2 text-[17px] leading-relaxed text-stone-700">{children}</div>
      </div>
    </li>
  );
}

function Help({ q, children }: { q: string; children: ReactNode }) {
  return (
    <div className="border-t border-stone-100 py-3 first:border-t-0">
      <h3 className="text-[17px] font-semibold text-cocoa-900">{q}</h3>
      <p className="mt-0.5 text-[17px] leading-relaxed text-stone-700">{children}</p>
    </div>
  );
}

export default function InfoPage() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-xl px-4 pb-12 pt-6">
      <p className="text-sm font-semibold text-cocoa-500">Italian Bear Chocolate</p>
      <h1 className="mt-1 text-3xl font-bold text-cocoa-900">How to post an order</h1>
      <p className="mt-2 text-[17px] leading-relaxed text-stone-700">
        Six steps. The app shows you what to do next on every screen.
      </p>
      <a href="/login" className="mt-4 block rounded-xl bg-cocoa-700 px-5 py-4 text-center text-lg font-semibold text-white">
        Log in to the orders app
      </a>

      <div className="mt-5 rounded-2xl bg-amber-50 p-4 text-[17px] leading-relaxed text-amber-900 ring-1 ring-amber-200">
        <b>Order slips print by themselves from 7am</b>, Monday to Saturday (not bank holidays). Collect them from the label printer.
        Orders placed before 10am go out the same day.
      </div>

      <ol className="mt-2">
        <Step n={1} title="Find the order">
          <p>Tap <Btn>Deliveries</Btn> and open the first order under <b>Post today</b>. Do anything marked <b>Overdue</b> first.</p>
        </Step>
        <Step n={2} title="Pack it">
          <p>Tap <Btn>Prepare order &amp; print shipping label</Btn></p>
          <p>The app shows one item at a time. Put it in the box, then tap <Btn>✓ In the box — next</Btn></p>
          <p>At the end, check the list and tap <Btn>Confirm packed — next: label →</Btn></p>
        </Step>
        <Step n={3} title="Put the order slip in the box">
          <p>Find the slip with the same order number. Put it <b>inside</b>, on top. Then close and tape the box.</p>
          <p>No slip? Print it from this screen.</p>
        </Step>
        <Step n={4} title="Choose the box and weigh it">
          <p>Tap the box you used. Put the closed box on the scales and type the weight in <b>grams</b>.</p>
          <p>1.25 kg = 1250 grams.</p>
        </Step>
        <Step n={5} title="Buy the label">
          <p>Check the details, then tap <Btn>Buy label</Btn> <b>once</b>. This pays for the postage.</p>
        </Step>
        <Step n={6} title="Print it and stick it on">
          <p>Tap <Btn>Print label at the shop</Btn> and stick it flat on <b>top</b> of the box.</p>
          <p>Tap <Btn>✓ Done — label is on the box</Btn></p>
        </Step>
      </ol>

      <h2 className="mt-8 text-2xl font-bold text-cocoa-900">Stuck?</h2>
      <div className="mt-3 rounded-2xl border border-cocoa-100 bg-white px-4 py-1">
        <Help q="Nothing prints">
          Check the label printer is on and has labels in it. Check the Mac next to it is on and logged in. Then press print again.
        </Help>
        <Help q="I need to print a label again">
          Open the order and tap <Btn>Print shipping label again</Btn> It&apos;s the same label, so you won&apos;t pay twice.
        </Help>
        <Help q="The app doesn't know if the label was bought">
          Stop. <b>Don&apos;t buy another one.</b> Ask a manager.
        </Help>
        <Help q="There's a red or yellow allergen warning">
          Stop. Tell a manager <b>before</b> the box goes out.
        </Help>
        <Help q="The app says to check the weight">
          Weigh the box again and type exactly what the scales say, in grams.
        </Help>
        <Help q="It's a same-day courier order">
          It doesn&apos;t need a Royal Mail label. Pack it, then ask a manager about the courier.
        </Help>
        <Help q="We're running low on boxes, tape or labels">
          Tap <Btn>Supplies</Btn> in the app and say what&apos;s needed.
        </Help>
        <Help q="I can't log in">Ask a manager.</Help>
      </div>
    </main>
  );
}
