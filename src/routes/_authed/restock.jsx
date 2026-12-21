import { createFileRoute } from "@tanstack/react-router";
import RestockView from "@/components/mgmt/RestockView";

export const Route = createFileRoute("/_authed/restock")({
  head: () => ({ meta: [{ title: "Restock — MidMo Sneakers" }] }),
  component: RestockView,
});