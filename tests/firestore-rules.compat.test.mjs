import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { publishNotification } from "../src/lib/firebase-sync.ts";
import { armadoNotificationFromEvent } from "../src/lib/notifications.ts";

const projectId = "demo-lmpm-phase1";
const allowedEmail = "isaitev@gmail.com";
const notAllowedEmail = "not-allowlisted@example.com";
const collectionName = "lmpm_live_state";
let testEnv;
let compatRules;
let strictRules;

function authorizedDb(email = allowedEmail) {
  return testEnv.authenticatedContext(email, {
    email,
    email_verified: true,
    firebase: { sign_in_provider: "google.com" },
  }).firestore();
}

function legacyState(stateId, overrides = {}) {
  return {
    stateId,
    rowKey: "2026-12-29|Cliente de prueba|Mueble de prueba|Transporte 1|Venta 123",
    sheetRow: 12,
    day: "29/12/2026",
    cliente: "Cliente de prueba",
    mueble: "Sillón de prueba",
    trans: "Transporte 1",
    venta: "Venta 123",
    color: null,
    tagged: false,
    status: "confirmado",
    sheetRevision: 0,
    updatedBy: allowedEmail,
    ...overrides,
  };
}

function casState(stateId, overrides = {}) {
  return {
    stateId,
    rowKey: "2026-12-29|Cliente CAS|Mueble CAS|Transporte 2|Venta 456",
    sheetRow: 13,
    day: "29/12/2026",
    cliente: "Cliente CAS",
    mueble: "Sillón CAS",
    trans: "Transporte 2",
    venta: "Venta 456",
    color: null,
    tagged: false,
    status: "pendiente",
    dirty: true,
    revision: 1,
    sheetRevision: 0,
    baseColor: null,
    baseTagged: false,
    baseSheetRevision: 0,
    conflictColor: null,
    conflictTagged: null,
    conflictHasState: false,
    conflictSheetRevision: null,
    conflictMessage: null,
    updatedBy: allowedEmail,
    ...overrides,
  };
}

