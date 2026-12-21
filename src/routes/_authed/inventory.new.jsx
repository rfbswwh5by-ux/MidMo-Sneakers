import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import ProductForm from "@/components/mgmt/ProductForm";
import { fetchInventory } from "@/lib/db";

export const Route = createFileRoute("/_authed/inventory/new")({
  validateSearch: (search) => ({ from: search.from || undefined }),
  head: () => ({ meta: [{ title: "Add product — MidMo Sneakers" }] }),
  component: NewProductPage,
});

function NewProductPage() {
  const search = Route.useSearch();
  const { data } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory });
  const seed = search.from ? data?.products.find((product) => product.id === search.from) ?? null : null;

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <Link to="/inventory" className="grid h-10 w-10 place-items-center rounded-full border border-border bg-white">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="text-[22px] font-extrabold tracking-tight">Add product</h1>
          <p className="text-sm text-muted-foreground">
            {seed ? `Another colorway of ${seed.name}.` : "Name, brand, price and a few sizes is all it takes."}
          </p>
        </div>
      </div>
      <ProductForm existing={data?.products ?? []} seed={seed} />
    </>
  );
}