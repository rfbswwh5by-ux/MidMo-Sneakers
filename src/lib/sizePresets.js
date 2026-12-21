export const CATEGORIES = ["Sneakers", "Clothing", "Accessories", "Other"];

// One tap fills a whole run of sizes instead of adding blank rows by hand.
export const SIZE_PRESETS = {
  Sneakers: ["7", "7.5", "8", "8.5", "9", "9.5", "10", "10.5", "11", "11.5", "12", "13"],
  Clothing: ["XS", "S", "M", "L", "XL", "XXL"],
  Accessories: ["One Size"],
  Other: ["One Size"],
};

const FALLBACK = ["S", "M", "L", "XL"];

export function presetsFor(category) {
  return SIZE_PRESETS[category] ?? FALLBACK;
}

// What the shop mostly sells, used until a category is picked once.
export function mostCommonCategory(products) {
  const counts = new Map();
  for (const product of products ?? []) {
    const category = product?.category;
    if (!category) continue;
    counts.set(category, (counts.get(category) || 0) + 1);
  }
  let best = "";
  let max = 0;
  for (const [category, count] of counts) {
    if (count > max) {
      best = category;
      max = count;
    }
  }
  return best || "Sneakers";
}