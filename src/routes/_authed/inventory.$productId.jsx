import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import ProductForm from "@/components/mgmt/ProductForm";
import { fetchInventory, variantsFor } from "@/lib/db";
import { useAccess } from "@/lib/access";

export const Route = createFileRoute("/_authed/inventory/$productId")({
  head: () => ({ meta: [{ title: "Edit product — MidMo Sneakers" }] }),
  component: EditProductPage,
});

function EditProductPage() {
  const { productId } = Route.useParams();
  const { profile } = useAccess();
  const { data, isLoading } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory });

  const product = data?.products.find((p) => p.id === productId);

  if (isLoading) {
    return <div className="h-40 animate-pulse rounded-2xl bg-white" />;
  }

  if (!product) {
    return (
      <div className="rounded-2xl border border-border bg-white p-8 text-center">
        <p className="text-sm font-semibold">This product no longer exists.</p>
        <Link to="/inventory" className="mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">
          Back to inventory
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <Link to="/inventory" className="grid h-10 w-10 place-items-center rounded-full border border-border bg-white">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-[22px] font-extrabold tracking-tight">{product.name}</h1>
          <p className="text-sm text-muted-foreground">{[product.brand, product.color, product.category].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs">
        <span className="text-muted-foreground">Photos, SKU and notes for this one color.</span>
        <Link
          to="/inventory/style"
          search={{ id: product.id }}
          className="ml-auto inline-flex h-8 items-center rounded-full bg-primary px-3 font-semibold text-primary-foreground"
        >
          Manage style
        </Link>
      </div>
      <ProductForm
        product={product}
        variants={variantsFor(data.variants, product.id)}
        canDelete={profile.isOwner}
      />
    </>
  );
}