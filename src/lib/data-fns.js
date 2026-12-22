import { createServerFn } from "@tanstack/react-start";
import { requireAccess } from "@/lib/access-middleware";
import { serviceClient as svc } from "@/lib/entities.server";
import { HOLDS_STOCK, withLiveReserved } from "@/lib/holds";
import { staffProfile } from "@/lib/staff";

// Cost (and anything worked out from it) is financial. Anyone without
// financial access never receives it, whatever the screen would show.
const FINANCIAL_FIELDS = ["cost", "cost_at_sale", "gross_profit", "cost_per_unit", "total_cost"];
export function stripFinancials(record) {
  if (!record || typeof record !== "object") return record;
  const copy = { ...record };
  for (const key of FINANCIAL_FIELDS) delete copy[key];
  return copy;
}
const canSeeMoney = (context) => staffProfile(context?.user).canViewFinancials;

const arr = (res) => (Array.isArray(res) ? res : res?.items ?? []);

export const getInventoryData = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    const client = svc;
    const [products, variants, settings, meetups] = await Promise.all([
      client.entities.Product.list({ sort: "-created_date", limit: 5000 }),
      client.entities.ProductVariant.list({ limit: 20000 }),
      client.entities.Settings.list({ sort: "-created_date", limit: 1 }),
      client.entities.Meetup.filter({ status: { $in: HOLDS_STOCK } }, { limit: 1000 }),
    ]);
    // Reserved comes from the open meetups in this same response, so the badges
    // and the meetup list behind them always agree.
    const openMeetups = arr(meetups);
    const productList = canSeeMoney(context) ? arr(products) : arr(products).map(stripFinancials);
    return {
      products: productList,
      variants: withLiveReserved(arr(variants), openMeetups),
      settings: arr(settings)[0] ?? null,
      meetups: openMeetups,
    };
  });

export const getSalesData = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    const sales = arr(await svc.entities.Sale.list({ sort: "-sale_date", limit: 500 }));
    return canSeeMoney(context) ? sales : sales.map(stripFinancials);
  });

export const getMeetupsData = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) =>
    arr(await svc.entities.Meetup.list({ sort: "date", limit: 300 })),
  );