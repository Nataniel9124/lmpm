export type MarkId =
  | "incompleto"
  | "completo"
  | "separado"
  | "bajar"
  | "control1"
  | "control2"
  | "cancelado";

export type Mark = {
  id: MarkId;
  label: string;
  hint: string;
  swatch: string;
  soft: string;
  ink: string;
  sheet: string;
};

/** Same names and colors as the header of ENVIOS INTERIOR. */
export const MARKS: Mark[] = [
  { id: "incompleto", label: "Incompleto en el pallet", hint: "Falta armar el pallet", swatch: "bg-swatch-incompleto", soft: "bg-swatch-incompleto-soft", ink: "text-ink", sheet: "#4a86e8" },
  { id: "completo", label: "Completo en el pallet", hint: "Pallet cerrado", swatch: "bg-swatch-completo", soft: "bg-swatch-completo-soft", ink: "text-ink", sheet: "#ff00ff" },
  { id: "separado", label: "Separado", hint: "Ya está apartado", swatch: "bg-swatch-separado", soft: "bg-swatch-separado-soft", ink: "text-ink", sheet: "#00ff00" },
  { id: "bajar", label: "Hay que bajar", hint: "Bajar del depósito", swatch: "bg-swatch-bajar", soft: "bg-swatch-bajar-soft", ink: "text-ink", sheet: "#ffff00" },
  { id: "control1", label: "Primer control", hint: "Primer control hecho", swatch: "bg-swatch-control1", soft: "bg-swatch-control1-soft", ink: "text-ink", sheet: "#ff9900" },
  { id: "control2", label: "Segundo control", hint: "Segundo control hecho", swatch: "bg-swatch-control2", soft: "bg-swatch-control2-soft", ink: "text-ink", sheet: "#00ffff" },
  { id: "cancelado", label: "Cancelado", hint: "No sale", swatch: "bg-swatch-cancelado", soft: "bg-swatch-cancelado-soft", ink: "text-ink", sheet: "#ff0000" },
];

export function markById(id: string | null | undefined): Mark | undefined {
  return MARKS.find((mark) => mark.id === id);
}

export function envioKey(row: { day: string; cliente: string; mueble: string; trans: string; venta: string; sheetRow?: number }): string {
  const norm = (value: string) => value.replace(/\s+/g, " ").trim().toUpperCase();
  const key = [
    "envios",
    norm(row.day),
    norm(row.venta),
    norm(row.cliente),
    norm(row.mueble),
    norm(row.trans || "SIN TRANSPORTE"),
  ];
  if (Number.isInteger(row.sheetRow) && (row.sheetRow ?? 0) > 0) key.push(`ROW:${row.sheetRow}`);
  return key.join("|");
}

export function envioIdentityKey(row: { day: string; cliente: string; mueble: string; trans: string; venta: string }): string {
  return envioKey({ ...row, sheetRow: undefined });
}

export type SheetOverride = {
  rowKey: string;
  sheet: string;
  color: string | null;
  cliente: string | null;
  mueble: string | null;
  trans: string | null;
  estado: string | null;
  venta: string | null;
  nota: string | null;
};
