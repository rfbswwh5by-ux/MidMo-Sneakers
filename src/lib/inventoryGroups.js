import { availableOf } from "@/lib/db";

// One style per product name + brand, with its colors and each color's sizes.
export function buildGroups(rows) {
  const groups = new Map();

  for (const row of rows) {
    const key = `${String(row.product.name || "").trim().toLowerCase()}|${String(row.product.brand || "").trim().toLowerCase()}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        name: row.product.name,
        brand: row.product.brand || "",
        category: row.product.category || "",
        image: row.product.images?.[0] || "",
        price: Number(row.product.price) || 0,
        priceMin: Number(row.product.price) || 0,
        priceMax: Number(row.product.price) || 0,
        available: 0,
        onHand: 0,
        reserved: 0,
        colors: new Map(),
      };
      groups.set(key, group);
    }

    const price = Number(row.product.price) || 0;
    group.available += row.available;
    group.onHand += row.onHand;
    group.reserved += row.variants.reduce((sum, v) => sum + (Number(v.reserved) || 0), 0);
    group.price = Math.max(group.price, price);
    group.priceMin = Math.min(group.priceMin, price);
    group.priceMax = Math.max(group.priceMax, price);
    if (!group.image && row.product.images?.[0]) group.image = row.product.images[0];

    for (const variant of row.variants) {
      const label = String(variant.color || row.product.color || "Default").trim() || "Default";
      const colorKey = label.toLowerCase();
      let color = group.colors.get(colorKey);
      if (!color) {
        color = { key: colorKey, label, available: 0, reserved: 0, sizes: [], product: row.product };
        group.colors.set(colorKey, color);
      }
      color.available += availableOf(variant);
      color.reserved += Number(variant.reserved) || 0;
      color.sizes.push({ variant, product: row.product });
    }

    // A colorway whose last size was removed still shows up, so a size can be
    // added straight back onto it.
    if (row.variants.length === 0) {
      const label = String(row.product.color || "Default").trim() || "Default";
      const colorKey = label.toLowerCase();
      if (!group.colors.has(colorKey)) {
        group.colors.set(colorKey, {
          key: colorKey,
          label,
          available: 0,
          reserved: 0,
          sizes: [],
          product: row.product,
        });
      }
    }
  }

  return [...groups.values()].map((group) => ({
    ...group,
    colors: [...group.colors.values()]
      .map((color) => ({
        ...color,
        sizes: [...color.sizes].sort((a, b) => (parseFloat(a.variant.size) || 0) - (parseFloat(b.variant.size) || 0)),
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  }));
}