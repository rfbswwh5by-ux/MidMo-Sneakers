import { Link } from "@tanstack/react-router";
import { BookOpen, ChevronDown } from "lucide-react";
import { useAccess } from "@/lib/access";
import { cn } from "@/lib/utils";

// Short, plain-English guide to the whole app. Each section is a tap-to-open card.
const SECTIONS = [
  {
    id: "start",
    title: "1. Start here (30 seconds)",
    steps: [
      "Home shows what's in stock, what's low, and today's meetups.",
      "The + button (bottom right on phones) starts a new meetup, a sale, or a delivery.",
      "Stock (Inventory) is where every item, color and size lives.",
      "Prep is your packing list for today's meetups.",
      "Meetups is your calendar of buyers coming to meet.",
      "Nothing here needs tech skills. Tap around — you can't break anything by looking.",
    ],
  },
  {
    id: "home",
    title: "2. Home & the quick + button",
    steps: [
      "Home is your daily snapshot: stock counts, low sizes, recent sales.",
      "Tap the search icon (or Ctrl/Cmd + K) to find any item, buyer or meetup fast.",
      "The + button gives you New meetup, Record sale and Receive delivery in one tap.",
      "Getting started is a short checklist for setting up a new shop. Hide it when you're done.",
    ],
    owner: ["Today's recap (Owner only) sums up today's money, payments and meetups, with a Copy recap text button."],
  },
  {
    id: "stock",
    title: "3. Adding & managing stock",
    steps: [
      "Add: tap Add on Inventory. Type the name, brand, color, sizes and how many you have.",
      "Add a new color: on Add product, turn on \"Add a new color to an existing style?\" to copy an item you already have.",
      "Manage style: tap any item to see all its colors and sizes. Use + / − to change counts, or type a number.",
      "Target per size: on Manage style, set \"Target\" for a size (like \"keep 2\"). The Order list sheet then fills in how many to order.",
      "Bulk select (Owner): tap Select, tick items, then use the bar at the bottom to delete several at once.",
      "Scan: tap Scan to use the camera or type a SKU and jump straight to that item.",
      "Scan while adding: on Add product (a new style or a new color of an existing style), tap Scan barcode next to SKU. The scanned code fills in the SKU. If that barcode is already in your inventory, you'll see which item it is and can tap Open & restock existing item instead of adding a duplicate.",
      "Missing price: tap the Missing price filter, then Price missing to go through unpriced items one by one. Press Enter to save and go to the next.",
    ],
    owner: ["Recently deleted (Owner only): deleted items wait 7 days in Settings → Recently deleted. Tap Restore to bring one back."],
  },
  {
    id: "delivery",
    title: "4. Receiving deliveries",
    steps: [
      "Open Receive delivery (under More on phones).",
      "Search, or tap Scan barcode and point the camera (or take a photo of the label). The scanned item opens so you can add stock right away.",
      "Type how many of each size arrived, or use + / −.",
      "Tap Save delivery once for the whole box.",
      "Made a mistake? Use Undo on the message that pops up.",
    ],
  },
  {
    id: "sheets",
    title: "5. Spreadsheets & photos",
    steps: [
      "Download your current inventory as Excel (.xlsx) or .csv from Import stock or Settings → Backup.",
      "Edit counts and prices in Excel, then upload the same file back. You'll see a preview before anything changes.",
      "Photos: paste an image link, or put the picture right inside the Excel cell, then upload.",
      "Order list: on Inventory → Order list, download the restock sheet. Fill in the yellow \"Qty to Order\" column (targets fill it in for you).",
    ],
  },
  {
    id: "meetups",
    title: "6. Scheduling meetups",
    steps: [
      "Tap New meetup. Type the buyer's name — if they've bought before, you'll see their past orders and usual sizes.",
      "Add items: type a few letters like \"black L\" and tap Add in Quick add.",
      "Pick the date, time, spot and payment method, then save.",
      "After saving, use Copy meetup text to paste a ready message to the buyer, or Add to Calendar for a phone reminder.",
      "On each meetup: Text, Call, Directions and Add to Calendar are one tap away.",
      "Need to move it? Tap Reschedule. Switch to Calendar view to see the whole month.",
    ],
  },
  {
    id: "prep",
    title: "7. Today's Prep",
    steps: [
      "Prep lists everything to pull for today's meetups.",
      "Tap each line as you grab it. Grabbed items move down to \"Grabbed & ready\".",
      "When it's all packed, tap \"Everything's in the bag?\".",
      "Each meetup card on Prep has Text, Call, Directions, Add to Calendar and Complete sale.",
      "When the buyer pays, tap Complete sale right there — it records the sale and finishes the meetup.",
    ],
  },
  {
    id: "sales",
    title: "8. Sales & returns",
    steps: [
      "Tap Record sale, pick the items, buyer and payment, then save. Stock goes down automatically.",
      "If a price is $0 or below cost, you'll see a warning before saving.",
      "Search a buyer's name to see their repeat-buyer card.",
      "Filter by date, payment or paid/pending. If a filter hides everything, tap Reset filters.",
      "Download the list with the download icon.",
    ],
    owner: ["Only the Owner can reverse (undo) or delete a sale."],
  },
  {
    id: "reports",
    title: "9. Reports & end-of-day recap",
    ownerOnly: true,
    owner: [
      "Reports shows revenue, profit and best sellers over time.",
      "Today's recap (on Home) shows today's sales by payment type (Cash, Cash App, Zelle…), profit, meetups done, missed or canceled, and what needs restocking.",
      "Tap Copy recap text to paste the summary anywhere.",
    ],
  },
  {
    id: "settings",
    title: "10. Settings, security & sharing",
    steps: [
      "The app always asks for the password when it's closed and reopened.",
      "Change your own password in Settings.",
    ],
    owner: [
      "Owner only: choose how fast it locks when you switch apps (15 sec, 1 min, 5 min, or only when closed).",
      "Owner only: add or remove a helper (Partner), or transfer ownership.",
      "Owner only: download backups anytime.",
    ],
  },
  {
    id: "homescreen",
    title: "11. Add to iPhone Home Screen",
    steps: [
      "Open the app in Safari.",
      "Tap the Share button (square with an arrow).",
      "Tap \"Add to Home Screen\", then Add. It now opens like a normal app.",
    ],
  },
];

