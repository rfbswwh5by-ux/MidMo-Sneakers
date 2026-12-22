import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAccess } from "@/lib/access-middleware";
import { STOCK_LOCK_KEY, getSql, withTransaction } from "@/lib/db.server";
import { serviceClient as svc } from "@/lib/entities.server";
import { staffProfile } from "@/lib/staff";
import { addDaysISO, todayISO } from "@/lib/format";
import { HOLDS_STOCK, holdsByVariant } from "@/lib/holds";
import { stripFinancials } from "@/lib/data-fns";

const arr = (res) => (Array.isArray(res) ? res : res?.items ?? []);
const nowISO = () => new Date().toISOString();

function denied(message) {
  return Object.assign(new Error(message), { status: 403 });
}

function requireTeam(user) {
  if (!user) throw denied("You need to sign in.");
  const profile = staffProfile(user);
  if (!profile.active) throw denied("This account has been deactivated.");
  if (user.role !== "admin") throw denied("This account does not have management access.");
  return profile;
}

async function logActivity(client, user, action, entity, recordId, details) {
  try {
    await client.entities.ActivityLog.create({
      user_id: user?.id ?? "",
      user_name: user?.full_name || user?.email || "Unknown",
      action,
      entity: entity ?? "",
      record_id: recordId ?? "",
      details: details ?? "",
    });
  } catch {
    // An audit write must never block the business operation it describes.
  }
}

async function getSettings(client) {
  const page = await client.entities.Settings.list({ sort: "-created_date", limit: 1 });
  return arr(page)[0] ?? null;
}

// Reserved stock is never stored. It is read live from the meetups that still
// hold their items, which is the only thing that can make a size reserved.
async function loadHolds(client, excludeMeetupId) {
  const meetups = arr(
    await client.entities.Meetup.filter({ status: { $in: HOLDS_STOCK } }, { limit: 1000 }),
  );
  return holdsByVariant(excludeMeetupId ? meetups.filter((m) => m.id !== excludeMeetupId) : meetups);
}

