import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import PageHeader from "@/components/mgmt/PageHeader";
import PrepBoard from "@/components/mgmt/PrepBoard";
import { getMeetupsData } from "@/lib/data-fns";
import { todayISO } from "@/lib/format";

export const Route = createFileRoute("/_authed/prep")({
  head: () => ({ meta: [{ title: "Today's Prep — MidMo Sneakers" }] }),
  component: PrepPage,
});

const OPEN_STATUSES = ["Scheduled", "Confirmed"];

function PrepPage() {
  // Shares the meetups cache, so opening Prep never costs an extra fetch.
  const { data: meetups = [], isLoading } = useQuery({
    queryKey: ["meetups"],
    queryFn: () => getMeetupsData(),
  });

  const day = todayISO();
  const open = useMemo(
    () =>
      meetups.filter(
        (meetup) =>
          OPEN_STATUSES.includes(meetup.status) && !meetup.sale_order_id && meetup.date === day,
      ),
    [meetups, day],
  );

  const units = open.reduce(
    (sum, meetup) => sum + (meetup.items ?? []).reduce((lineSum, item) => lineSum + (Number(item.quantity) || 1), 0),
    0,
  );

  return (
    <>
      <PageHeader
        title="Today's Prep"
        subtitle={
          isLoading
            ? "Loading…"
            : open.length === 0
              ? "No meetups left today"
              : `${open.length} meetup${open.length === 1 ? "" : "s"} left · ${units} item${units === 1 ? "" : "s"} to pull`
        }
      />
      <PrepBoard meetups={open} day={day} loading={isLoading} />
    </>
  );
}