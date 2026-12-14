//#region node_modules/.nitro/vite/services/ssr/assets/marks-BlFNLCrD.js
/** Same names and colors as the header of ENVIOS INTERIOR. */
var MARKS = [
	{
		id: "incompleto",
		label: "Incompleto en el pallet",
		hint: "Falta armar el pallet",
		swatch: "bg-swatch-incompleto",
		soft: "bg-swatch-incompleto-soft",
		ink: "text-ink",
		sheet: "#4a86e8"
	},
	{
		id: "completo",
		label: "Completo en el pallet",
		hint: "Pallet cerrado",
		swatch: "bg-swatch-completo",
		soft: "bg-swatch-completo-soft",
		ink: "text-ink",
		sheet: "#ff00ff"
	},
	{
		id: "separado",
		label: "Separado",
		hint: "Ya está apartado",
		swatch: "bg-swatch-separado",
		soft: "bg-swatch-separado-soft",
		ink: "text-ink",
		sheet: "#00ff00"
	},
	{
		id: "bajar",
		label: "Hay que bajar",
		hint: "Bajar del depósito",
		swatch: "bg-swatch-bajar",
		soft: "bg-swatch-bajar-soft",
		ink: "text-ink",
		sheet: "#ffff00"
	},
	{
		id: "control1",
		label: "Primer control",
		hint: "Primer control hecho",
		swatch: "bg-swatch-control1",
		soft: "bg-swatch-control1-soft",
		ink: "text-ink",
		sheet: "#ff9900"
	},
	{
		id: "control2",
		label: "Segundo control",
		hint: "Segundo control hecho",
		swatch: "bg-swatch-control2",
		soft: "bg-swatch-control2-soft",
		ink: "text-ink",
		sheet: "#00ffff"
	},
	{
		id: "cancelado",
		label: "Cancelado",
		hint: "No sale",
		swatch: "bg-swatch-cancelado",
		soft: "bg-swatch-cancelado-soft",
		ink: "text-ink",
		sheet: "#ff0000"
	}
];
function markById(id) {
	return MARKS.find((mark) => mark.id === id);
}
function envioKey(row) {
	const norm = (value) => value.replace(/\s+/g, " ").trim().toUpperCase();
	return [
		"envios",
		norm(row.day),
		norm(row.venta),
		norm(row.cliente),
		norm(row.mueble).slice(0, 80),
		norm(row.trans || "SIN TRANSPORTE")
	].join("|");
}
//#endregion
export { envioKey as n, markById as r, MARKS as t };
