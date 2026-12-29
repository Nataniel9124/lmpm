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
      stock: 0,
      diferencias: 0,
      devoluciones: 0,
      abiertas: 0,
      enviosUltimoDia: 0,
      armadosPendientes: 0,
      armados: 0,
      reclamar: 0,
      historico: 0,
      reserva: 0,
      flex: 0,
    },
    previewEnvios: [],
    previewDiffs: [],
    previewAbiertas: [],
    days: [],
    clavelesNote: "",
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
