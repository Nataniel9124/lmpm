import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { AUTHORIZED_GOOGLE_EMAILS } from "./authorized-google.ts";

// La allowlist de correos vive en dos lugares a la fuerza: el código
// (authorized-google.ts, validado en cliente y servidor) y las reglas de
// Firestore (firestore.rules, el `in [...]` de googleUser()). Las reglas no
// pueden importar código, así que la única garantía contra la divergencia es
// este test: si alguien da de alta/baja un correo en un solo lugar, el CI —
// o en su defecto `npm test` — se pone rojo acá antes de que el cambio
// llegue a producción.
test("la allowlist de firestore.rules coincide exactamente con AUTHORIZED_GOOGLE_EMAILS", () => {
  const rulesPath = join(import.meta.dirname, "../../firestore.rules");
  const rules = readFileSync(rulesPath, "utf8");
  const inList = rules.match(/email\.lower\(\) in \[([\s\S]*?)\]/);
  assert.ok(inList, "no se encontró la lista de correos en firestore.rules (¿cambió googleUser()?)");
  const ruleEmails = [...inList[1].matchAll(/'([^']+@[^']+)'/g)].map((m) => m[1].toLowerCase());
  assert.deepEqual(
    [...ruleEmails].sort(),
    [...AUTHORIZED_GOOGLE_EMAILS].map((e) => e.toLowerCase()).sort(),
    "firestore.rules y authorized-google.ts divergen: actualizá ambos lugares",
  );
});