async function recomputeProduct(client, productId, holds) {
  const held = holds ?? (await loadHolds(client));
  const variants = arr(await client.entities.ProductVariant.filter({ product_id: productId }, { limit: 500 }));
  const onHand = variants.reduce((s, v) => s + (Number(v.quantity) || 0), 0);
  const reserved = variants.reduce((s, v) => s + (held.get(v.id) || 0), 0);
  const availability = onHand - reserved > 0 ? "available" : reserved > 0 ? "reserved" : "sold";
  const product = await client.entities.Product.get(productId);
  if (product.availability !== availability) {
    await client.entities.Product.update(productId, { availability });
  }
  return availability;
}

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    const profile = requireTeam(context.user);
    const client = svc;
    const [settings, products, variants, sales, meetups] = await Promise.all([
      getSettings(client),
      client.entities.Product.list({ limit: 5000 }),
      client.entities.ProductVariant.list({ limit: 20000 }),
      client.entities.Sale.list({ sort: "-sale_date", limit: 1000 }),
      client.entities.Meetup.filter({ status: { $in: HOLDS_STOCK } }, { limit: 1000 }),
    ]);

    const productList = arr(products);
    const variantList = arr(variants);
    const held = holdsByVariant(arr(meetups));
    const saleList = arr(sales).filter((s) => s.status !== "reversed");
    const byId = new Map(productList.map((p) => [p.id, p]));
    const defaultThreshold = Number(settings?.low_stock_threshold ?? 1);
    const today = todayISO();
    const cutoff = new Date(Date.parse(`${today}T12:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);

    let unitsOnHand = 0;
    let availableUnits = 0;
    let inventoryValue = 0;
    let retailValue = 0;
    const missingPriceProducts = new Set();
    for (const variant of variantList) {
      const quantity = Number(variant.quantity) || 0;
      const product = byId.get(variant.product_id);
      unitsOnHand += quantity;
      availableUnits += Math.max(0, quantity - (held.get(variant.id) || 0));
      if (product) {
        const price = Number(product.price) || 0;
        inventoryValue += quantity * (Number(product.cost) || 0);
        retailValue += quantity * price;
        if (quantity > 0 && price <= 0) missingPriceProducts.add(product.id);
      }
    }

    const lowStock = variantList
      .map((variant) => {
        const product = byId.get(variant.product_id);
        const limit = Number(product?.low_stock_threshold ?? defaultThreshold);
        const available = Math.max(0, (Number(variant.quantity) || 0) - (held.get(variant.id) || 0));
        return { variant, product, available, limit };
      })
      .filter((row) => row.product && row.available <= row.limit)
      .sort((a, b) => a.available - b.available)
      .slice(0, 6)
      .map((row) => ({
        id: row.variant.id,
        product_id: row.product.id,
        name: row.product.name,
        brand: row.product.brand,
        color: row.product.color || "",
        size: row.variant.size,
        available: row.available,
      }));

    const total = (rows) => rows.reduce((sum, s) => sum + (Number(s.sale_price) || 0) * (Number(s.quantity) || 0), 0);
    const profit = (rows) => rows.reduce((sum, s) => sum + (Number(s.gross_profit) || 0), 0);
    const inRange = saleList.filter((s) => s.sale_date && s.sale_date >= cutoff && s.sale_date <= today);
    const todays = saleList.filter((s) => s.sale_date === today);

    const styles = new Set(
      productList.map((p) => `${String(p.name || "").trim().toLowerCase()}|${String(p.brand || "").trim().toLowerCase()}`),
    );

    // What is still ahead today, for the Overview prep summary.
    const openToday = arr(meetups).filter((meetup) => meetup.date === today && !meetup.sale_order_id);
    const nextToday =
      [...openToday].sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"))[0] || null;
    const todayUnits = openToday.reduce(
      (sum, meetup) =>
        sum + (meetup.items ?? []).reduce((lineSum, item) => lineSum + (Number(item.quantity) || 1), 0),
      0,
    );

    const summary = {
      styleCount: styles.size,
      todayMeetups: {
        count: openToday.length,
        units: todayUnits,
        next: nextToday
          ? { id: nextToday.id, customer_name: nextToday.customer_name, time: nextToday.time || "" }
          : null,
      },
      productCount: productList.length,
      unitsOnHand,
      availableUnits,
      reservedUnits: unitsOnHand - availableUnits,
      inventoryValue,
      retailValue,
      missingPriceCount: missingPriceProducts.size,
      revenue30: total(inRange),
      profit30: profit(inRange),
      saleCount30: inRange.length,
      todayRevenue: total(todays),
      todayProfit: profit(todays),
      todayCount: todays.length,
      lowStock,
      recentSales: saleList.slice(0, 5).map((sale) => ({
        id: sale.id,
        product_name: sale.product_name,
        size: sale.size,
        total: (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0),
        sale_date: sale.sale_date,
      })),
    };
    if (profile.canViewFinancials) return summary;
    // Partners don't see money on the Overview, so it isn't sent to them either.
    const { inventoryValue: _iv, retailValue: _rv, missingPriceCount: _mp, profit30: _p30, todayProfit: _tp, todayRevenue: _tr, revenue30: _r30, ...visible } = summary;
    return visible;
  });

export const recordOrder = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      items: z
        .array(
          z.object({
            product_id: z.string(),
            variant_id: z.string(),
            quantity: z.coerce.number().int().min(1).max(1000),
            sale_price: z.coerce.number().min(0),
          }),
        )
        .min(1)
        .max(40),
      payment_method: z.string().optional(),
      payment_status: z.string().optional(),
      customer_name: z.string().optional(),
      notes: z.string().optional(),
      sale_date: z.string().optional(),
      meetup: z
        .object({
          id: z.string().optional(),
          location: z.string().optional(),
          time: z.string().optional(),
        })
        .optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
    const linked = data.meetup?.id
      ? await client.entities.Meetup.get(data.meetup.id).catch(() => null)
      : null;
    if (linked?.sale_order_id) throw new Error("This meetup already has a sale recorded.");

    // The linked meetup's own hold counts as sellable here: this sale releases it.
    const held = await loadHolds(client, linked?.id);

    // The same size can appear twice on an order; merge so stock only moves once.
    const merged = new Map();
    for (const item of data.items) {
      const current = merged.get(item.variant_id);
      if (current) current.quantity += item.quantity;
      else merged.set(item.variant_id, { ...item });
    }

    const lines = [];
    for (const item of merged.values()) {
      const variant = await client.entities.ProductVariant.get(item.variant_id).catch(() => null);
      if (!variant || variant.product_id !== item.product_id) {
        throw new Error("One of those sizes is no longer in this product.");
      }
      const product = await client.entities.Product.get(item.product_id);
      const free = (Number(variant.quantity) || 0) - (held.get(variant.id) || 0);
      if (free < item.quantity) {
        throw new Error(`Only ${Math.max(0, free)} left in ${product.name} size ${variant.size}.`);
      }
      lines.push({ item, variant, product });
    }

    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    // A sale tied to a meetup is money taken today, whatever day the meetup was
    // booked for, so it lands in tonight's settle-up and today's reports.
    const atMeetup = Boolean(linked || data.meetup);
    const saleDate = atMeetup ? todayISO() : data.sale_date || todayISO();
    const recordedBy = context.user.full_name || context.user.email;
    const isPaid = (data.payment_status || "Paid") === "Paid";
    const created = [];

    for (const { item, variant, product } of lines) {
      const onHand = Number(variant.quantity) || 0;
      const nextQty = onHand - item.quantity;
      await client.entities.ProductVariant.updateMany(
        { id: variant.id, quantity: onHand },
        { $set: { quantity: nextQty, sold: (Number(variant.sold) || 0) + item.quantity } },
      );
      const check = await client.entities.ProductVariant.get(variant.id);
      if (Number(check.quantity) !== nextQty) {
        throw new Error("Someone else just updated this item. Refresh and try again.");
      }

      const cost = Number(product.cost) || 0;
      const sale = await client.entities.Sale.create({
        order_id: orderId,
        product_id: product.id,
        product_name: product.name,
        variant_id: variant.id,
        size: String(variant.size),
        customer_id: "",
        customer_name: data.customer_name || "",
        quantity: item.quantity,
        sale_price: Number(item.sale_price),
        cost_at_sale: cost,
        gross_profit: (Number(item.sale_price) - cost) * item.quantity,
        payment_method: data.payment_method || "Cash",
        payment_status: data.payment_status || "Paid",
        sale_date: saleDate,
        recorded_by: recordedBy,
        recorded_by_id: context.user.id,
        notes: data.notes || "",
        meetup_id: linked?.id || "",
        meetup_location: linked?.location || data.meetup?.location || "",
        meetup_time: linked?.time || data.meetup?.time || "",
        status: "completed",
      });
      created.push({ ...sale, color: variant.color || product.color || "" });
    }

    await logActivity(
      client,
      context.user,
      "Sale recorded",
      "Sale",
      orderId,
      `${created.length} item${created.length === 1 ? "" : "s"} · ${created.map((s) => `${s.product_name} ${s.size}`).join(", ")}`,
    );

    const saleItems = created.map((s) => ({
      product_id: s.product_id,
      product_name: s.product_name,
      variant_id: s.variant_id,
      size: s.size,
      color: s.color || "",
      quantity: s.quantity,
      price: s.sale_price,
    }));

    let meetup = null;
    if (linked) {
      meetup = await client.entities.Meetup.update(linked.id, {
        status: "Completed",
        payment_status: isPaid ? "Paid" : "Unpaid",
        payment_method: data.payment_method || linked.payment_method || "Cash",
        date: saleDate,
        sale_order_id: orderId,
        items: saleItems,
      }).catch(() => null);
    } else if (data.meetup) {
      meetup = await client.entities.Meetup.create({
        customer_name: data.customer_name || "Walk-in",
        customer_phone: "",
        items: saleItems,
        location: data.meetup.location || "",
        date: saleDate,
        time: data.meetup.time || "",
        notes: data.notes || "",
        status: "Completed",
        payment_status: isPaid ? "Paid" : "Unpaid",
        payment_method: data.payment_method || "Cash",
        sale_order_id: orderId,
      });
      await client.entities.Sale.updateMany(
        { order_id: orderId },
        { $set: { meetup_id: meetup.id, meetup_location: meetup.location || "", meetup_time: meetup.time || "" } },
      );
    }

    // Availability is derived from the holds that are still open now.
    const holdsAfter = await loadHolds(client);
    for (const productId of new Set(created.map((s) => s.product_id))) {
      await recomputeProduct(client, productId, holdsAfter);
    }

    const seesMoney = staffProfile(context.user).canViewFinancials;
    return {
      order_id: orderId,
      sales: seesMoney ? created : created.map(stripFinancials),
      meetup,
      count: created.length,
      total: created.reduce((sum, s) => sum + (Number(s.sale_price) || 0) * (Number(s.quantity) || 0), 0),
    };
    });
  });

async function reverseOne(client, sale, reason, user) {
  const variant = await client.entities.ProductVariant.get(sale.variant_id).catch(() => null);
  if (variant) {
    await client.entities.ProductVariant.update(variant.id, {
      quantity: (Number(variant.quantity) || 0) + Number(sale.quantity),
      sold: Math.max(0, (Number(variant.sold) || 0) - Number(sale.quantity)),
    });
    await recomputeProduct(client, sale.product_id);
  }
  return client.entities.Sale.update(sale.id, {
    status: "reversed",
    reversal_reason: reason,
    reversed_by: user.full_name || user.email,
    reversed_date: nowISO(),
  });
}

// A reversed sale means the linked meetup is no longer paid for, and a fully
// reversed order frees the meetup so it can be recorded again.
async function syncMeetupAfterReversal(client, orderId, meetupAction) {
  const meetups = arr(await client.entities.Meetup.filter({ sale_order_id: orderId }, { limit: 5 }));
  if (meetups.length === 0) return;
  const remaining = arr(
    await client.entities.Sale.filter({ order_id: orderId, status: "completed" }, { limit: 100 }),
  );
  const fullyReversed = remaining.length === 0;
  const reopen = meetupAction !== "cancel";

  for (const meetup of meetups) {
    // Reopening puts the hold back on its own, because holds are read live from
    // open meetups. Canceling leaves those pairs free.
    await client.entities.Meetup.update(meetup.id, {
      payment_status: "Unpaid",
      ...(fullyReversed
        ? { sale_order_id: "", status: reopen ? "Scheduled" : "Canceled" }
        : {}),
    });
  }

  if (fullyReversed) {
    const holds = await loadHolds(client);
    const productIds = new Set(
      meetups.flatMap((meetup) => (meetup.items ?? []).map((item) => item.product_id)),
    );
    for (const productId of productIds) {
      if (productId) await recomputeProduct(client, productId, holds);
    }
  }
}

export const reverseSale = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      sale_id: z.string(),
      reason: z.string().min(2),
      meetup_action: z.enum(["cancel", "reopen"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can reverse a sale.");
    const client = svc;
    const sale = await client.entities.Sale.get(data.sale_id);
    if (sale.status === "reversed") throw new Error("This sale has already been reversed.");

    const updated = await reverseOne(client, sale, data.reason, context.user);
    if (sale.order_id) await syncMeetupAfterReversal(client, sale.order_id, data.meetup_action);

    await logActivity(client, context.user, "Sale reversed", "Sale", sale.id, data.reason);
    return updated;
  });

export const reverseOrder = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      order_id: z.string(),
      reason: z.string().min(2),
      meetup_action: z.enum(["cancel", "reopen"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can reverse an order.");
    const client = svc;
    const sales = arr(await client.entities.Sale.filter({ order_id: data.order_id }, { limit: 100 }));
    const active = sales.filter((sale) => sale.status !== "reversed");
    if (active.length === 0) throw new Error("This order has already been fully reversed.");

    for (const sale of active) {
      await reverseOne(client, sale, data.reason, context.user);
    }
    await syncMeetupAfterReversal(client, data.order_id, data.meetup_action);
    await logActivity(
      client,
      context.user,
      "Order reversed",
      "Sale",
      data.order_id,
      `${active.length} item${active.length === 1 ? "" : "s"} · ${data.reason}`,
    );
    return { reversed: active.length };
  });

async function restoreSaleStock(client, sale) {
  const variant = await client.entities.ProductVariant.get(sale.variant_id).catch(() => null);
  if (!variant) return;
  await client.entities.ProductVariant.update(variant.id, {
    quantity: (Number(variant.quantity) || 0) + (Number(sale.quantity) || 0),
    sold: Math.max(0, (Number(variant.sold) || 0) - (Number(sale.quantity) || 0)),
  });
}

// Canceling or deleting a sale puts the stock back and takes the hold off the
// linked meetup, so nothing stays reserved for a buyer who is no longer buying.
async function releaseOrder(client, orderId, reason, user, { remove }) {
  const sales = arr(await client.entities.Sale.filter({ order_id: orderId }, { limit: 100 }));
  if (sales.length === 0) throw new Error("That order no longer exists.");
  const active = sales.filter((sale) => sale.status !== "reversed");
  const productIds = new Set(active.map((sale) => sale.product_id));

  for (const sale of active) {
    if (remove) await restoreSaleStock(client, sale);
    else await reverseOne(client, sale, reason, user);
  }

  if (remove) await client.entities.Sale.deleteMany({ order_id: orderId });

  const meetups = arr(await client.entities.Meetup.filter({ sale_order_id: orderId }, { limit: 5 }));
  for (const meetup of meetups) {
    await client.entities.Meetup.update(meetup.id, {
      status: "Canceled",
      sale_order_id: "",
      payment_status: "Unpaid",
    });
  }

  const holds = await loadHolds(client);
  for (const productId of productIds) {
    if (productId) await recomputeProduct(client, productId, holds);
  }

  await logActivity(client, user, remove ? "Order deleted" : "Order canceled", "Sale", orderId, reason);
  return { count: active.length };
}

export const cancelOrder = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ order_id: z.string(), reason: z.string().max(300).optional() }))
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can cancel a sale.");
    return releaseOrder(
      svc,
      data.order_id,
      data.reason || "Canceled — hold released",
      context.user,
      { remove: false },
    );
  });

export const deleteOrder = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ order_id: z.string() }))
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can delete a sale.");
    return releaseOrder(svc, data.order_id, "Deleted", context.user, { remove: true });
  });

// Removes a fully reversed order from Sales history. Reversing already put the
// stock back, so this only deletes the reversed Sale rows and never touches
// inventory. Orders that still have an active item are refused, so a live sale
// or a pending hold can never be wiped through this.
export const deleteReversedOrder = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ order_id: z.string().optional(), sale_id: z.string().optional() }))
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can delete a reversed order.");
    const client = svc;
    const orderId = String(data.order_id || "").trim();
    let sales = [];
    if (orderId) {
      sales = arr(await client.entities.Sale.filter({ order_id: orderId }, { limit: 100 }));
    } else if (data.sale_id) {
      // Older single-item sales may have no order id; delete just that row.
      const sale = await client.entities.Sale.get(data.sale_id).catch(() => null);
      if (sale && !sale.order_id) sales = [sale];
    }
    if (sales.length === 0) throw new Error("That order no longer exists.");
    if (sales.some((sale) => sale.status !== "reversed")) {
      throw new Error("Only a fully reversed order can be deleted here. Reverse it first.");
    }

    const ids = sales.map((sale) => sale.id);
    await client.entities.Sale.deleteMany({ id: { $in: ids } });

    // A fully reversed order normally already let go of its meetup. If one
    // still points here, unlink it without changing its status or stock.
    let unlinked = 0;
    if (orderId) {
      const meetups = arr(await client.entities.Meetup.filter({ sale_order_id: orderId }, { limit: 5 }));
      for (const meetup of meetups) {
        await client.entities.Meetup.update(meetup.id, { sale_order_id: "" });
        unlinked += 1;
      }
    }

    const names = [...new Set(sales.map((sale) => sale.product_name).filter(Boolean))].join(", ");
    await logActivity(
      client,
      context.user,
      "Reversed order deleted",
      "Sale",
      orderId || ids[0],
      [sales[0].customer_name || "Walk-in", sales.length + " item" + (sales.length === 1 ? "" : "s"), names]
        .filter(Boolean)
        .join(" · ") + (unlinked ? " · unlinked " + unlinked + " meetup" : ""),
    );
    return { deleted: ids.length, unlinked };
  });

export const saveProduct = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(1),
      brand: z.string().min(1),
      model: z.string().optional(),
      category: z.string().min(1),
      description: z.string().optional(),
      color: z.string().optional(),
      condition: z.string().optional(),
      images: z.array(z.string()).optional(),
      sku: z.string().optional(),
      cost: z.coerce.number().min(0).optional(),
      price: z.coerce.number().min(0),
      min_price: z.coerce.number().min(0).optional(),
      visibility: z.string().optional(),
      featured: z.boolean().optional(),
      supplier: z.string().optional(),
      internal_notes: z.string().optional(),
      low_stock_threshold: z.coerce.number().min(0).optional(),
      variants: z
        .array(
          z.object({
            id: z.string().optional(),
            size: z.string().min(1),
            color: z.string().optional(),
            sku: z.string().optional(),
            quantity: z.coerce.number().min(0),
          }),
        )
        .min(1),
    }),
  )
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    const client = svc;
    const { variants, id, ...fields } = data;

    const payload = {
      ...fields,
      visibility: fields.visibility || "public",
      cost: fields.cost ?? 0,
      images: fields.images ?? [],
    };
    // Cost is financial: anyone without financial access can neither see nor
    // change it. On edit their cost is dropped (the stored cost stays); on a
    // new product it starts at 0.
    if (!profile.canViewFinancials) {
      if (id) delete payload.cost;
      else payload.cost = 0;
    }

    let product;
    if (id) {
      product = await client.entities.Product.update(id, payload);
    } else {
      product = await client.entities.Product.create(payload);
    }

    const existing = id
      ? arr(await client.entities.ProductVariant.filter({ product_id: id }, { limit: 500 }))
      : [];
    const keepIds = new Set();

    for (const variant of variants) {
      const body = {
        product_id: product.id,
        size: String(variant.size),
        color: variant.color || "",
        sku: variant.sku || "",
        quantity: Number(variant.quantity) || 0,
      };
      // A size that holds stock again belongs on the restock list.
      if (body.quantity > 0) body.ignore_low_stock = false;
      if (variant.id) {
        const saved = await client.entities.ProductVariant.update(variant.id, body);
        keepIds.add(saved.id);
      } else {
        const saved = await client.entities.ProductVariant.create({ ...body, sold: 0 });
        keepIds.add(saved.id);
      }
    }

    for (const old of existing) {
      if (!keepIds.has(old.id)) await client.entities.ProductVariant.delete(old.id);
    }

    const availability = await recomputeProduct(client, product.id);
    await logActivity(
      client,
      context.user,
      id ? "Product updated" : "Product added",
      "Product",
      product.id,
      `${payload.name} · ${payload.brand}`,
    );
    const saved = { ...product, availability };
    return staffProfile(context.user).canViewFinancials ? saved : stripFinancials(saved);
  });

export const deleteProduct = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can delete products.");
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
      const product = await client.entities.Product.get(data.id);
      const variants = arr(await client.entities.ProductVariant.filter({ product_id: data.id }, { limit: 500 }));
      const holds = await loadHolds(client);
      const reservedTotal = variants.reduce((sum, v) => sum + (holds.get(v.id) || 0), 0);
      if (reservedTotal > 0) {
        const label = product.name + (product.color ? " (" + product.color + ")" : "");
        throw new Error(
          `Can't delete ${label} — ${reservedTotal} ${reservedTotal === 1 ? "unit is" : "units are"} reserved for an active meetup. Cancel or complete the meetup first.`,
        );
      }
      await archiveToTrash(client, context.user, [{ product, variants }]);
      for (const v of variants) await client.entities.ProductVariant.delete(v.id);
      await client.entities.Product.delete(data.id);
      await logActivity(client, context.user, "Product deleted", "Product", data.id, product?.name ?? "");
      return { ok: true };
    });
  });

