import { createFileRoute } from "@tanstack/react-router";
import { DepotApp } from "@/components/depot-app";
import { fetchSummary } from "@/lib/workbook.functions";

export const Route = createFileRoute("/")({
  loader: () => fetchSummary(),
  component: Home,
});

function Home() {
  const initial = Route.useLoaderData();
  return <DepotApp initial={initial} />;
}
