import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Sin importar script-sync.server.ts: ese módulo arrastra db.ts (PGLite) y
// su bootstrap asíncrono ensucia el runner. Acá se verifica el contrato por
// fuente, igual que los tests de scripts/*.test.mjs del repo.
const source = readFileSync(new URL("./script-sync.server.ts", import.meta.url), "utf8");
const gs = readFileSync(new URL("../../apps-script/Codigo.gs", import.meta.url), "utf8");

test("scriptToken exige al menos 32 caracteres y withScriptToken agrega el parámetro", () => {
  assert.ok(source.includes("token.length >= 32 ? token : null"));
  assert.ok(source.includes("missingScriptTokenError()"));
  assert.ok(source.includes('const separator = url.includes("?") ? "&" : "?"'));
  assert.ok(source.includes("token=${encodeURIComponent(token)}"));
  assert.ok(source.includes("withScriptToken(url)"));
});

test("el código fuente no contiene la URL hardcodeada ni POST sin token", () => {
  assert.equal(source.includes("AKfycbxfgPLCYoKf6fuPZ6PjTXSrJH"), false);
  assert.equal(source.includes("DEFAULT_APPS_SCRIPT_URL"), false);
  // Todo POST al script incluye el campo token en el cuerpo JSON.
  assert.ok(source.includes('JSON.stringify({ token, action: "paintBatch"'));
  assert.ok(source.includes("parsedBody, token"));
});

test("la presencia ya no pasa por el Apps Script (solo Firestore)", () => {
  assert.equal(source.includes("readPresence"), false);
  assert.equal(source.includes("updatePresence"), false);
  assert.equal(gs.includes("readPresence_"), false);
  assert.equal(gs.includes("updatePresence_"), false);
  assert.equal(gs.includes('parameter_(e, "presence")'), false);
});

test("el Codigo.gs valida el token en doGet y doPost (fail-closed)", () => {
  assert.ok(gs.includes("isAuthorizedGet_(e)"));
  assert.ok(gs.includes("isAuthorizedPost_(data)"));
  assert.ok(gs.includes("unauthorizedResponse_()"));
  assert.ok(gs.includes("TOKEN_MIN_LENGTH_ = 32"));
  // El fingerprint del ping ya no expone muestras de datos de la planilla.
  const fingerprintFn = gs.slice(gs.indexOf("function fastFingerprint_"), gs.indexOf("function tail_"));
  assert.equal(fingerprintFn.includes("getDisplayValues"), false);
  assert.ok(fingerprintFn.includes('return version + "|env="'));
});

test("el token vive en la propiedad version existente (cupo de 50 propiedades)", () => {
  // Sin crear propiedades nuevas: el baseline legacy ya llenó el cupo.
  assert.ok(gs.includes('VERSION_PROPERTY_ = "version"'));
  assert.ok(gs.includes('TOKEN_SEPARATOR_ = "#"'));
  assert.ok(gs.includes("function versionRevision_()"));
  assert.ok(gs.includes("function setVersionRevision_(revision)"));
  assert.ok(gs.includes("function setEmbeddedToken_(token)"));
  assert.ok(gs.includes("function instalarToken()"));
  // Solo los helpers tocan "version" directamente (vía la constante); el
  // resto del código usa versionRevision_()/setVersionRevision_().
  const helperAccesses = gs.match(/getProperty\(VERSION_PROPERTY_\)|setProperty\(VERSION_PROPERTY_,/g) ?? [];
  assert.equal(helperAccesses.length, 4); // versionRevision_, expectedToken_, setVersionRevision_, setEmbeddedToken_
  assert.equal(gs.includes('getProperty("version")'), false);
  assert.equal(gs.includes('setProperty("version",'), false);
  // El baseline de armados se guarda en una sola propiedad JSON.
  assert.ok(gs.includes('updates["armados_baseline"] = JSON.stringify(baseline)'));
  assert.ok(gs.includes("function migrarBaselineArmados_()"));
  assert.ok(gs.includes("function armadoRowSig_(props, rowNum)"));
});

test("el baseline de armados nunca vuelve a escribir propiedades por fila", () => {
  // Escrituras legacy prohibidas: solo migrarBaselineArmados_() puede leer
  // las claves viejas (para consolidarlas) y borrarlas.
  assert.equal(gs.includes('updates["armados_row_sig_"'), false);
  assert.equal(gs.includes('updates[key] = signature'), false);
  // inicializarArmadosBaseline_ escribe solo la propiedad JSON única.
  const initFn = gs.slice(gs.indexOf("function inicializarArmadosBaseline_"), gs.indexOf("function registrarNuevosArmados_"));
  assert.ok(initFn.includes('updates["armados_baseline"] = JSON.stringify(baseline)'));
  assert.equal(initFn.includes('setProperty("armados_row_sig_'), false);
  // registrarNuevosArmados_ escribe solo la propiedad JSON única.
  const registerFn = gs.slice(gs.indexOf("function registrarNuevosArmados_"), gs.indexOf("function highlightSpans_"));
  assert.ok(registerFn.includes('updates["armados_baseline"] = JSON.stringify(baseline)'));
  assert.equal(registerFn.includes("setProperty(key"), false);
  // armadoRowSig_ lee únicamente la propiedad JSON única.
  const readFn = gs.slice(gs.indexOf("function armadoRowSig_"), gs.indexOf("// Comparación en tiempo constante"));
  assert.ok(readFn.includes('props.getProperty("armados_baseline")'));
  assert.equal(readFn.includes('props.getProperty(key)'), false);
});

test("el build de Netlify exige APPS_SCRIPT_TOKEN", () => {
  const buildScript = readFileSync(new URL("../../scripts/with-app-env.mjs", import.meta.url), "utf8");
  assert.ok(buildScript.includes("missingScriptTokenEnv(env)"));
  assert.ok(buildScript.includes("APPS_SCRIPT_TOKEN (missing or shorter than 32 chars)"));
});