export const saveMeetup = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      id: z.string().optional(),
      customer_name: z.string().min(1),
      customer_phone: z.string().optional(),
      items: z
        .array(
          z.object({
            product_id: z.string(),
            variant_id: z.string(),
            product_name: z.string().optional(),
            size: z.string().optional(),
            color: z.string().optional(),
            quantity: z.coerce.number().int().min(1).max(100).optional(),
            price: z.coerce.number().optional(),
          }),
        )
        .min(1, "Add at least one item to this meetup."),
      location: z.string().optional(),
      date: z.string().min(1),
      time: z.string().optional(),
      notes: z.string().optional(),
      status: z.string().optional(),
      payment_method: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
    const previous = data.id ? await client.entities.Meetup.get(data.id).catch(() => null) : null;
    if (previous?.sale_order_id) {
      throw new Error("This meetup already has a sale recorded. Reverse the sale before changing it.");
    }

    const items = [];
    const stocks = new Map();
    for (const item of data.items) {
      const product = await client.entities.Product.get(item.product_id).catch(() => null);
      const variant = await client.entities.ProductVariant.get(item.variant_id).catch(() => null);
      if (variant) {
        stocks.set(variant.id, {
          quantity: Number(variant.quantity) || 0,
          size: String(variant.size),
          name: product?.name || item.product_name || "that item",
        });
      }
      items.push({
        product_id: item.product_id,
        product_name: product?.name || item.product_name || "",
        variant_id: item.variant_id,
        size: variant ? String(variant.size) : item.size || "",
        color: variant?.color || product?.color || item.color || "",
        quantity: Number(item.quantity) || 1,
        price: Number(item.price ?? product?.price ?? 0),
      });
    }

    const status = data.status || previous?.status || "Scheduled";

    // The hold is never stored: it exists only while the meetup is open. Check
    // the live holds (minus this meetup's own) before promising the stock.
    if (HOLDS_STOCK.includes(status)) {
      const held = await loadHolds(client, previous?.id);
      for (const item of items) {
        const stock = stocks.get(item.variant_id);
        if (!stock) continue;
        const free = stock.quantity - (held.get(item.variant_id) || 0);
        if (free < item.quantity) {
          throw new Error(
            `Only ${Math.max(0, free)} free in ${stock.name} size ${stock.size}. It is already held for another meetup.`,
          );
        }
      }
    }

    const body = {
      customer_name: data.customer_name,
      customer_phone: data.customer_phone || "",
      items,
      location: data.location || "",
      date: data.date,
      time: data.time || "",
      notes: data.notes || "",
      status,
      payment_method: data.payment_method ?? previous?.payment_method ?? "",
    };

    const meetup = data.id
      ? await client.entities.Meetup.update(data.id, body)
      : await client.entities.Meetup.create({ ...body, payment_status: "Unpaid" });

    const touchedProducts = new Set([
      ...(previous?.items ?? []).map((item) => item.product_id),
      ...(meetup.items ?? []).map((item) => item.product_id),
    ].filter(Boolean));
    if (touchedProducts.size) {
      const holdsAfter = await loadHolds(client);
      for (const productId of touchedProducts) await recomputeProduct(client, productId, holdsAfter).catch(() => null);
    }
    await logActivity(
      client,
      context.user,
      data.id ? "Meetup updated" : "Meetup scheduled",
      "Meetup",
      meetup.id,
      `${data.customer_name} · ${data.date}${data.time ? ` ${data.time}` : ""}`,
    );
    return meetup;
    });
  });

export const updateMeetupStatus = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string(), status: z.string(), payment_status: z.string().optional() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
    const meetup = await client.entities.Meetup.get(data.id);
    const hasSale = Boolean(meetup.sale_order_id);

    // Reopening a meetup makes its hold live again, so make sure the pairs are
    // actually free before it starts claiming them.
    if (!hasSale && HOLDS_STOCK.includes(data.status) && !HOLDS_STOCK.includes(meetup.status)) {
      const held = await loadHolds(client, meetup.id);
      for (const item of meetup.items ?? []) {
        const variant = await client.entities.ProductVariant.get(item.variant_id).catch(() => null);
        if (!variant) continue;
        const free = (Number(variant.quantity) || 0) - (held.get(variant.id) || 0);
        if (free < (Number(item.quantity) || 0)) {
          throw new Error(
            `${item.product_name || "That item"} size ${item.size || "—"} is already held for another meetup.`,
          );
        }
      }
    }

    const patch = { status: data.status };
    if (data.payment_status) patch.payment_status = data.payment_status;
    // Finishing a meetup records it as happening today, so a Dec 24 booking
    // completed on Dec 21 counts in today's numbers.
    if (data.status === "Completed") patch.date = todayISO();

    const updated = await client.entities.Meetup.update(data.id, patch);
    const productIds = [...new Set((meetup.items ?? []).map((item) => item.product_id).filter(Boolean))];
    if (productIds.length) {
      const holds = await loadHolds(client);
      for (const productId of productIds) await recomputeProduct(client, productId, holds).catch(() => null);
    }
    await logActivity(client, context.user, `Meetup ${data.status.toLowerCase()}`, "Meetup", meetup.id, meetup.customer_name);
    return updated;
    });
  });

export const deleteMeetup = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
      const meetup = await client.entities.Meetup.get(data.id).catch(() => null);
      if (!meetup) return { ok: true };
      if (meetup.sale_order_id) {
        throw new Error("This meetup already has a completed sale. Reverse the sale first.");
      }
      await client.entities.Meetup.delete(data.id);
      const productIds = [...new Set((meetup.items ?? []).map((item) => item.product_id).filter(Boolean))];
      if (productIds.length) {
        const holds = await loadHolds(client);
        for (const productId of productIds) {
          await recomputeProduct(client, productId, holds).catch(() => null);
        }
      }
      await logActivity(client, context.user, "Meetup deleted", "Meetup", data.id, meetup?.customer_name ?? "");
      return { ok: true };
    });
  });

// Moving a meetup only touches its date and time, so the items and their holds
// stay exactly as they were.
export const rescheduleMeetup = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string(), date: z.string().min(1), time: z.string().optional() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const meetup = await client.entities.Meetup.get(data.id);
    if (meetup.sale_order_id) {
      throw new Error("This meetup already has a sale recorded. Reverse the sale before moving it.");
    }
    const updated = await client.entities.Meetup.update(meetup.id, {
      date: data.date,
      time: data.time ?? meetup.time ?? "",
    });
    await logActivity(
      client,
      context.user,
      "Meetup rescheduled",
      "Meetup",
      meetup.id,
      `${meetup.customer_name} · ${meetup.date} → ${data.date}`,
    );
    return updated;
  });

export const receiveRestock = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const restock = await client.entities.Restock.get(data.id);
    if (restock.status === "Received") throw new Error("This order was already received.");
    if (!restock.variant_id) throw new Error("Pick a size for this order before marking it received.");

    const variant = await client.entities.ProductVariant.get(restock.variant_id);
    await client.entities.ProductVariant.update(variant.id, {
      quantity: (Number(variant.quantity) || 0) + (Number(restock.quantity) || 0),
      ignore_low_stock: false,
    });
    await recomputeProduct(client, restock.product_id);

    const updated = await client.entities.Restock.update(restock.id, {
      status: "Received",
      received_by: context.user.full_name || context.user.email,
      received_date: todayISO(),
    });
    await logActivity(
      client,
      context.user,
      "Restock received",
      "Restock",
      restock.id,
      `${restock.product_name} · size ${restock.size || "—"} · +${restock.quantity}`,
    );
    return updated;
  });

export const receiveDelivery = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      entries: z
        .array(
          z.object({
            product_id: z.string(),
            variant_id: z.string(),
            quantity: z.coerce.number().int().min(1).max(1000),
          }),
        )
        .min(1)
        .max(200),
      costs: z
        .array(z.object({ product_id: z.string(), cost: z.coerce.number().min(0) }))
        .max(100)
        .optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
    const productIds = [...new Set(data.entries.map((entry) => entry.product_id))];

    const products = arr(
      await client.entities.Product.filter({ id: { $in: productIds } }, { limit: 100 }),
    );
    const productById = new Map(products.map((product) => [product.id, product]));
    const variants = arr(
      await client.entities.ProductVariant.filter({ product_id: { $in: productIds } }, { limit: 1000 }),
    );
    const variantById = new Map(variants.map((variant) => [variant.id, variant]));

    const updates = [];
    const restocks = [];
    let added = 0;

    for (const entry of data.entries) {
      const variant = variantById.get(entry.variant_id);
      if (!variant || variant.product_id !== entry.product_id) continue;
      const product = productById.get(variant.product_id);
      const before = Number(variant.quantity) || 0;
      const after = before + entry.quantity;
      const cost = Number(product?.cost) || 0;
      added += entry.quantity;
      updates.push({ id: variant.id, quantity: after, ignore_low_stock: false });
      restocks.push({
        product_id: variant.product_id,
        product_name: product?.name || "",
        variant_id: variant.id,
        size: String(variant.size),
        supplier: product?.supplier || "",
        quantity: entry.quantity,
        cost_per_unit: cost,
        total_cost: cost * entry.quantity,
        order_date: todayISO(),
        status: "Received",
        received_by: context.user.full_name || context.user.email,
        received_date: todayISO(),
        notes: `Delivery: ${before} → ${after}`,
      });
    }

    if (updates.length === 0) throw new Error("None of those sizes are in inventory anymore.");

    await client.entities.ProductVariant.bulkUpdate(updates);
    await client.entities.Restock.bulkCreate(restocks);

    // Cost is financial: cost changes sent by someone without financial access are ignored.
    const costChanges = staffProfile(context.user).canViewFinancials
      ? (data.costs ?? []).filter((entry) => productById.has(entry.product_id))
      : [];
    if (costChanges.length > 0) {
      await client.entities.Product.bulkUpdate(
        costChanges.map((entry) => ({ id: entry.product_id, cost: entry.cost })),
      );
    }

    const holds = await loadHolds(client);
    for (const productId of productIds) {
      await recomputeProduct(client, productId, holds);
    }

    await logActivity(
      client,
      context.user,
      "Delivery received",
      "Restock",
      "",
      `${added} units across ${updates.length} sizes`,
    );
    return { added, items: updates.length };
    });
  });

// Colorway = product name + brand + color, compared case-insensitively.
const norm = (value) => String(value ?? "").trim().toLowerCase();
const colorwayKey = (name, brand, color) => `${norm(name)}||${norm(brand)}||${norm(color)}`;
const byOldest = (a, b) =>
  String(a.created_date || "").localeCompare(String(b.created_date || "")) || String(a.id).localeCompare(String(b.id));