const WHO = [
  ["See stock, Prep, meetups and sales", true, true],
  ["Add items, receive deliveries, record sales", true, true],
  ["See costs and profit", true, false],
  ["Reports and Today's recap", true, false],
  ["Reverse or delete sales, delete items", true, false],
  ["Team / staff list", true, false],
  ["Backups and Recently deleted", true, false],
];

function Steps({ items }) {
  return (
    <ul className="space-y-1.5">
      {items.map((s) => (
        <li key={s} className="flex gap-2 text-sm leading-relaxed">
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
          <span className="min-w-0 break-words">{s}</span>
        </li>
      ))}
    </ul>
  );
}

export default function HowToUseGuide() {
  const { profile } = useAccess();
  const isOwner = Boolean(profile?.isOwner);

  return (
    <div className="min-w-0" data-testid="how-to-use-guide">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <BookOpen className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight">How to use</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">A short, plain-English guide to the whole app. Tap a section to open it.</p>
        </div>
      </div>

      {!isOwner && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900" data-testid="guide-partner-banner">
          Partner view: you can see everything you need for stock, prep, meetups and sales. Sections marked \"Owner only\" are locked for Partners.
        </p>
      )}

      <div className="space-y-2">
        {SECTIONS.map((sec, i) => {
          const locked = sec.ownerOnly && !isOwner;
          return (
            <details key={sec.id} open={i === 0} className="group rounded-2xl border border-border bg-white" data-testid={"guide-" + sec.id}>
              <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1 break-words">{sec.title}</span>
                {sec.ownerOnly && (
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">Owner only</span>
                )}
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
              </summary>
              <div className="border-t border-border px-4 py-3">
                {locked ? (
                  <p className="text-sm text-muted-foreground">This part is for the Owner only.</p>
                ) : (
                  <>
                    {sec.steps && <Steps items={sec.steps} />}
                    {sec.owner && isOwner && (
                      <div className={cn(sec.steps && "mt-2")}>
                        <Steps items={sec.owner} />
                      </div>
                    )}
                    {sec.owner && !isOwner && !sec.ownerOnly && (
                      <p className="mt-2 text-xs text-muted-foreground">Some options here are Owner only.</p>
                    )}
                  </>
                )}
              </div>
            </details>
          );
        })}

        <details className="group rounded-2xl border border-border bg-white" data-testid="guide-who">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">12. Who can see what?</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
          </summary>
          <div className="border-t border-border px-3 py-3">
            <table className="w-full table-fixed text-xs">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="w-[60%] px-1 py-1.5 font-semibold">Can they…</th>
                  <th className="px-1 py-1.5 text-center font-semibold">Owner</th>
                  <th className="px-1 py-1.5 text-center font-semibold">Partner</th>
                </tr>
              </thead>
              <tbody>
                {WHO.map(([label, owner, partner]) => (
                  <tr key={label} className="border-t border-border">
                    <td className="break-words px-1 py-2">{label}</td>
                    <td className="px-1 py-2 text-center font-bold text-emerald-700">{owner ? "Yes" : "No"}</td>
                    <td className={cn("px-1 py-2 text-center font-bold", partner ? "text-emerald-700" : "text-muted-foreground")}>{partner ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        <Link to="/settings" className="font-semibold text-primary">Back to Settings</Link>
      </p>
    </div>
  );
}
