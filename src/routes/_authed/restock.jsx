import { createFileRoute } from "@tanstack/react-router";
import RestockView from "@/components/mgmt/RestockView";

export const Route = createFileRoute("/_authed/restock")({
  head: () => ({ meta: [{ title: "Receive delivery — MidMo Sneakers" }] }),
  component: RestockView,
});