export const importInventory = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      rows: z
        .array(
          z.object({
            name: z.string().min(1),
            brand: z.string().min(1),
            category: z.string().optional(),
            model: z.string().optional(),
            size: z.string().min(1),
            quantity: z.coerce.number().min(0),
            cost: z.coerce.number().min(0).optional(),
            price: z.coerce.number().min(0),
            sku: z.string().optional(),
            color: z.string().optional(),
            condition: z.string().optional(),
            description: z.string().optional(),
            visibility: z.string().optional(),
            // Photo link for this color. Blank = keep the current photo.
            photo_url: z.string().max(2000).optional(),
          }),
        )
        .min(1)
        .max(20000),
      // "set" = make stock match the sheet (default, same as before).
      // "add" = add the sheet quantities on top (receiving a new shipment).
      mode: z.enum(["set", "add"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const profile = staffProfile(context.user);
    const canCost = Boolean(profile.canViewFinancials);
    const addMode = data.mode === "add";

    // Each CSV row is one size. Sizes of the same name + brand + color share
    // one colorway, including colorways that earlier files already created.
    const [existingProducts, existingVariants] = await Promise.all([
      client.entities.Product.list({ sort: "created_date", limit: 5000 }),
      client.entities.ProductVariant.list({ sort: "created_date", limit: 20000 }),
    ]);
    const productByKey = new Map();
    for (const product of [...arr(existingProducts)].sort(byOldest)) {
      const key = colorwayKey(product.name, product.brand, product.color);
      if (!productByKey.has(key)) productByKey.set(key, product);
    }
    const sizesByProduct = new Map();
    for (const variant of [...arr(existingVariants)].sort(byOldest)) {
      if (!sizesByProduct.has(variant.product_id)) sizesByProduct.set(variant.product_id, new Map());
      const sizes = sizesByProduct.get(variant.product_id);
      const key = norm(variant.size);
      if (!sizes.has(key)) sizes.set(key, variant);
    }

    let productsCreated = 0;
    let variantsCreated = 0;
    let updated = 0;
    const photoDone = new Set();
    let photosUpdated = 0;
    let photosSkipped = 0;
    // colorway key -> first valid photo link in the sheet (blank never clears a photo)
    const photoByKey = new Map();
    for (const row of data.rows) {
      const raw = String(row.photo_url ?? "").trim();
      if (!raw) continue;
      const clean = safePhotoUrl(raw);
      if (!clean) {
        photosSkipped += 1;
        continue;
      }
      const key = colorwayKey(row.name, row.brand, row.color);
      if (!photoByKey.has(key)) photoByKey.set(key, clean);
    }
    const touched = new Set();

    for (const row of data.rows) {
      const key = colorwayKey(row.name, row.brand, row.color);
      let product = productByKey.get(key);
      const existingProduct = Boolean(product);
      if (!product) {
        product = await client.entities.Product.create({
          name: row.name,
          brand: row.brand,
          category: row.category || "Sneakers",
          model: row.model || "",
          color: row.color || "",
          condition: row.condition || "",
          description: row.description || "",
          sku: row.sku || "",
          cost: canCost ? row.cost ?? 0 : 0,
          price: row.price,
          visibility: row.visibility === "hidden" ? "hidden" : "public",
          images: photoByKey.has(key) ? [photoByKey.get(key)] : [],
          availability: row.quantity > 0 ? "available" : "sold",
        });
        if (photoByKey.has(key)) photosUpdated += 1;
        productByKey.set(key, product);
        productsCreated += 1;
      }

      if (!sizesByProduct.has(product.id)) sizesByProduct.set(product.id, new Map());
      const sizes = sizesByProduct.get(product.id);
      const sizeKey = norm(row.size);
      const existing = sizes.get(sizeKey);
      if (existing) {
        const before = Number(existing.quantity) || 0;
        const patch = { quantity: addMode ? before + row.quantity : row.quantity };
        if (row.sku) patch.sku = row.sku;
        if (patch.quantity > 0) patch.ignore_low_stock = false;
        const saved = await client.entities.ProductVariant.update(existing.id, patch);
        sizes.set(sizeKey, saved);
        updated += 1;
      } else {
        const saved = await client.entities.ProductVariant.create({
          product_id: product.id,
          size: String(row.size).trim(),
          color: row.color || "",
          sku: row.sku || "",
          quantity: row.quantity,
          sold: 0,
        });
        sizes.set(sizeKey, saved);
        variantsCreated += 1;
      }
      touched.add(product.id);

      // Photos: a link in the sheet becomes the main photo; blank keeps the current one.
      if (existingProduct && photoByKey.has(key) && !photoDone.has(key)) {
        photoDone.add(key);
        const url = photoByKey.get(key);
        const current = Array.isArray(product.images) ? product.images.filter((u) => typeof u === "string" && u) : [];
        if (current[0] !== url) {
          const saved = await client.entities.Product.update(product.id, { images: [url, ...current.filter((u) => u !== url)] });
          productByKey.set(key, saved);
          product = saved;
          photosUpdated += 1;
        }
      }

      // "Match the sheet": price (and cost, for people who can see it) follow the sheet.
      if (!addMode && existingProduct) {
        const patch = {};
        if (Number(product.price) !== Number(row.price)) patch.price = Number(row.price);
        if (canCost && row.cost !== undefined && Number(product.cost || 0) !== Number(row.cost)) patch.cost = Number(row.cost);
        if (row.description && String(product.description || "") !== row.description) patch.description = row.description;
        if (Object.keys(patch).length) {
          const saved = await client.entities.Product.update(product.id, patch);
          productByKey.set(key, saved);
          product = saved;
        }
      }
    }

    const holds = await loadHolds(client);
    for (const productId of touched) {
      await recomputeProduct(client, productId, holds);
    }

    const created = data.rows.length;
    await logActivity(
      client,
      context.user,
      "Inventory imported",
      "Product",
      "",
      `${created} rows imported · ${productsCreated} colorways added · ${variantsCreated} sizes added · ${updated} sizes updated`,
    );
    return { created, productsCreated, variantsCreated, updated, photosUpdated, photosSkipped };
  });

const isBlank = (value) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
const MERGE_FIELDS = ["images", "description", "cost", "price", "model", "sku", "category", "condition"];

// Owner-only clean-up for imports made before sizes were grouped: every size
// row became its own colorway. Groups colorways by name + brand + color, keeps
// one, moves its sizes onto it and removes the duplicates. Stock is never
// added up: when the same size exists twice, the higher count is kept.
export const mergeDuplicateColorways = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can merge duplicate colorways.");
    const client = svc;
    const [products, variants, sales, meetups, restocks] = await Promise.all([
      client.entities.Product.list({ sort: "created_date", limit: 5000 }),
      client.entities.ProductVariant.list({ sort: "created_date", limit: 20000 }),
      client.entities.Sale.list({ limit: 20000 }),
      client.entities.Meetup.list({ limit: 20000 }),
      client.entities.Restock.list({ limit: 20000 }),
    ]);
    const productList = [...arr(products)].sort(byOldest);
    const variantList = [...arr(variants)].sort(byOldest);
    const saleList = arr(sales);
    const meetupList = arr(meetups);
    const restockList = arr(restocks);

    const referencedProducts = new Set();
    const referencedVariants = new Set();
    for (const sale of saleList) {
      if (sale.product_id) referencedProducts.add(sale.product_id);
      if (sale.variant_id) referencedVariants.add(sale.variant_id);
    }
    for (const restock of restockList) {
      if (restock.product_id) referencedProducts.add(restock.product_id);
      if (restock.variant_id) referencedVariants.add(restock.variant_id);
    }
    for (const meetup of meetupList) {
      for (const item of meetup.items ?? []) {
        if (item.product_id) referencedProducts.add(item.product_id);
        if (item.variant_id) referencedVariants.add(item.variant_id);
      }
    }

    const variantsByProduct = new Map();
    for (const variant of variantList) {
      if (!variantsByProduct.has(variant.product_id)) variantsByProduct.set(variant.product_id, []);
      variantsByProduct.get(variant.product_id).push(variant);
    }

    const groups = new Map();
    for (const product of productList) {
      const key = colorwayKey(product.name, product.brand, product.color);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(product);
    }

    let mergedProducts = 0;
    let removedProducts = 0;
    let removedVariants = 0;
    const holds = await loadHolds(client);

    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const canonical = group.find((p) => referencedProducts.has(p.id)) ?? group[0];
      const duplicates = group.filter((p) => p.id !== canonical.id);
      const duplicateIds = new Set(duplicates.map((p) => p.id));

      // Fill blanks on the kept colorway from the duplicates (photos, cost, …).
      const patch = {};
      for (const field of MERGE_FIELDS) {
        if (!isBlank(canonical[field])) continue;
        const donor = duplicates.find((p) => !isBlank(p[field]));
        if (donor) patch[field] = donor[field];
      }
      if (Object.keys(patch).length > 0) await client.entities.Product.update(canonical.id, patch);

      // Sizes already on the kept colorway, by normalized size.
      const keptSizes = new Map();
      for (const variant of variantsByProduct.get(canonical.id) ?? []) {
        const sizeKey = norm(variant.size);
        if (!keptSizes.has(sizeKey)) keptSizes.set(sizeKey, variant);
      }

      const variantMap = new Map(); // removed variant id -> kept variant id
      const pendingDeletes = [];
      for (const dup of duplicates) {
        for (const variant of variantsByProduct.get(dup.id) ?? []) {
          const sizeKey = norm(variant.size);
          let kept = keptSizes.get(sizeKey);
          if (!kept) {
            kept = await client.entities.ProductVariant.update(variant.id, { product_id: canonical.id });
            keptSizes.set(sizeKey, kept);
            continue;
          }
          // Same size twice: keep one size row and the higher quantity.
          let keeper = kept;
          let other = variant;
          if (!referencedVariants.has(kept.id) && referencedVariants.has(variant.id)) {
            keeper = variant;
            other = kept;
          }
          const quantity = Math.max(Number(kept.quantity) || 0, Number(variant.quantity) || 0);
          const sold = (Number(kept.sold) || 0) + (Number(variant.sold) || 0);
          const sizePatch = { product_id: canonical.id, quantity, sold };
          if (!keeper.sku && other.sku) sizePatch.sku = other.sku;
          const saved = await client.entities.ProductVariant.update(keeper.id, sizePatch);
          keptSizes.set(sizeKey, saved);
          variantMap.set(other.id, saved.id);
          pendingDeletes.push(other.id);
        }
      }
      // Any other same-size repeats that were already on the kept colorway.
      for (const variant of variantsByProduct.get(canonical.id) ?? []) {
        const kept = keptSizes.get(norm(variant.size));
        if (kept && kept.id !== variant.id && !variantMap.has(variant.id)) {
          const quantity = Math.max(Number(kept.quantity) || 0, Number(variant.quantity) || 0);
          const sold = (Number(kept.sold) || 0) + (Number(variant.sold) || 0);
          keptSizes.set(norm(variant.size), await client.entities.ProductVariant.update(kept.id, { quantity, sold }));
          variantMap.set(variant.id, kept.id);
          pendingDeletes.push(variant.id);
        }
      }

      const productMap = new Map([...duplicateIds].map((id) => [id, canonical.id]));
      const remap = (productId, variantId) => ({
        product_id: productMap.get(productId) ?? productId,
        variant_id: variantMap.get(variantId) ?? variantId,
      });

      for (const sale of saleList) {
        if (duplicateIds.has(sale.product_id) || variantMap.has(sale.variant_id)) {
          await client.entities.Sale.update(sale.id, remap(sale.product_id, sale.variant_id));
        }
      }
      for (const restock of restockList) {
        if (duplicateIds.has(restock.product_id) || variantMap.has(restock.variant_id)) {
          await client.entities.Restock.update(restock.id, remap(restock.product_id, restock.variant_id));
        }
      }
      for (const meetup of meetupList) {
        const items = meetup.items ?? [];
        if (!items.some((item) => duplicateIds.has(item.product_id) || variantMap.has(item.variant_id))) continue;
        await client.entities.Meetup.update(meetup.id, {
          items: items.map((item) => ({ ...item, ...remap(item.product_id, item.variant_id) })),
        });
      }

      for (const id of pendingDeletes) await client.entities.ProductVariant.delete(id);
      for (const id of duplicateIds) await client.entities.Product.delete(id);
      await recomputeProduct(client, canonical.id, holds);

      mergedProducts += 1;
      removedProducts += duplicateIds.size;
      removedVariants += pendingDeletes.length;
    }

    const totalColorways = productList.length - removedProducts;
    if (removedProducts > 0 || removedVariants > 0) {
      await logActivity(
        client,
        context.user,
        "Duplicate colorways merged",
        "Product",
        "",
        `${mergedProducts} colorways merged · ${removedProducts} duplicate colorways removed · ${removedVariants} duplicate sizes removed · ${totalColorways} colorways now`,
      );
    }
    return { mergedProducts, removedProducts, removedVariants, totalColorways };
  });