before(async () => {
  compatRules = await readFile(new URL("../firestore.rules.compat", import.meta.url), "utf8");
  strictRules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: compatRules },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

test("reglas de transición Firestore: legacy acotado y CAS sin degradación", async (t) => {
  const allowedDb = authorizedDb();

  await t.test("permite crear y actualizar estados legacy confirmados sin campos CAS", async () => {
    const reference = doc(allowedDb, collectionName, "legacy-row-12");
    await assertSucceeds(setDoc(reference, legacyState("legacy-row-12")));
    await assertSucceeds(setDoc(reference, {
      color: "azul",
      tagged: true,
      sheetRevision: 1,
      updatedBy: allowedEmail,
    }, { merge: true }));
    const stored = await getDoc(reference);
    assert.equal(stored.data()?.status, "confirmado");
    assert.equal(stored.data()?.color, "azul");
    assert.equal(stored.data()?.sheetRevision, 1);
    assert.equal("dirty" in (stored.data() ?? {}), false);
  });

  await t.test("rechaza un documento presentado como legacy si contiene cualquier campo CAS", async () => {
    const casFields = [
      ["dirty", { dirty: false }],
      ["revision", { revision: 1 }],
      ["base", { baseColor: null }],
      ["conflict", { conflictHasState: false }],
    ];
    for (const [suffix, fields] of casFields) {
      const stateId = `legacy-with-${suffix}`;
      const reference = doc(allowedDb, collectionName, stateId);
      await assertFails(setDoc(reference, legacyState(stateId, fields)));
    }
  });

  await t.test("permite crear, revisar, marcar conflicto, rebasear y cerrar un estado CAS", async () => {
    const reference = doc(allowedDb, collectionName, "cas-transition-sequence");
    await assertSucceeds(setDoc(reference, casState("cas-transition-sequence")));

    await assertSucceeds(setDoc(reference, {
      revision: 2,
      color: "azul",
      updatedBy: allowedEmail,
    }, { merge: true }));

    await assertSucceeds(setDoc(reference, {
      status: "conflicto",
      conflictColor: "verde",
      conflictTagged: true,
      conflictHasState: true,
      conflictSheetRevision: 1,
      conflictMessage: "Cambio manual detectado en la hoja.",
      updatedBy: allowedEmail,
    }, { merge: true }));

    await assertSucceeds(setDoc(reference, {
      status: "pendiente",
      dirty: true,
      revision: 3,
      baseColor: "verde",
      baseTagged: true,
      baseSheetRevision: 1,
      conflictColor: null,
      conflictTagged: null,
      conflictHasState: false,
      conflictSheetRevision: null,
      conflictMessage: null,
      updatedBy: allowedEmail,
    }, { merge: true }));

    await assertSucceeds(setDoc(reference, {
      sheetRevision: 2,
      baseColor: "verde",
      baseTagged: true,
      baseSheetRevision: 2,
      updatedBy: allowedEmail,
    }, { merge: true }));

    await assertSucceeds(setDoc(reference, {
      status: "confirmado",
      dirty: false,
      color: "azul",
      tagged: false,
      sheetRevision: 2,
      baseColor: "azul",
      baseTagged: false,
      baseSheetRevision: 2,
      conflictColor: null,
      conflictTagged: null,
      conflictHasState: false,
      conflictSheetRevision: null,
      conflictMessage: null,
      updatedBy: allowedEmail,
    }, { merge: true }));

    const stored = await getDoc(reference);
    assert.equal(stored.data()?.status, "confirmado");
    assert.equal(stored.data()?.dirty, false);
    assert.equal(stored.data()?.revision, 3);
    assert.equal(stored.data()?.baseSheetRevision, 2);
  });

  await t.test("permite rowKey compuestas mayores a 240 sin superar el máximo definido", async () => {
    const allowedReference = doc(allowedDb, collectionName, "cas-long-row-key");
    await assertSucceeds(setDoc(allowedReference, casState("cas-long-row-key", {
      rowKey: `envios|${"x".repeat(341)}`,
    })));

    const oversizedReference = doc(allowedDb, collectionName, "cas-oversized-row-key");
    await assertFails(setDoc(oversizedReference, casState("cas-oversized-row-key", {
      rowKey: "x".repeat(1601),
    })));
  });

  await t.test("permite migrar un documento legacy (sin revision) a CAS pendiente", async () => {
    const stateId = "legacy-to-cas-migration";
    const reference = doc(allowedDb, collectionName, stateId);
    await assertSucceeds(setDoc(reference, legacyState(stateId)));
    const migrated = casState(stateId, { revision: 1798800000000 });
    await assertSucceeds(setDoc(reference, migrated, { merge: true }));
    const stored = await getDoc(reference);
    assert.equal(stored.data()?.status, "pendiente");
    assert.equal(stored.data()?.dirty, true);
    assert.equal(stored.data()?.revision, 1798800000000);
  });

  await t.test("un cliente legacy no puede mutar un documento que ya usa CAS", async () => {
    const stateId = "cas-isolated-from-legacy";
    const reference = doc(allowedDb, collectionName, stateId);
    await assertSucceeds(setDoc(reference, casState(stateId)));
    await assertFails(setDoc(reference, {
      status: "confirmado",
      color: "rojo",
      tagged: true,
      sheetRevision: 0,
      updatedBy: allowedEmail,
    }, { merge: true }));
    const stored = await getDoc(reference);
    assert.equal(stored.data()?.status, "pendiente");
    assert.equal(stored.data()?.dirty, true);
    assert.equal(stored.data()?.color, null);
  });

  await t.test("mantiene allowlist y deniega usuarios, sesiones anónimas y colecciones ajenas", async () => {
    await assertSucceeds(getDoc(doc(allowedDb, collectionName, "legacy-row-12")));

    const blockedDb = authorizedDb(notAllowedEmail);
    await assertFails(getDoc(doc(blockedDb, collectionName, "legacy-row-12")));
    await assertFails(setDoc(doc(blockedDb, collectionName, "blocked-state"), casState("blocked-state", {
      updatedBy: notAllowedEmail,
    })));

    const anonymousDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymousDb, collectionName, "legacy-row-12")));
    await assertFails(getDoc(doc(allowedDb, "unlisted_collection", "private-document")));
    await assertFails(setDoc(doc(allowedDb, "unlisted_collection", "private-document"), { value: true }));
  });

  await t.test("las reglas estrictas siguen rechazando legacy y aceptando CAS", async () => {
    await testEnv.cleanup();
    testEnv = await initializeTestEnvironment({
      projectId,
      firestore: { rules: strictRules },
    });
    const strictDb = authorizedDb();
    await assertFails(setDoc(
      doc(strictDb, collectionName, "strict-rejects-legacy"),
      legacyState("strict-rejects-legacy"),
    ));
    await assertSucceeds(setDoc(
      doc(strictDb, collectionName, "strict-accepts-cas"),
      casState("strict-accepts-cas", { rowKey: `envios|${"x".repeat(341)}` }),
    ));

    const event = {
      kind: "armado",
      id: "evento-largo",
      day: "2026-12-25",
      row: { detalle: "x".repeat(600) },
      values: { venta: "V-1", mueble: "Mesa" },
    };
    const notification = armadoNotificationFromEvent(event);
    assert.ok(notification);
    assert.ok(new TextEncoder().encode(notification.id).byteLength <= 400);
    await assertSucceeds(publishNotification(notification, strictDb));
    await assertSucceeds(publishNotification({ ...notification, createdAt: "2026-12-30T00:00:00.000Z" }, strictDb));
    const storedNotification = await getDoc(doc(strictDb, "lmpm_notifications", notification.id));
    assert.equal(storedNotification.data()?.createdAt, notification.createdAt);

    const tooLongId = "x".repeat(401);
    await assertFails(setDoc(doc(strictDb, "lmpm_notifications", tooLongId), {
      ...notification,
      id: tooLongId,
      storageDay: "2026-12-30",
    }));
  });
});
