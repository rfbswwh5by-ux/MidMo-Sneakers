import { createServerFn } from "@tanstack/react-start";
import { requireAccess } from "@/lib/access-middleware";
import { serviceClient as svc } from "@/lib/entities.server";
import { HOLDS_STOCK, withLiveReserved } from "@/lib/holds";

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
    return {
      products: arr(products),
      variants: withLiveReserved(arr(variants), openMeetups),
      settings: arr(settings)[0] ?? null,
      meetups: openMeetups,
    };
  });

export const getSalesData = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) =>
    arr(await svc.entities.Sale.list({ sort: "-sale_date", limit: 500 })),
  );

export const getMeetupsData = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) =>
    arr(await svc.entities.Meetup.list({ sort: "date", limit: 300 })),
  );