export const getReports = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ from: z.string().optional(), to: z.string().optional() }))
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.canViewFinancials) throw denied("You do not have access to financial reports.");
    const client = svc;
    const query = { status: "completed" };
    if (data.from || data.to) {
      query.sale_date = {};
      if (data.from) query.sale_date.$gte = data.from;
      if (data.to) query.sale_date.$lte = data.to;
    } else {
      // All Time never counts a sale dated in the future.
      query.sale_date = { $lte: todayISO() };
    }
    const sales = arr(
      await client.entities.Sale.filter(query, { sort: "-sale_date", limit: 2000 }),
    );

    const revenue = sales.reduce((s, x) => s + (Number(x.sale_price) || 0) * (Number(x.quantity) || 0), 0);
    const cogs = sales.reduce((s, x) => s + (Number(x.cost_at_sale) || 0) * (Number(x.quantity) || 0), 0);
    const units = sales.reduce((s, x) => s + (Number(x.quantity) || 0), 0);

    const byProduct = new Map();
    const byMember = new Map();
    for (const sale of sales) {
      const key = sale.product_name || "Unknown";
      const current = byProduct.get(key) ?? { name: key, units: 0, revenue: 0 };
      current.units += Number(sale.quantity) || 0;
      current.revenue += (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0);
      byProduct.set(key, current);

      const member = sale.recorded_by || "Unknown";
      const m = byMember.get(member) ?? { name: member, sales: 0, revenue: 0 };
      m.sales += 1;
      m.revenue += (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0);
      byMember.set(member, m);
    }

    const byDay = new Map();
    for (const sale of sales) {
      const day = sale.sale_date || "unknown";
      const current = byDay.get(day) ?? { date: day, revenue: 0, profit: 0, units: 0 };
      current.revenue += (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0);
      current.profit += Number(sale.gross_profit) || 0;
      current.units += Number(sale.quantity) || 0;
      byDay.set(day, current);
    }

    const orderCount = new Set(sales.map((sale) => sale.order_id || sale.id)).size;

    return {
      revenue,
      cogs,
      grossProfit: revenue - cogs,
      saleCount: sales.length,
      orderCount,
      units,
      averageOrder: orderCount ? revenue / orderCount : 0,
      bestSellers: [...byProduct.values()].sort((a, b) => b.units - a.units).slice(0, 6),
      byMember: [...byMember.values()].sort((a, b) => b.revenue - a.revenue),
      daily: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
      sales: sales.slice(0, 50),
    };
  });

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Who you're about to meet: past orders, the size they usually take, and whether
// they have stood you up before.
export const getBuyerHistory = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .validator(z.object({ name: z.string().min(2).max(80) }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    // Prefix match, so typing "Jor" already finds "Jordan B." without lumping
    // together every buyer whose name happens to contain those letters.
    const term = `^${escapeRegex(data.name.trim())}`;
    const [sales, meetups] = await Promise.all([
      client.entities.Sale.filter(
        { customer_name: { $regex: term, $options: "i" }, status: "completed" },
        { limit: 300 },
      ),
      client.entities.Meetup.filter({ customer_name: { $regex: term, $options: "i" } }, { limit: 300 }),
    ]);

    const saleRows = arr(sales);
    const meetupRows = arr(meetups);

    const sizeCounts = new Map();
    const bump = (size) => {
      const key = String(size ?? "").trim();
      if (!key) return;
      sizeCounts.set(key, (sizeCounts.get(key) || 0) + 1);
    };
    for (const sale of saleRows) bump(sale.size);
    for (const meetup of meetupRows) for (const item of meetup.items ?? []) bump(item.size);

    const dates = [
      ...saleRows.map((sale) => sale.sale_date),
      ...meetupRows.filter((meetup) => meetup.status === "Completed").map((meetup) => meetup.date),
    ]
      .filter(Boolean)
      .sort();

    const result = {
      checked: true,
      meetups: meetupRows.length,
      orders: new Set(saleRows.map((sale) => sale.order_id || sale.id)).size,
      spent: saleRows.reduce(
        (sum, sale) => sum + (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0),
        0,
      ),
      usualSize: [...sizeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
      last: dates[dates.length - 1] ?? "",
      usualPayment:
        [...[...saleRows, ...meetupRows].reduce((map, row) => {
          const key = String(row.payment_method || "").trim();
          if (key) map.set(key, (map.get(key) || 0) + 1);
          return map;
        }, new Map()).entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
      noShows: meetupRows.filter((meetup) => meetup.status === "No-show").length,
      canceled: meetupRows.filter((meetup) => meetup.status === "Canceled").length,
      sizes: [...sizeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([size]) => size),
      items: saleRows.reduce((sum, sale) => sum + (Number(sale.quantity) || 0), 0),
      lastItem: (() => {
        const latest = [...saleRows].sort((a, b) => String(a.sale_date || "").localeCompare(String(b.sale_date || ""))).pop();
        if (!latest) return "";
        return [latest.product_name, latest.color, latest.size ? "Size " + latest.size : ""].filter(Boolean).join(" · ");
      })(),
    };
    // Spend is financial: Partners never receive it.
    if (!staffProfile(context.user).canViewFinancials) delete result.spent;
    return result;
  });

// The nightly close-out: what came in by cash vs. app, and what is still owed.
export const getSettleUp = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    const profile = requireTeam(context.user);
    if (!profile.canViewFinancials) throw denied("You do not have access to financial reports.");
    const client = svc;
    const day = todayISO();
    const [sales, meetups] = await Promise.all([
      client.entities.Sale.filter({ sale_date: day, status: "completed" }, { limit: 500 }),
      client.entities.Meetup.filter({ date: day }, { limit: 200 }),
    ]);

    const byMethod = new Map();
    let pendingTotal = 0;
    let pendingCount = 0;
    for (const sale of arr(sales)) {
      const amount = (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0);
      if (sale.payment_status === "Pending") {
        pendingTotal += amount;
        pendingCount += 1;
        continue;
      }
      const key = sale.payment_method || "Other";
      const current = byMethod.get(key) ?? { method: key, amount: 0, units: 0 };
      current.amount += amount;
      current.units += Number(sale.quantity) || 0;
      byMethod.set(key, current);
    }

    const methods = [...byMethod.values()].sort((a, b) => b.amount - a.amount);
    const cash = methods.filter((m) => m.method === "Cash").reduce((sum, m) => sum + m.amount, 0);
    const digital = methods.filter((m) => m.method !== "Cash").reduce((sum, m) => sum + m.amount, 0);

    const unpaid = arr(meetups)
      .filter(
        (meetup) =>
          meetup.payment_status !== "Paid" &&
          !meetup.sale_order_id &&
          !["Canceled", "No-show"].includes(meetup.status),
      )
      .map((meetup) => ({
        id: meetup.id,
        customer_name: meetup.customer_name,
        time: meetup.time || "",
        total: (meetup.items ?? []).reduce(
          (sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1),
          0,
        ),
      }));

    return {
      day,
      methods,
      cash,
      digital,
      total: cash + digital,
      units: methods.reduce((sum, method) => sum + method.units, 0),
      pendingTotal,
      pendingCount,
      unpaid,
      unpaidTotal: unpaid.reduce((sum, meetup) => sum + meetup.total, 0),
    };
  });

// Sizes that actually sell but are down to nothing, judged on the last 30 days.
export const getRestockNeeds = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    requireTeam(context.user);
    const client = svc;
    const since = addDaysISO(todayISO(), -30);
    const [sales, products, variants, meetups] = await Promise.all([
      client.entities.Sale.filter({ status: "completed", sale_date: { $gte: since } }, { limit: 2000 }),
      client.entities.Product.list({ limit: 5000 }),
      client.entities.ProductVariant.list({ limit: 20000 }),
      client.entities.Meetup.filter({ status: { $in: HOLDS_STOCK } }, { limit: 1000 }),
    ]);

    const sold = new Map();
    for (const sale of arr(sales)) {
      if (!sale.variant_id) continue;
      sold.set(sale.variant_id, (sold.get(sale.variant_id) || 0) + (Number(sale.quantity) || 0));
    }

    const holds = holdsByVariant(arr(meetups));
    const productById = new Map(arr(products).map((product) => [product.id, product]));

    const rows = [];
    const hidden = [];
    for (const variant of arr(variants)) {
      const product = productById.get(variant.product_id);
      if (!product) continue;
      const sold30 = sold.get(variant.id) || 0;
      if (sold30 === 0) continue;
      const onHand = Number(variant.quantity) || 0;
      const held = holds.get(variant.id) || 0;
      const available = onHand - held;
      const threshold = Number(product.low_stock_threshold) || 1;
      if (available > threshold) continue;
      const row = {
        variant_id: variant.id,
        product_id: product.id,
        product_name: product.name,
        brand: product.brand || "",
        color: variant.color || product.color || "",
        size: String(variant.size ?? ""),
        available: Math.max(0, available),
        onHand,
        reserved: held,
        sold30,
        target_qty: Number(variant.target_qty) || 0,
      };
      // A size marked "not restocking" stays out of the list but is still
      // reachable, so it can always be put back.
      if (variant.ignore_low_stock) hidden.push(row);
      else rows.push(row);
    }

    const byNeed = (a, b) => b.sold30 - a.sold30 || a.available - b.available;
    return {
      rows: rows.sort(byNeed).slice(0, 100),
      hidden: hidden.sort(byNeed).slice(0, 100),
    };
  });

export const logClientActivity = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ action: z.string().min(1), entity: z.string().optional(), record_id: z.string().optional(), details: z.string().optional() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    await logActivity(svc, context.user, data.action, data.entity, data.record_id, data.details);
    return { ok: true };
  });

// Branding is locked: the app always shows MidMo Sneakers, whoever is signed in.
export const LOCKED_SHOP_NAME = "MidMo Sneakers";
export const LOCKED_SHOP_TAGLINE = "Buy, Sell, Trade";

export const getBusinessSettings = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    requireTeam(context.user);
    const settings = await getSettings(svc);
    const rawLock = Number(settings?.auto_lock_seconds);
    const auto_lock_seconds = [0, 15, 60, 300].includes(rawLock) ? rawLock : 15;
    return {
      id: settings?.id ?? null,
      low_stock_threshold: Number(settings?.low_stock_threshold ?? 1),
      // Branding is fixed to MidMo Sneakers; any leftover DB values are ignored.
      shop_name: LOCKED_SHOP_NAME,
      shop_tagline: LOCKED_SHOP_TAGLINE,
      auto_lock_seconds,
      shop_logo: "",
      accent_color: "",
    };
  });

export const saveBusinessSettings = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      low_stock_threshold: z.coerce.number().int().min(0).max(1000),
      auto_lock_seconds: z.coerce.number().int().refine((v) => [0, 15, 60, 300].includes(v), "Invalid auto-lock option.").optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can change shop settings.");
    const client = svc;
    const settings = await getSettings(client);
    const patch = { low_stock_threshold: data.low_stock_threshold };
    // Branding fields (shop name, tagline, logo, accent color) are locked and ignored.
    if (data.auto_lock_seconds !== undefined) patch.auto_lock_seconds = data.auto_lock_seconds;
    const saved = settings
      ? await client.entities.Settings.update(settings.id, patch)
      : await client.entities.Settings.create(patch);
    await logActivity(
      client,
      context.user,
      "Settings updated",
      "Settings",
      saved.id,
      `Low stock threshold: ${data.low_stock_threshold}`,
    );
    const savedLock = Number(saved.auto_lock_seconds);
    return {
      id: saved.id,
      low_stock_threshold: Number(saved.low_stock_threshold),
      shop_name: LOCKED_SHOP_NAME,
      shop_tagline: LOCKED_SHOP_TAGLINE,
      auto_lock_seconds: [0, 15, 60, 300].includes(savedLock) ? savedLock : 15,
      shop_logo: "",
      accent_color: "",
    };
  });

export const quickRestock = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ variant_id: z.string(), delta: z.coerce.number().int().min(-10000).max(10000) }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    if (data.delta === 0) throw new Error("Nothing to change.");
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
      const variant = await client.entities.ProductVariant.get(data.variant_id);
      const product = await client.entities.Product.get(variant.product_id).catch(() => null);
      const before = Number(variant.quantity) || 0;
      const after = Math.max(0, before + data.delta);
      if (after === before) throw new Error("That size is already at 0.");

      const holds = await loadHolds(client);
      const reserved = holds.get(variant.id) || 0;
      if (after < reserved) {
        throw new Error(
          `Can't set Size ${variant.size} to ${after} — ${reserved} ${reserved === 1 ? "is" : "are"} reserved for an active meetup. Cancel or change the meetup first.`,
        );
      }

      // Stock coming back in clears the "not restocking" flag on its own.
      const patch = { quantity: after };
      if (after > 0 && variant.ignore_low_stock) patch.ignore_low_stock = false;
      await client.entities.ProductVariant.update(variant.id, patch);
      await recomputeProduct(client, variant.product_id, holds);

      const moved = after - before;
      const cost = Number(product?.cost) || 0;
      // Only positive additions create a Restock entry; downward count corrections
      // are logged to Activity so restock totals and costs stay accurate.
      if (moved > 0) {
        await client.entities.Restock.create({
          product_id: variant.product_id,
          product_name: product?.name || "",
          variant_id: variant.id,
          size: String(variant.size),
          supplier: product?.supplier || "",
          quantity: moved,
          cost_per_unit: cost,
          total_cost: moved * cost,
          order_date: todayISO(),
          status: "Received",
          received_by: context.user.full_name || context.user.email,
          received_date: todayISO(),
          notes: `Quick restock: ${before} → ${after}`,
        });
      }
      await logActivity(
        client,
        context.user,
        "Stock adjusted",
        "ProductVariant",
        variant.id,
        `${product?.name || "Item"} size ${variant.size}: ${before} → ${after}`,
      );
      return { quantity: after, ignore_low_stock: Boolean(patch.ignore_low_stock ?? variant.ignore_low_stock) };
    });
  });

