import { createFileRoute } from "@tanstack/react-router";
import HowToUseGuide from "@/components/mgmt/HowToUseGuide";

export const Route = createFileRoute("/_authed/guide")({
  head: () => ({ meta: [{ title: "How to use — MidMo Sneakers" }] }),
  component: HowToUseGuide,
});
