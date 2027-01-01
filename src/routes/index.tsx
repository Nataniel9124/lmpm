import { createFileRoute } from "@tanstack/react-router";
import { DepotApp } from "@/components/depot-app";
import { SHEET_FILE_URL, type SummaryResult } from "@/lib/workbook-types";

const EMPTY_INITIAL: SummaryResult = {
  source: "copia",
  note: "Iniciá sesión para cargar los datos.",
  updatedAt: "",
  fileUrl: SHEET_FILE_URL,
  pending: false,
  live: false,
  script: false,
  summary: {
    ultimoDia: "",
    counts: {
      precios: 0,
      enviosUltimoDia: 0,
      armadosPendientes: 0,
      armados: 0,
    },
    previewEnvios: [],
    days: [],
  },
};

export const Route = createFileRoute("/")({
  loader: () => EMPTY_INITIAL,
  component: Home,
});

function Home() {
  const initial = Route.useLoaderData();
  return <DepotApp initial={initial} />;
}