// "Not restocking" is a per-size decision: the size drops off the running-low
// list until stock is added back, which clears the flag on its own.
export const setRestockFlag = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ variant_id: z.string(), ignored: z.boolean() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const variant = await client.entities.ProductVariant.get(data.variant_id).catch(() => null);
    if (!variant) throw new Error("That size is no longer in inventory.");
    await client.entities.ProductVariant.update(variant.id, { ignore_low_stock: data.ignored });
    await logActivity(
      client,
      context.user,
      data.ignored ? "Size marked not restocking" : "Size back on restock list",
      "ProductVariant",
      variant.id,
      `Size ${variant.size}`,
    );
    return { id: variant.id, ignore_low_stock: data.ignored };
  });

// Only a size with nothing on hand and nothing held for a meetup can go. Sales
// keep their own copy of the product name and size, so history is untouched.
export const deleteVariant = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ variant_id: z.string() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const variant = await client.entities.ProductVariant.get(data.variant_id).catch(() => null);
    if (!variant) throw new Error("That size is no longer in inventory.");
    const holds = await loadHolds(client);
    if ((Number(variant.quantity) || 0) > 0 || (holds.get(variant.id) || 0) > 0) {
      throw new Error("Only a size with 0 on hand and 0 reserved can be removed.");
    }
    const product = await client.entities.Product.get(variant.product_id).catch(() => null);
    await client.entities.ProductVariant.delete(variant.id);
    await recomputeProduct(client, variant.product_id, holds);
    const remaining = arr(
      await client.entities.ProductVariant.filter({ product_id: variant.product_id }, { limit: 500 }),
    ).length;
    await logActivity(
      client,
      context.user,
      "Size removed",
      "ProductVariant",
      variant.id,
      `${product?.name || "Item"} · size ${variant.size}`,
    );
    // The caller is told when that was the colorway's last size, so it can offer
    // to clear the empty colorway too.
    return {
      ok: true,
      product_id: variant.product_id,
      product_name: product?.name ?? "",
      remaining,
    };
  });

export const markOrderPaid = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ order_id: z.string() }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    await client.entities.Sale.updateMany({ order_id: data.order_id }, { $set: { payment_status: "Paid" } });
    const meetups = arr(await client.entities.Meetup.filter({ sale_order_id: data.order_id }, { limit: 5 }));
    for (const meetup of meetups) {
      await client.entities.Meetup.update(meetup.id, { payment_status: "Paid" });
    }
    await logActivity(client, context.user, "Order marked paid", "Sale", data.order_id, "");
    return { ok: true };
  });

export const updateOrder = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      order_id: z.string(),
      customer_name: z.string().optional(),
      notes: z.string().optional(),
      payment_method: z.string().optional(),
      payment_status: z.string().optional(),
      sale_date: z.string().optional(),
      prices: z.array(z.object({ id: z.string(), sale_price: z.coerce.number().min(0) })).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const sales = arr(await client.entities.Sale.filter({ order_id: data.order_id }, { limit: 100 }));
    if (sales.length === 0) throw new Error("That order no longer exists.");

    const shared = {};
    if (data.customer_name !== undefined) shared.customer_name = data.customer_name;
    if (data.notes !== undefined) shared.notes = data.notes;
    if (data.payment_method) shared.payment_method = data.payment_method;
    if (data.payment_status) shared.payment_status = data.payment_status;
    if (data.sale_date) shared.sale_date = data.sale_date;

    if (Object.keys(shared).length > 0) {
      await client.entities.Sale.updateMany({ order_id: data.order_id }, { $set: shared });
    }

    for (const entry of data.prices ?? []) {
      const sale = sales.find((row) => row.id === entry.id);
      if (!sale) continue;
      const cost = Number(sale.cost_at_sale) || 0;
      await client.entities.Sale.update(sale.id, {
        sale_price: entry.sale_price,
        gross_profit: (entry.sale_price - cost) * (Number(sale.quantity) || 0),
      });
    }

    const meetupPatch = {};
    if (data.payment_status) meetupPatch.payment_status = data.payment_status === "Paid" ? "Paid" : "Unpaid";
    if (data.payment_method) meetupPatch.payment_method = data.payment_method;
    if (data.sale_date) meetupPatch.date = data.sale_date;
    if (data.customer_name !== undefined) meetupPatch.customer_name = data.customer_name || "Walk-in";
    if (data.notes !== undefined) meetupPatch.notes = data.notes;
    if (Object.keys(meetupPatch).length > 0) {
      const meetups = arr(await client.entities.Meetup.filter({ sale_order_id: data.order_id }, { limit: 5 }));
      for (const meetup of meetups) {
        await client.entities.Meetup.update(meetup.id, meetupPatch);
      }
    }

    await logActivity(client, context.user, "Sale edited", "Sale", data.order_id, Object.keys(shared).join(", "));
    return { ok: true };
  });
// ---------------------------------------------------------------------------
// Whole-style management and fast bulk deletes.

const styleKeyOf = (product) => [norm(product?.name), norm(product?.brand)].join("|");
const idList = z.array(z.string().min(1)).min(1).max(5000);

async function loadProductsByIds(client, ids) {
  const unique = [...new Set(ids)];
  return arr(await client.entities.Product.filter({ id: { $in: unique } }, { limit: 5000 }));
}

async function loadVariantsOf(client, productIds) {
  if (!productIds.length) return [];
  return arr(await client.entities.ProductVariant.filter({ product_id: { $in: productIds } }, { limit: 20000 }));
}

// Every colorway of one style (same name + brand), found from any one of them.
async function styleMembers(client, productId) {
  const seed = await client.entities.Product.get(productId).catch(() => null);
  if (!seed) throw new Error("That style is no longer in inventory.");
  const key = styleKeyOf(seed);
  const all = arr(await client.entities.Product.list({ limit: 5000 }));
  return { seed, members: all.filter((p) => styleKeyOf(p) === key) };
}

// Changes style-wide details on every colorway of a style in one statement.
export const updateStyleBulk = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      product_id: z.string().min(1),
      name: z.string().trim().min(1).optional(),
      brand: z.string().trim().min(1).optional(),
      category: z.string().trim().min(1).optional(),
      visibility: z.enum(["public", "hidden"]).optional(),
      price: z.coerce.number().min(0).optional(),
      cost: z.coerce.number().min(0).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    const client = svc;
    const { members } = await styleMembers(client, data.product_id);
    const patch = {};
    for (const field of ["name", "brand", "category", "visibility", "price"]) {
      if (data[field] !== undefined) patch[field] = data[field];
    }
    // Cost is a financial field: anyone without financial access can neither
    // see it nor change it, whatever the request contains.
    if (data.cost !== undefined && profile.canViewFinancials) patch.cost = data.cost;
    if (Object.keys(patch).length === 0) return { updated: 0 };
    const ids = members.map((p) => p.id);
    const res = await client.entities.Product.updateMany({ id: { $in: ids } }, { $set: patch });
    await logActivity(
      client,
      context.user,
      "Style updated",
      "Product",
      data.product_id,
      (members[0]?.name || "Style") + " · " + ids.length + " colorways · " + Object.entries(patch)
        .map(([k, v]) => k + ": " + v)
        .join(", "),
    );
    return { updated: res.updated, ids };
  });

// Changes the price (and, for people with financial access, the cost) of ONE
// colorway. Only those two fields are written, so photos, sizes, description,
// SKU, visibility and everything else stay exactly as they were.
export const updateColorwayPricing = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      product_id: z.string().min(1),
      price: z.coerce.number().min(0).optional(),
      cost: z.coerce.number().min(0).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    const client = svc;
    const patch = {};
    if (data.price !== undefined) patch.price = Math.round(data.price * 100) / 100;
    // Cost is a financial field: anyone without financial access can neither
    // see it nor change it, whatever the request contains.
    if (data.cost !== undefined && profile.canViewFinancials) patch.cost = Math.round(data.cost * 100) / 100;
    const before = await client.entities.Product.get(data.product_id);
    if (Object.keys(patch).length === 0) return { ok: true, id: data.product_id };
    const product = await client.entities.Product.update(data.product_id, patch);
    await logActivity(
      client,
      context.user,
      "Pricing updated",
      "Product",
      data.product_id,
      [before?.name, before?.color].filter(Boolean).join(" · ") +
        " · " +
        Object.entries(patch)
          .map(([k, v]) => k + ": " + v)
          .join(", "),
    );
    return { ok: true, id: product.id, price: product.price };
  });

// Sets exact on-hand counts for several sizes at once (typed quantities and
// "Zero out").
export const setVariantQuantities = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      items: z.array(z.object({ variant_id: z.string().min(1), quantity: z.coerce.number().int().min(0).max(100000) })).min(1).max(2000),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
      const wanted = new Map(data.items.map((item) => [item.variant_id, item.quantity]));
      const variants = arr(
        await client.entities.ProductVariant.filter({ id: { $in: [...wanted.keys()] } }, { limit: 5000 }),
      );
      const holds = await loadHolds(client);
      for (const variant of variants) {
        const next = wanted.get(variant.id);
        const before = Number(variant.quantity) || 0;
        if (next === undefined || next === before) continue;
        const reserved = holds.get(variant.id) || 0;
        if (next < reserved) {
          throw new Error(
            `Can't set Size ${variant.size} to ${next} — ${reserved} ${reserved === 1 ? "is" : "are"} reserved for an active meetup. Cancel or change the meetup first.`,
          );
        }
      }
      let changed = 0;
      const touched = new Set();
      for (const variant of variants) {
        const next = wanted.get(variant.id);
        const before = Number(variant.quantity) || 0;
        if (next === undefined || next === before) continue;
        const patch = { quantity: next };
        if (next > 0 && variant.ignore_low_stock) patch.ignore_low_stock = false;
        await client.entities.ProductVariant.update(variant.id, patch);
        changed += 1;
        touched.add(variant.product_id);
      }
      if (touched.size) {
        for (const productId of touched) await recomputeProduct(client, productId, holds);
        await logActivity(
          client,
          context.user,
          "Stock adjusted",
          "ProductVariant",
          "",
          changed + (changed === 1 ? " size" : " sizes") + " set from the style view",
        );
      }
      return { changed };
    });
  });

// Adds another colorway to a style, copying the style's details (and cost)
// from an existing colorway so nothing has to be typed twice.
export const addStyleColorway = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      product_id: z.string().min(1),
      color: z.string().trim().min(1).max(200),
      price: z.coerce.number().min(0).optional(),
      sizes: z
        .array(z.object({ size: z.string().trim().min(1).max(40), quantity: z.coerce.number().int().min(0).max(100000) }))
        .max(100)
        .optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const { seed, members } = await styleMembers(client, data.product_id);
    const memberIds = members.map((p) => p.id);
    const existingVariants = await loadVariantsOf(client, memberIds);
    const taken = new Set([...members.map((p) => norm(p.color)), ...existingVariants.map((v) => norm(v.color))]);
    if (taken.has(norm(data.color))) throw new Error(seed.name + ' already has a "' + data.color + '" colorway.');

    const sizes = [];
    for (const entry of data.sizes ?? []) {
      if (!sizes.some((s) => norm(s.size) === norm(entry.size))) sizes.push(entry);
    }
    const onHand = sizes.reduce((s, x) => s + (Number(x.quantity) || 0), 0);
    const product = await client.entities.Product.create({
      name: seed.name,
      brand: seed.brand,
      category: seed.category || "Sneakers",
      model: seed.model || "",
      color: data.color,
      condition: seed.condition || "",
      description: "",
      sku: "",
      cost: Number(seed.cost) || 0,
      price: data.price ?? (Number(seed.price) || 0),
      visibility: seed.visibility === "hidden" ? "hidden" : "public",
      images: [],
      availability: onHand > 0 ? "available" : "sold",
    });
    for (const entry of sizes) {
      await client.entities.ProductVariant.create({
        product_id: product.id,
        size: entry.size,
        color: data.color,
        sku: "",
        quantity: Number(entry.quantity) || 0,
        sold: 0,
      });
    }
    await logActivity(client, context.user, "Product added", "Product", product.id, seed.name + " · " + seed.brand + " · " + data.color);
    return { id: product.id };
  });

