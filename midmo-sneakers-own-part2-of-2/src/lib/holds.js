// Reserved stock is never stored on a product size. It is read live from the
// meetups that still hold their items, so the only way a size can look reserved
// is an open meetup that actually wants it.
export const HOLDS_STOCK = ["Scheduled", "Confirmed"];

export function isOpenHold(meetup) {
  return Boolean(meetup) && HOLDS_STOCK.includes(meetup.status) && !meetup.sale_order_id;
}

export function holdsByVariant(meetups) {
  const map = new Map();
  for (const meetup of meetups ?? []) {
    if (!isOpenHold(meetup)) continue;
    for (const item of meetup.items ?? []) {
      if (!item?.variant_id) continue;
      map.set(item.variant_id, (map.get(item.variant_id) || 0) + (Number(item.quantity) || 0));
    }
  }
  return map;
}

// Copies each variant with its live reserved count attached, so every screen can
// keep reading variant.reserved while it stays computed.
export function withLiveReserved(variants, meetups) {
  const holds = holdsByVariant(meetups);
  return (variants ?? []).map((variant) => ({ ...variant, reserved: holds.get(variant.id) || 0 }));
}

// Who is holding one size right now: [{ meetup, quantity }].
export function holdsFor(meetups, variantId) {
  return (meetups ?? [])
    .filter((meetup) => isOpenHold(meetup) && (meetup.items ?? []).some((item) => item?.variant_id === variantId))
    .map((meetup) => ({
      meetup,
      quantity: (meetup.items ?? [])
        .filter((item) => item?.variant_id === variantId)
        .reduce((sum, item) => sum + (Number(item.quantity) || 0), 0),
    }));
}