// Adds one size to a colorway.
export const addStyleSize = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      product_id: z.string().min(1),
      size: z.string().trim().min(1).max(40),
      quantity: z.coerce.number().int().min(0).max(100000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const product = await client.entities.Product.get(data.product_id).catch(() => null);
    if (!product) throw new Error("That colorway is no longer in inventory.");
    const existing = arr(await client.entities.ProductVariant.filter({ product_id: product.id }, { limit: 500 }));
    if (existing.some((v) => norm(v.size) === norm(data.size))) {
      throw new Error(product.name + " · " + (product.color || "Default") + " already has size " + data.size + ".");
    }
    const variant = await client.entities.ProductVariant.create({
      product_id: product.id,
      size: data.size,
      color: product.color || existing[0]?.color || "",
      sku: "",
      quantity: Number(data.quantity) || 0,
      sold: 0,
    });
    await recomputeProduct(client, product.id);
    await logActivity(client, context.user, "Size added", "ProductVariant", variant.id, product.name + " · size " + data.size);
    return { id: variant.id };
  });

// Deletes many colorways (and all their sizes) with two set-based statements,
// exactly like deleteProduct does one at a time: owner only, and sales and
// meetups keep their own records.
export const deleteProductsBulk = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ ids: idList }))
  .handler(async ({ data, context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can delete products.");
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
      const products = await loadProductsByIds(client, data.ids);
      if (!products.length) return { colorways: 0, sizes: 0, styles: 0 };
      const ids = products.map((p) => p.id);
      const variants = await loadVariantsOf(client, ids);
      const holds = await loadHolds(client);
      const byProduct = new Map(products.map((p) => [p.id, p]));
      const blockedIds = new Set();
      for (const v of variants) {
        if ((holds.get(v.id) || 0) > 0) blockedIds.add(v.product_id);
      }
      if (blockedIds.size > 0) {
        const names = [...blockedIds].map((id) => {
          const p = byProduct.get(id);
          return p ? p.name + (p.color ? " (" + p.color + ")" : "") : id;
        });
        const shown = names.slice(0, 3).join(", ");
        const extra = names.length > 3 ? ` and ${names.length - 3} more` : "";
        throw new Error(
          `Can't delete ${shown}${extra} — active meetup holds exist. Cancel or complete those meetups first.`,
        );
      }
      await archiveToTrash(
        client,
        context.user,
        products.map((p) => ({ product: p, variants: variants.filter((v) => v.product_id === p.id) })),
      );
      await client.entities.ProductVariant.deleteMany({ product_id: { $in: ids } });
      await client.entities.Product.deleteMany({ id: { $in: ids } });
      const styles = new Set(products.map(styleKeyOf)).size;
      const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
      await logActivity(
        client,
        context.user,
        "Bulk inventory deleted",
        "Product",
        "",
        "Deleted " + plural(ids.length, "colorway") + " (" + plural(variants.length, "size") + ") across " + plural(styles, "style"),
      );
      return { colorways: ids.length, sizes: variants.length, styles };
    });
  });

// Removes several sizes at once. Same rule as removing one size: only a size
// with 0 on hand and 0 reserved can go.
export const deleteVariantsBulk = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ ids: idList }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const variants = arr(
      await client.entities.ProductVariant.filter({ id: { $in: [...new Set(data.ids)] } }, { limit: 5000 }),
    );
    if (!variants.length) return { deleted: 0, skipped: 0 };
    const holds = await loadHolds(client);
    const removable = variants.filter((v) => (Number(v.quantity) || 0) === 0 && !(holds.get(v.id) > 0));
    if (removable.length) {
      await client.entities.ProductVariant.deleteMany({ id: { $in: removable.map((v) => v.id) } });
      for (const productId of new Set(removable.map((v) => v.product_id))) {
        await recomputeProduct(client, productId, holds);
      }
      await logActivity(
        client,
        context.user,
        "Sizes removed",
        "ProductVariant",
        "",
        removable.length + " empty size" + (removable.length === 1 ? "" : "s") + " removed",
      );
    }
    return { deleted: removable.length, skipped: variants.length - removable.length };
  });

// Copies one colorway (its sizes, price and cost) into a new color of the same
// style. Quantities start at 0 unless "copy quantities" is picked, so a new
// color drop never doubles stock by accident. Anyone on the team can do this,
// like adding a colorway; the source cost is copied on the server only and is
// never part of the reply, so a Partner never learns it.
export const duplicateColorway = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      product_id: z.string().min(1),
      color: z.string().trim().min(1, "Type a name for the new color.").max(200),
      copy_quantities: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const client = svc;
    const source = await client.entities.Product.get(data.product_id).catch(() => null);
    if (!source) throw new Error("That colorway is no longer in inventory.");
    const { members } = await styleMembers(client, source.id);
    const memberIds = members.map((p) => p.id);
    const styleVariants = await loadVariantsOf(client, memberIds);
    const taken = new Set([...members.map((p) => norm(p.color)), ...styleVariants.map((v) => norm(v.color))]);
    if (taken.has(norm(data.color))) throw new Error(source.name + ' already has a "' + data.color + '" colorway.');

    const sourceVariants = styleVariants
      .filter((v) => v.product_id === source.id)
      .sort((a, b) => (parseFloat(a.size) || 0) - (parseFloat(b.size) || 0));
    const sizes = [];
    for (const v of sourceVariants) {
      if (!sizes.some((x) => norm(x.size) === norm(v.size))) sizes.push(v);
    }
    const qtyOf = (v) => (data.copy_quantities ? Math.max(0, Number(v.quantity) || 0) : 0);
    const onHand = sizes.reduce((sum, v) => sum + qtyOf(v), 0);
    const product = await client.entities.Product.create({
      name: source.name,
      brand: source.brand,
      category: source.category || "Sneakers",
      model: source.model || "",
      color: data.color,
      condition: source.condition || "",
      description: "",
      sku: "",
      cost: Number(source.cost) || 0,
      price: Number(source.price) || 0,
      visibility: source.visibility === "hidden" ? "hidden" : "public",
      images: [],
      availability: onHand > 0 ? "available" : "sold",
    });
    for (const v of sizes) {
      await client.entities.ProductVariant.create({
        product_id: product.id,
        size: String(v.size),
        color: data.color,
        sku: "",
        quantity: qtyOf(v),
        sold: 0,
      });
    }
    await logActivity(
      client,
      context.user,
      "Colorway duplicated",
      "Product",
      product.id,
      source.name + " · " + (source.color || "Default") + " → " + data.color + " · " + sizes.length + " sizes" +
        (data.copy_quantities ? " with quantities" : " at 0"),
    );
    return { id: product.id, color: data.color, sizes: sizes.length };
  });

// ---------------------------------------------------------------------------
// Only normal web links can be used as photos.
function safePhotoUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > 2000) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? raw : "";
  } catch {
    return "";
  }
}

// Spreadsheet export of the current inventory (Import dialog + Settings backup).
// One row per size. Cost is only included for people with financial access.
// ---------------------------------------------------------------------------
export const exportInventorySheet = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    requireTeam(context.user);
    const profile = staffProfile(context.user);
    const withCost = Boolean(profile.canViewFinancials);
    const client = svc;
    const [products, variants, settings] = await Promise.all([
      client.entities.Product.list({ limit: 5000 }),
      client.entities.ProductVariant.list({ limit: 20000 }),
      getSettings(client),
    ]);
    const byProduct = new Map();
    for (const v of arr(variants)) {
      if (!byProduct.has(v.product_id)) byProduct.set(v.product_id, []);
      byProduct.get(v.product_id).push(v);
    }
    const rows = [];
    for (const p of arr(products)) {
      const list = byProduct.get(p.id) ?? [];
      const base = {
        style: p.name || "",
        brand: p.brand || "",
        category: p.category || "",
        color: p.color || "",
        price: Number(p.price) || 0,
        notes: p.description || "",
        // Main photo of this color (the first one). Extra photos stay in the app.
        photo: Array.isArray(p.images) ? String(p.images.find((u) => typeof u === "string" && u.trim()) || "") : "",
      };
      if (withCost) base.cost = Number(p.cost) || 0;
      if (list.length === 0) {
        rows.push({ ...base, size: "", quantity: 0, sku: p.sku || "" });
        continue;
      }
      for (const v of list) {
        rows.push({
          ...base,
          color: v.color || p.color || "",
          size: String(v.size ?? ""),
          quantity: Number(v.quantity) || 0,
          sku: v.sku || p.sku || "",
        });
      }
    }
    const text = (x) => String(x ?? "");
    rows.sort(
      (a, b) =>
        text(a.brand).localeCompare(text(b.brand), "en", { sensitivity: "base", numeric: true }) ||
        text(a.style).localeCompare(text(b.style), "en", { sensitivity: "base", numeric: true }) ||
        text(a.color).localeCompare(text(b.color), "en", { sensitivity: "base", numeric: true }) ||
        text(a.size).localeCompare(text(b.size), "en", { sensitivity: "base", numeric: true }),
    );
    return {
      rows,
      withCost,
      shop_name: LOCKED_SHOP_NAME,
    };
  });

// Owner-only sales backup (CSV built in the browser).
export const exportSalesBackup = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    const profile = requireTeam(context.user);
    if (!profile.isOwner) throw denied("Only the owner can download backups.");
    const sales = arr(await svc.entities.Sale.list({ sort: "-sale_date", limit: 20000 }));
    return sales.map((s) => ({
      sale_date: s.sale_date || "",
      order_id: s.order_id || "",
      customer_name: s.customer_name || "",
      product_name: s.product_name || "",
      brand: s.brand || "",
      color: s.color || "",
      size: s.size || "",
      quantity: Number(s.quantity) || 0,
      sale_price: Number(s.sale_price) || 0,
      cost_at_sale: Number(s.cost_at_sale) || 0,
      gross_profit: Number(s.gross_profit) || 0,
      payment_method: s.payment_method || "",
      status: s.status || "",
      notes: s.notes || "",
    }));
  });

// Before importing: how many rows are new, would change, or already match.
export const previewInventoryImport = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      rows: z
        .array(
          z.object({
            name: z.string().min(1),
            brand: z.string().min(1),
            size: z.string().min(1),
            color: z.string().optional(),
            quantity: z.coerce.number().min(0),
            price: z.coerce.number().min(0),
            cost: z.coerce.number().min(0).optional(),
            photo_url: z.string().max(2000).optional(),
          }),
        )
        .min(1)
        .max(20000),
      mode: z.enum(["set", "add"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const canCost = Boolean(staffProfile(context.user).canViewFinancials);
    const addMode = data.mode === "add";
    const client = svc;
    const [products, variants] = await Promise.all([
      client.entities.Product.list({ sort: "created_date", limit: 5000 }),
      client.entities.ProductVariant.list({ sort: "created_date", limit: 20000 }),
    ]);
    const productByKey = new Map();
    for (const product of [...arr(products)].sort(byOldest)) {
      const key = colorwayKey(product.name, product.brand, product.color);
      if (!productByKey.has(key)) productByKey.set(key, product);
    }
    const sizesByProduct = new Map();
    for (const variant of [...arr(variants)].sort(byOldest)) {
      if (!sizesByProduct.has(variant.product_id)) sizesByProduct.set(variant.product_id, new Map());
      const sizes = sizesByProduct.get(variant.product_id);
      if (!sizes.has(norm(variant.size))) sizes.set(norm(variant.size), variant);
    }
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let matched = 0;
    const photoKeys = new Map();
    let photosSkipped = 0;
    for (const row of data.rows) {
      const raw = String(row.photo_url ?? "").trim();
      if (!raw) continue;
      const clean = safePhotoUrl(raw);
      if (!clean) {
        photosSkipped += 1;
        continue;
      }
      const key = colorwayKey(row.name, row.brand, row.color);
      if (!photoKeys.has(key)) photoKeys.set(key, clean);
    }
    let photosToUpdate = 0;
    for (const [key, url] of photoKeys) {
      const product = productByKey.get(key);
      const current = product && Array.isArray(product.images) ? product.images.filter(Boolean) : [];
      if (!product || current[0] !== url) photosToUpdate += 1;
    }
    for (const row of data.rows) {
      const product = productByKey.get(colorwayKey(row.name, row.brand, row.color));
      const existing = product ? sizesByProduct.get(product.id)?.get(norm(row.size)) : undefined;
      if (!existing) {
        added += 1;
        continue;
      }
      matched += 1;
      if (addMode) {
        if (row.quantity > 0) updated += 1;
        else unchanged += 1;
        continue;
      }
      const qtyChanged = (Number(existing.quantity) || 0) !== row.quantity;
      const priceChanged = (Number(product.price) || 0) !== row.price;
      const costChanged = canCost && row.cost !== undefined && (Number(product.cost) || 0) !== row.cost;
      if (qtyChanged || priceChanged || costChanged) updated += 1;
      else unchanged += 1;
    }
    return { added, updated, unchanged, matched, total: data.rows.length, photosToUpdate, photosSkipped };
  });

// Universal search across styles/colors/sizes, buyers, meetups and sales.
export const globalSearch = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .validator(z.object({ q: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const q = data.q.trim().toLowerCase();
    if (q.length < 1) return { styles: [], buyers: [], meetups: [], sales: [] };
    const words = q.split(/\s+/).filter(Boolean);
    const client = svc;
    const [products, variants, meetups, sales] = await Promise.all([
      client.entities.Product.list({ limit: 5000 }),
      client.entities.ProductVariant.list({ limit: 20000 }),
      client.entities.Meetup.list({ sort: "-date", limit: 1000 }),
      client.entities.Sale.list({ sort: "-sale_date", limit: 2000 }),
    ]);
    const sizesByProduct = new Map();
    for (const v of arr(variants)) {
      if (!sizesByProduct.has(v.product_id)) sizesByProduct.set(v.product_id, []);
      sizesByProduct.get(v.product_id).push(String(v.size ?? ""));
    }
    const styles = new Map();
    for (const p of arr(products)) {
      const sizes = sizesByProduct.get(p.id) ?? [];
      const hay = [p.name, p.brand, p.category, p.model, p.color, p.sku, ...sizes.map((s) => "size " + s), ...sizes]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      const key = styleKeyOf(p);
      if (!styles.has(key)) {
        styles.set(key, { id: p.id, name: p.name || "", brand: p.brand || "", category: p.category || "", colors: 0 });
      }
      styles.get(key).colors += 1;
    }

    const buyerMap = new Map();
    const addBuyer = (name) => {
      const clean = String(name || "").trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!words.every((w) => key.includes(w))) return;
      buyerMap.set(key, clean);
    };
    for (const m of arr(meetups)) addBuyer(m.customer_name);
    for (const s of arr(sales)) addBuyer(s.customer_name);

    const meetupHits = arr(meetups)
      .filter((m) => {
        const hay = [m.customer_name, m.date, m.location, m.status, ...(m.items ?? []).map((i) => i.product_name)]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 6)
      .map((m) => ({
        id: m.id,
        customer_name: m.customer_name || "",
        date: m.date || "",
        time: m.time || "",
        status: m.status || "",
        items: (m.items ?? []).length,
      }));

    const salesSeen = new Set();
    const saleHits = [];
    for (const s of arr(sales)) {
      const orderKey = s.order_id || s.id;
      if (salesSeen.has(orderKey)) continue;
      const hay = [s.customer_name, s.product_name, s.brand, s.color, s.size, s.sale_date, s.payment_method]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      salesSeen.add(orderKey);
      saleHits.push({
        id: s.id,
        order_id: s.order_id || "",
        customer_name: s.customer_name || "",
        product_name: s.product_name || "",
        size: s.size || "",
        sale_date: s.sale_date || "",
        status: s.status || "",
      });
      if (saleHits.length >= 6) break;
    }

    return {
      styles: [...styles.values()].slice(0, 8),
      buyers: [...buyerMap.values()].slice(0, 5),
      meetups: meetupHits,
      sales: saleHits,
    };
  });

// Getting Started checklist signals (no financial data).
export const getSetupStatus = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    requireTeam(context.user);
    const client = svc;
    const [settings, products, people] = await Promise.all([
      getSettings(client),
      client.entities.Product.list({ limit: 1 }),
      client.entities.AccessPerson.list({ limit: 200 }),
    ]);
    const helpers = arr(people).filter((p) => p.active !== false && (p.staff_role ?? "partner") !== "owner");
    return {
      alertSet: Boolean(settings),
      hasInventory: arr(products).length > 0,
      helperAdded: helpers.length > 0,
    };
  });

// ---------------------------------------------------------------------------
// 7-day Trash / Undo bin for deleted colorways.
const TRASH_DAYS = 7;
const TRASH_MS = TRASH_DAYS * 86400000;

const stripRecord = (record) => {
  const { id, created_date, updated_date, ...rest } = record ?? {};
  return rest;
};

async function archiveToTrash(client, user, entries) {
  const deletedAt = nowISO();
  const by = user?.full_name || user?.email || "Owner";
  for (const { product, variants } of entries) {
    if (!product?.id) continue;
    await client.entities.TrashItem.create({
      product_id: product.id,
      product: { ...stripRecord(product), id: product.id, created_date: product.created_date ?? null },
      variants: (variants ?? []).map((v) => ({ ...stripRecord(v), id: v.id })),
      name: product.name || "",
      brand: product.brand || "",
      color: product.color || "",
      deleted_at: deletedAt,
      deleted_by: by,
    });
  }
}

async function purgeExpiredTrash(client) {
  const cutoff = new Date(Date.now() - TRASH_MS).toISOString();
  const rows = arr(await client.entities.TrashItem.list({ limit: 5000 }));
  const expired = rows.filter((row) => String(row.deleted_at || "") < cutoff);
  for (const row of expired) await client.entities.TrashItem.delete(row.id);
  return rows.filter((row) => String(row.deleted_at || "") >= cutoff);
}

function requireOwner(context, message) {
  const profile = requireTeam(context.user);
  if (!profile.isOwner) throw denied(message);
  return profile;
}

export const listTrash = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    requireOwner(context, "Only the owner can see recently deleted items.");
    const client = svc;
    const rows = await purgeExpiredTrash(client);
    return rows
      .sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)))
      .map((row) => {
        const age = Date.now() - Date.parse(row.deleted_at);
        return {
          id: row.id,
          name: row.name || row.product?.name || "Item",
          brand: row.brand || "",
          color: row.color || "",
          sizes: (row.variants ?? []).length,
          units: (row.variants ?? []).reduce((s, v) => s + (Number(v.quantity) || 0), 0),
          deleted_at: row.deleted_at,
          deleted_by: row.deleted_by || "",
          days_left: Math.max(1, Math.ceil((TRASH_MS - age) / 86400000)),
        };
      });
  });

async function restoreRecord(entity, id, data, createdDate) {
  const sql = await getSql();
  const existing = await sql.query("SELECT id FROM records WHERE entity = $1 AND id = $2", [entity, String(id)]);
  if (existing.length) return false;
  await sql.query(
    "INSERT INTO records (entity, id, data, created_date) VALUES ($1, $2, $3::jsonb, COALESCE($4::timestamptz, now()))",
    [entity, String(id), JSON.stringify(data), createdDate || null],
  );
  return true;
}

export const restoreTrashItem = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    requireOwner(context, "Only the owner can restore deleted items.");
    const client = svc;
    return withTransaction(STOCK_LOCK_KEY, async () => {
      const row = await client.entities.TrashItem.get(data.id);
      const product = row.product ?? {};
      const productId = row.product_id || product.id;
      if (!productId) throw new Error("That deleted item can't be restored.");
      const { id: _pid, created_date: created, ...productData } = product;
      const inserted = await restoreRecord("Product", productId, productData, created);
      if (!inserted) throw new Error("That item is already back in inventory.");
      for (const variant of row.variants ?? []) {
        const { id: variantId, ...variantData } = variant;
        if (variantId) await restoreRecord("ProductVariant", variantId, { ...variantData, product_id: productId }, null);
      }
      await recomputeProduct(client, productId);
      await client.entities.TrashItem.delete(row.id);
      await logActivity(client, context.user, "Product restored", "Product", productId, row.name || "");
      return { ok: true, product_id: productId };
    });
  });

export const deleteTrashItem = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    requireOwner(context, "Only the owner can empty the trash.");
    await svc.entities.TrashItem.delete(data.id);
    return { ok: true };
  });

export const emptyTrash = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    requireOwner(context, "Only the owner can empty the trash.");
    const res = await svc.entities.TrashItem.deleteMany({});
    return { deleted: res?.deleted ?? 0 };
  });

// ---------------------------------------------------------------------------
// Per-size restock target ("keep 2 of each").
export const setVariantTarget = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      variant_id: z.string().min(1),
      target_qty: z.coerce.number().int().min(0).max(10000),
    }),
  )
  .handler(async ({ data, context }) => {
    requireTeam(context.user);
    const saved = await svc.entities.ProductVariant.update(data.variant_id, { target_qty: data.target_qty });
    return { ok: true, id: saved.id, target_qty: Number(saved.target_qty) || 0 };
  });

// ---------------------------------------------------------------------------
// Owner-only end-of-day recap (Central time day).
export const getDailyRecap = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    const profile = requireTeam(context.user);
    if (!profile.canViewFinancials) throw denied("Only the owner can see the daily recap.");
    const client = svc;
    const day = todayISO();
    const [sales, meetups, products, variants, settings] = await Promise.all([
      client.entities.Sale.filter({ sale_date: day }, { limit: 2000 }),
      client.entities.Meetup.filter({ date: day }, { limit: 500 }),
      client.entities.Product.list({ limit: 5000 }),
      client.entities.ProductVariant.list({ limit: 20000 }),
      getSettings(client),
    ]);
    const done = arr(sales).filter((s) => s.status !== "reversed");
    const revenue = done.reduce((s, sale) => s + (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0), 0);
    const profit = done.reduce((s, sale) => s + (Number(sale.gross_profit) || 0), 0);
    const units = done.reduce((s, sale) => s + (Number(sale.quantity) || 0), 0);
    const byMethod = new Map();
    for (const sale of done) {
      const key = String(sale.payment_method || "Other").trim() || "Other";
      const cur = byMethod.get(key) ?? { method: key, amount: 0, units: 0 };
      cur.amount += (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0);
      cur.units += Number(sale.quantity) || 0;
      byMethod.set(key, cur);
    }
    const dayMeetups = arr(meetups);
    const countStatus = (status) => dayMeetups.filter((m) => m.status === status).length;
    const held = holdsByVariant(
      arr(await client.entities.Meetup.filter({ status: { $in: HOLDS_STOCK } }, { limit: 1000 })),
    );
    const productById = new Map(arr(products).map((p) => [p.id, p]));
    const fallback = Number(settings?.low_stock_threshold) || 1;
    let low = 0;
    let out = 0;
    for (const v of arr(variants)) {
      const product = productById.get(v.product_id);
      if (!product || v.ignore_low_stock) continue;
      const available = (Number(v.quantity) || 0) - (held.get(v.id) || 0);
      const threshold = Number(product.low_stock_threshold) || fallback;
      if (available <= 0) out += 1;
      else if (available <= threshold) low += 1;
    }
    return {
      date: day,
      revenue,
      profit,
      units,
      orders: new Set(done.map((s) => s.order_id || s.id)).size,
      methods: [...byMethod.values()].sort((a, b) => b.amount - a.amount),
      meetups: {
        completed: countStatus("Completed"),
        scheduled: dayMeetups.filter((m) => HOLDS_STOCK.includes(m.status)).length,
        noShow: countStatus("No-show"),
        canceled: countStatus("Canceled"),
      },
      lowStock: low,
      outOfStock: out,
      shop_name: LOCKED_SHOP_NAME,
    };
  });
