/**
 * Pegar en la hoja: Extensiones → Apps Script. Reemplazá todo y guardá.
 * Implementar → Nueva implementación → Aplicación web.
 * Ejecutar como: Yo. Quién tiene acceso: Cualquier persona.
 * Si ya había una implementación, hay que publicar una nueva para que entre este código.
 * Después, en el editor, elegir la función instalar y pulsar Ejecutar una vez.
 *
 * SEGURIDAD (token estricto): este script rechaza todo GET/POST sin token válido.
 * DÓNDE VIVE EL TOKEN: las propiedades del script tienen cupo de 50 y el
 * baseline de MUEBLES ARMADOS ya lo llenó (una propiedad por fila). Por eso
 * el token NO se crea como propiedad nueva: se guarda dentro del valor de
 * la propiedad "version" que ya existe, como "version#token". La revisión
 * numérica que usa el resto del código se sigue leyendo igual (parte antes
 * del '#'). Antes de publicar la nueva versión:
 *   1. Ejecutar instalarToken() una vez, desde el editor, y pegar el token
 *      que indica la guía (mismo valor que Netlify: APPS_SCRIPT_TOKEN).
 *      instalarToken() también migra el baseline de armados a una sola
 *      propiedad ("armados_baseline"), liberando el cupo de propiedades.
 *   2. Ejecutar instalar() una vez (crea triggers y el estado inicial).
 *   3. Implementar → Nueva versión de la implementación existente.
 * Sin token válido el script responde no autorizado a todo: fail-closed.
 */
var ENVIO_SHEET_NAME_ = "ENVÍOS INTERIOR DIC";
var AUDIT_SHEET_NAME_ = "_LMPM_AUDITORIA";
var TOKEN_PROPERTY_ = "LMPM_SCRIPT_TOKEN"; // compat: solo si alguien lo creó a mano
var VERSION_PROPERTY_ = "version";
var TOKEN_SEPARATOR_ = "#";
var TOKEN_MIN_LENGTH_ = 32;

function jsonResponse_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function textResponse_(value) {
  return ContentService.createTextOutput(String(value)).setMimeType(ContentService.MimeType.TEXT);
}

function parameter_(event, name) {
  return event && event.parameter ? event.parameter[name] : undefined;
}

// Lee la revisión numérica de la propiedad "version" ("<rev>#<token>").
function versionRevision_() {
  try {
    var raw = String(PropertiesService.getScriptProperties().getProperty(VERSION_PROPERTY_) || "");
    var cut = raw.indexOf(TOKEN_SEPARATOR_);
    return cut >= 0 ? raw.slice(0, cut) : raw;
  } catch (error) {
    return "";
  }
}

// Lee el token: primero el sufijo de "version" (no consume cupo de
// propiedades); como compatibilidad, una propiedad LMPM_SCRIPT_TOKEN creada
// a mano. Sin token configurado devuelve "" y todo se rechaza (fail-closed).
function expectedToken_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = String(props.getProperty(VERSION_PROPERTY_) || "");
    var cut = raw.indexOf(TOKEN_SEPARATOR_);
    if (cut >= 0) {
      var embedded = raw.slice(cut + TOKEN_SEPARATOR_.length).trim();
      if (embedded.length >= TOKEN_MIN_LENGTH_) return embedded;
    }
    var standalone = String(props.getProperty(TOKEN_PROPERTY_) || "").trim();
    return standalone.length >= TOKEN_MIN_LENGTH_ ? standalone : "";
  } catch (error) {
    return "";
  }
}

// Escribe la revisión preservando el token embebido en "version".
function setVersionRevision_(revision) {
  var props = PropertiesService.getScriptProperties();
  var token = expectedToken_();
  var value = String(revision) + (token ? TOKEN_SEPARATOR_ + token : "");
  props.setProperty(VERSION_PROPERTY_, value);
}

// Guarda el token sin tocar la revisión vigente. No crea propiedades nuevas.
function setEmbeddedToken_(token) {
  var cleanToken = String(token || "").trim();
  if (cleanToken.length < TOKEN_MIN_LENGTH_) {
    throw new Error("El token debe tener al menos " + TOKEN_MIN_LENGTH_ + " caracteres.");
  }
  var props = PropertiesService.getScriptProperties();
  var revision = versionRevision_() || String(new Date().getTime());
  props.setProperty(VERSION_PROPERTY_, revision + TOKEN_SEPARATOR_ + cleanToken);
}

/**
 * Ejecutar UNA vez desde el editor (antes de publicar la nueva versión):
 * reemplazá el valor de TOKEN_A_PEGAR por el token de la guía (el mismo que
 * Netlify: APPS_SCRIPT_TOKEN) y ejecutá instalarToken(). El token literal
 * nunca va en el repo: el escaneo de secretos de Netlify bloquea el deploy
 * si aparece. Guarda el token en la propiedad "version" existente (no
 * necesita cupo libre) y migra el baseline de MUEBLES ARMADOS a una sola
 * propiedad, liberando las ~50 que hoy bloquean la configuración manual.
 */
function instalarToken() {
  var TOKEN_A_PEGAR = "PEGAR_TOKEN_ACA_MISMO_VALOR_QUE_NETLIFY_APPS_SCRIPT_TOKEN";
  setEmbeddedToken_(TOKEN_A_PEGAR);
  migrarBaselineArmados_();
  var props = PropertiesService.getScriptProperties();
  var total = Object.keys(props.getProperties()).length;
  Logger.log("Token guardado dentro de la propiedad 'version'. Propiedades en uso: " + total + " (cupo 50).");
  return "Token instalado. Propiedades en uso: " + total + "/50. Ahora ejecutá instalar() y publicá la nueva versión.";
}

// Migra las propiedades armados_row_sig_<fila> a una sola propiedad JSON
// "armados_baseline" y borra las individuales. Idempotente.
function migrarBaselineArmados_() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var baseline = {};
  try { baseline = JSON.parse(all["armados_baseline"] || "{}") || {}; } catch (error) { baseline = {}; }
  var migrated = 0;
  Object.keys(all).forEach(function (key) {
    if (key.indexOf("armados_row_sig_") === 0) {
      baseline[key] = all[key];
      migrated++;
    }
  });
  if (!migrated) return 0;
  props.setProperty("armados_baseline", JSON.stringify(baseline));
  Object.keys(all).forEach(function (key) {
    if (key.indexOf("armados_row_sig_") === 0) props.deleteProperty(key);
  });
  Logger.log("Baseline de armados migrado: " + migrated + " propiedades → 1 (armados_baseline).");
  return migrated;
}

// Lee la firma de una fila de armados desde la única propiedad JSON
// "armados_baseline". Las propiedades legacy por fila solo se leen dentro de
// migrarBaselineArmados_(), que las consolida y borra en el primer uso.
function armadoRowSig_(props, rowNum) {
  var key = "armados_row_sig_" + rowNum;
  try {
    var baseline = JSON.parse(props.getProperty("armados_baseline") || "{}") || {};
    return baseline[key] || "";
  } catch (error) {
    return "";
  }
}

// Comparación en tiempo constante para no filtrar el token por timing.
function tokenMatches_(provided, expected) {
  var a = String(provided || "");
  var b = String(expected || "");
  if (!b || b.length < TOKEN_MIN_LENGTH_ || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function unauthorizedResponse_() {
  return jsonResponse_({ ok: false, auth: false, error: "No autorizado. Falta o es inválido el token de sincronización (LMPM_SCRIPT_TOKEN)." });
}

// GET: el token viaja como parámetro `token` (Apps Script no expone headers en GET).
// POST: el token viaja en el cuerpo JSON como `token` (nunca en la URL).
function isAuthorizedGet_(e) {
  return tokenMatches_(parameter_(e, "token"), expectedToken_());
}

function isAuthorizedPost_(data) {
  return tokenMatches_(data && data.token, expectedToken_());
}

function doGet(e) {
  try {
    if (!isAuthorizedGet_(e)) return unauthorizedResponse_();
    if (parameter_(e, "ping") === "1") return jsonResponse_({ ok: true, fast: 1, move: 1, lastWriteWins: 1, durableAudit: 1, batchPaint: 1, sheetExport: 1, nota: 1, armarVuelta: 1, fingerprint: fastFingerprint_() });
    if (parameter_(e, "tail") === "1") return jsonResponse_(tail_());
    if (parameter_(e, "events") === "1") return jsonResponse_(changeFeed_(String(parameter_(e, "since") || "")));
    if (parameter_(e, "operation")) return jsonResponse_(operationStatus_(String(parameter_(e, "operation"))));
    if (parameter_(e, "days") === "1") return jsonResponse_(dayIndex_(String(parameter_(e, "sheet") || "")));
    if (parameter_(e, "sheet")) return textResponse_(exportSheet_(String(parameter_(e, "sheet")), String(parameter_(e, "day") || "")));
    var cached = readExportCache_();
    if (cached) return textResponse_(cached);
    return textResponse_(exportBook_());
  } catch (error) {
    return jsonResponse_({ ok: false, error: String(error) });
  }
}

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!isAuthorizedPost_(data)) return unauthorizedResponse_();
    var result;
    switch (data.action) {
      case "move":
        result = moverEnvio_(data);
        break;
      case "armado":
        result = actualizarArmado_(data);
        break;
      case "paintBatch":
        result = pintarEnviosBatch_(data);
        break;
      case "nota":
        result = escribirNota_(data);
        break;
      case "armarVuelta":
        result = armarVuelta_(data);
        break;
      default:
        result = pintarEnvio_(data);
        break;
    }
    return jsonResponse_(result);
  } catch (error) {
    return jsonResponse_({ ok: false, error: String(error) });
  }
}

// Nota libre en la columna F de la fila exacta del pedido (punto 6).
// Escribe SOLO la columna 6; valida la identidad de la fila antes de
// escribir y nunca toca las columnas vecinas. Protegido con LockService.
function escribirNota_(data) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (error) {
    return { ok: false, error: "Hay otra sincronización en curso. Probá de nuevo." };
  }
  try {
    var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
    if (!sheet) return { ok: false, error: "No está la hoja " + ENVIO_SHEET_NAME_ + "." };
    var nota = String(data.nota == null ? "" : data.nota).replace(/\s+/g, " ").trim().slice(0, 500);
    var venta = compact_(data.venta);
    var cliente = norm_(data.cliente);
    var mueble = norm_(data.mueble).slice(0, 80);
    var trans = norm_(data.trans);
    var requestedRow = Number(data.row) || 0;
    var last = sheet.getLastRow();
    var found = -1;
    if (requestedRow >= 1 && requestedRow <= last) {
      var known = sheet.getRange(requestedRow, 1, 1, 6).getDisplayValues()[0];
      if (envioIdentityMatches_(known, data, cliente, mueble, trans, venta)) found = requestedRow;
    }
    if (found < 0) {
      return { ok: false, error: "La fila del pedido cambió. Actualizá la vista y volvé a guardar la nota." };
    }
    // Escritura de datos: solo la columna F (6) de esa fila.
    sheet.getRange(found, 6).setValue(nota);
    // Marca visual en el Excel: la fila entera (columnas 1 a 8) se pinta
    // de verde fluor para distinguir los pedidos con nota de punta a
    // punta. Es un hex distinto del verde de estado "separado" (#00ff00)
    // para que la lectura de estados nunca lo confunda con un estado; el
    // color de la letra (donde vive el estado) no se toca. Al borrar la
    // nota solo se limpian las celdas que tengan ese verde fluor.
    var NOTA_BG = "#39ff14";
    if (nota) {
      sheet.getRange(found, 1, 1, 8).setBackground(NOTA_BG);
    } else {
      var backs = sheet.getRange(found, 1, 1, 8).getBackgrounds()[0];
      for (var c = 0; c < backs.length; c++) {
        if (String(backs[c] || "").toLowerCase() === NOTA_BG) {
          sheet.getRange(found, c + 1).setBackground("#ffffff");
        }
      }
    }
    SpreadsheetApp.flush();
    marcarCambio();
    invalidarCache_();
    // revision: el servidor la exige en toda respuesta ok (misma que
    // devuelve pintarEnvio_); sin ella la nota se guardaba pero la app
    // mostraba un error falso de "revisión monotónica".
    return { ok: true, row: found, nota: nota, revision: Number(versionRevision_() || 0) };
  } catch (error) {
    return { ok: false, error: String(error) };
  } finally {
    try { lock.releaseLock(); } catch (error) {}
  }
}

// Armar una vuelta (punto 7): separa las filas tildadas de las no
// tildadas dentro del grupo actual. Las tildadas quedan primero, luego
// una fila NUEVA pintada de azul estandar en TODAS las columnas con el
// titulo ("2da vuelta"/"3ra vuelta"), y debajo las no tildadas (en su
// orden relativo original, sin tocarlas).
// Seguridad de datos: las tildadas se MUEVEN con moveRows hacia arriba
// dentro del grupo (moveRows conserva valores, notas en F, formulas,
// colores y formatos; las filas intermedias solo se desplazan, nunca
// se borran ni se sobrescriben). La unica fila nueva es el separador,
// insertado con insertRowAfter. Antes de mover nada se valida la
// identidad de CADA fila contra la hoja; si alguna no coincide, no se
// toca nada. Protegido con LockService. Devuelve las filas finales de
// cada pedido (nuevo mapa @@ROW) para re-sincronizar la app.
// Entrada: { titulo, filas: [{row, cliente, mueble, trans, venta, tildada}] }
function armarVuelta_(data) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (error) {
    return { ok: false, error: "Hay otra sincronización en curso. Probá de nuevo." };
  }
  try {
    var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
    if (!sheet) return { ok: false, error: "No está la hoja " + ENVIO_SHEET_NAME_ + "." };
    var titulo = String(data.titulo || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!titulo) return { ok: false, error: "Falta el título de la vuelta." };
    var filas = Array.isArray(data.filas) ? data.filas : [];
    if (!filas.length) return { ok: false, error: "No hay pedidos para separar." };
    var last = sheet.getLastRow();
    // 1) Validar identidad de CADA fila pedida contra la hoja actual.
    var seen = {};
    var pedidos = [];
    for (var i = 0; i < filas.length; i++) {
      var f = filas[i] || {};
      var rowNum = Number(f.row) || 0;
      if (!rowNum || rowNum < 1 || rowNum > last) {
        return { ok: false, error: "Una fila del grupo cambió. Actualizá la vista y probá de nuevo; no se movió nada." };
      }
      if (seen[rowNum]) return { ok: false, error: "El grupo trae una fila repetida. Actualizá la vista y probá de nuevo; no se movió nada." };
      seen[rowNum] = true;
      var known = sheet.getRange(rowNum, 1, 1, 6).getDisplayValues()[0];
      var cliente = norm_(f.cliente);
      var mueble = norm_(f.mueble).slice(0, 80);
      var trans = norm_(f.trans);
      var venta = compact_(f.venta);
      if (!envioIdentityMatches_(known, f, cliente, mueble, trans, venta)) {
        return { ok: false, error: "Un pedido del grupo cambió de fila. Actualizá la vista y probá de nuevo; no se movió nada." };
      }
      pedidos.push({ row: rowNum, tildada: f.tildada === true });
    }
    pedidos.sort(function (a, b) { return a.row - b.row; });
    var tildadas = pedidos.filter(function (p) { return p.tildada; });
    var noTildadas = pedidos.filter(function (p) { return !p.tildada; });
    if (!tildadas.length || !noTildadas.length) {
      return { ok: false, error: "Necesitás pedidos tildados y no tildados para armar la vuelta." };
    }
    // 2) Comprimir las tildadas hacia arriba, en orden, desde la primera
    //    fila del grupo. Cada moveRows desplaza las filas intermedias
    //    una posicion hacia abajo (sin borrar ninguna): se actualizan
    //    los numeros de los pedidos corridos.
    var cursor = pedidos[0].row;
    for (var t = 0; t < tildadas.length; t++) {
      var tp = tildadas[t];
      if (tp.row > cursor) {
        sheet.moveRows(sheet.getRange(tp.row, 1), cursor);
        pedidos.forEach(function (p) {
          if (p.row >= cursor && p.row < tp.row) p.row += 1;
        });
        tp.row = cursor;
      }
      cursor += 1;
    }
    var sepAfter = cursor - 1;
    // 3) Insertar el separador y pintarlo ENTERO de azul estandar.
    sheet.insertRowAfter(sepAfter);
    var sepRow = sepAfter + 1;
    sheet.getRange(sepRow, 1, 1, 8).setBackground("#3c78d8");
    sheet.getRange(sepRow, 1).setValue(titulo);
    SpreadsheetApp.flush();
    // Las no tildadas que estaban en/debajo del separador bajaron una.
    noTildadas.forEach(function (p) { if (p.row >= sepRow) p.row += 1; });
    // 4) Mapa final: leer cada pedido en su fila nueva ya reordenada.
    var mapa = {};
    pedidos.forEach(function (p) {
      var v = sheet.getRange(p.row, 1, 1, 6).getDisplayValues()[0];
      mapa[p.row] = { cliente: v[0] || "", mueble: v[1] || "", trans: v[2] || "", venta: v[4] || "" };
    });
    marcarCambio();
    invalidarCache_();
    return {
      ok: true,
      titulo: titulo,
      separadorRow: sepRow,
      tildadas: tildadas.map(function (p) { return p.row; }),
      noTildadas: noTildadas.map(function (p) { return p.row; }),
      mapa: mapa,
      revision: Number(versionRevision_() || 0),
    };
  } catch (error) {
    return { ok: false, error: String(error) };
  } finally {
    try { lock.releaseLock(); } catch (error) {}
  }
}

function moverEnvio_(data) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
    if (!sheet) return { ok: false, error: "No está la hoja " + ENVIO_SHEET_NAME_ + "." };
    var from = Number(data.from);
    var want = Number(data.to);
    var last = sheet.getLastRow();
    if (!from || !want || from === want) return { ok: true };
    if (from < 1 || from > last) return { ok: false, error: "No encontré esa fila en la hoja. Actualizá y probá de nuevo." };
    var dest = from < want ? want + 1 : want;
    if (dest < 1) dest = 1;
    if (dest > last + 1) dest = last + 1;
    if (dest === from || dest === from + 1) return { ok: true };
    sheet.moveRows(sheet.getRange(from, 1), dest);
    marcarCambio();
    invalidarCache_();
    return { ok: true, moved: 1 };
  } catch (error) {
    return { ok: false, error: String(error) };
  } finally {
    try { lock.releaseLock(); } catch (error) {}
  }
}

function instalar() {
  var spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.getActive();
  } catch (error) {
    throw new Error("Abrí primero la hoja vinculada a este script y ejecutá instalar() desde esa hoja: " + String(error));
  }
  if (!spreadsheet) throw new Error("Este script no está asociado a una hoja de cálculo activa.");

  var created = [];
  var deleted = 0;
  var warnings = [];

  try {
    var triggers = ScriptApp.getProjectTriggers();
    triggers.forEach(function (trigger) {
      if (trigger.getHandlerFunction() === "marcarCambio") {
        try {
          ScriptApp.deleteTrigger(trigger);
          deleted++;
        } catch (error) {
          warnings.push("No se pudo borrar un trigger antiguo: " + String(error));
        }
      }
    });
  } catch (error) {
    warnings.push("No se pudo leer los triggers: " + String(error));
  }

  try {
    ScriptApp.newTrigger("marcarCambio").forSpreadsheet(spreadsheet).onEdit().create();
    created.push("onEdit");
  } catch (error) {
    warnings.push("onEdit: " + String(error));
  }

  try {
    ScriptApp.newTrigger("marcarCambio").forSpreadsheet(spreadsheet).onChange().create();
    created.push("onChange");
  } catch (error) {
    warnings.push("onChange: " + String(error));
  }

  try {
    setVersionRevision_(String(new Date().getTime()));
    invalidarCache_();
    var armadosSheet = spreadsheet.getSheetByName("MUEBLES ARMADOS");
    if (armadosSheet) inicializarArmadosBaseline_(armadosSheet);
  } catch (error) {
    warnings.push("Estado inicial: " + String(error));
  }

  var message = "Instalación completada. Triggers creados: " + (created.join(", ") || "ninguno") + "; antiguos eliminados: " + deleted + ".";
  if (warnings.length) message += " Avisos: " + warnings.join(" | ");
  Logger.log(message);
  return message;
}

function marcarCambio(e) {
  var props = PropertiesService.getScriptProperties();
  var previousRevision = Number(versionRevision_() || 0);
  var revision = String(Math.max(new Date().getTime(), previousRevision + 1));
  setVersionRevision_(revision);
  invalidarCache_();
  // onChange puede no incluir range: revisar igualmente el crecimiento del final.
  var armadosSheet = SpreadsheetApp.getActive().getSheetByName("MUEBLES ARMADOS");
  if (armadosSheet) registrarNuevosArmados_(armadosSheet, revision, e);
  if (!e || !e.range) return;
  var range = e.range;
  var sheet = range.getSheet();
  if (sheet.getName() === "MUEBLES ARMADOS") {
    return;
  }
  if (sheet.getName() !== ENVIO_SHEET_NAME_) return;
  var height = Math.min(range.getNumRows(), 8);
  var start = range.getRow();
  var values = sheet.getRange(start, 1, height, 6).getDisplayValues();
  var fonts = sheet.getRange(start, 1, height, 2).getFontColors();
  var backs = sheet.getRange(start, 1, height, 2).getBackgrounds();
  var backsAll = sheet.getRange(start, 1, height, 5).getBackgrounds();
  var days = dayLabelsUntil_(sheet, start + height - 1);
  var events = readEvents_();
  for (var i = 0; i < values.length; i++) {
    events.push({
      id: revision + "-" + (start + i),
      revision: revision,
      row: start + i,
      day: days[start + i] || "",
      trans: values[i][2] || "",
      values: values[i],
      mark: paintHex_(fonts[i][1], backs[i][1]),
      name: paintHex_(fonts[i][0], backs[i][0]),
      bg: rowSeparatorBg_(backsAll[i]),
    });
  }
  while (events.length > 100) events.shift();
  props.setProperty("events", JSON.stringify(events));
}

function dayLabelsUntil_(sheet, endRow) {
  var values = sheet.getRange(1, 1, Math.max(1, endRow), Math.min(3, sheet.getLastColumn())).getDisplayValues();
  var labels = {};
  var current = "";
  values.forEach(function (row, index) {
    var found = exportDayKey_(row.join(" "));
    if (found) current = found;
    if (current) labels[index + 1] = current;
  });
  return labels;
}

function changeFeed_(since) {
  var current = versionRevision_();
  var sinceRevision = String(since || "").split("|")[0];
  var events = readEvents_().filter(function (event) {
    return !sinceRevision || String(event.revision || "") > sinceRevision;
  });
  return { ok: true, fingerprint: fastFingerprint_(), version: current, events: events, complete: Boolean(!since || events.length > 0) };
}

function readEvents_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty("events") || "[]";
    var parsed = JSON.parse(raw);
    return parsed && parsed.length ? parsed : [];
  } catch (error) {
    return [];
  }
}

function invalidarCache_() {
  try {
    var cache = CacheService.getScriptCache();
    var count = Number(cache.get("n") || "0");
    var keys = ["fp", "n"];
    for (var i = 0; i < count; i++) keys.push("p" + i);
    cache.removeAll(keys);
  } catch (error) {}
}

function fastFingerprint_() {
  var version = "";
  try {
    version = versionRevision_();
  } catch (error) {
    version = "";
  }
  var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
  if (!sheet) return version || "0";
  var last = sheet.getLastRow();
  var armados = SpreadsheetApp.getActive().getSheetByName("MUEBLES ARMADOS");
  var armadoLast = armados ? armados.getLastRow() : 0;
  // Sin muestras de datos: el fingerprint viaja en respuestas de ping y no
  // debe exponer contenido de la planilla. Alcanza con versión + tamaños.
  return version + "|env=" + last + "|arm=" + armadoLast;
}

function tail_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
  var rows = [];
  if (sheet && sheet.getLastRow() > 0) {
    var last = sheet.getLastRow();
    var height = Math.min(80, last);
    var start = last - height + 1;
    var values = sheet.getRange(start, 1, height, 6).getDisplayValues();
    var fonts = sheet.getRange(start, 1, height, 2).getFontColors();
    var backs = sheet.getRange(start, 1, height, 2).getBackgrounds();
    var backsAll = sheet.getRange(start, 1, height, 5).getBackgrounds();
    for (var i = 0; i < values.length; i++) {
      if (!values[i].some(function (cell) { return String(cell).trim(); })) continue;
      rows.push({
        row: start + i,
        values: values[i],
        mark: paintHex_(fonts[i][1], backs[i][1]),
        name: paintHex_(fonts[i][0], backs[i][0]),
        bg: rowSeparatorBg_(backsAll[i]),
      });
    }
  }
  return { ok: true, fingerprint: fastFingerprint_(), rows: rows, events: readEvents_() };
}

function fingerprint_() {
  var version = "";
  try {
    version = versionRevision_();
  } catch (error) {
    version = "";
  }
  var bits = [version];
  SpreadsheetApp.getActive()
    .getSheets()
    .forEach(function (sheet) {
      var last = sheet.getLastRow();
      var cols = Math.max(1, Math.min(sheet.getLastColumn(), 6));
      var sample = last > 0 ? sheet.getRange(last, 1, 1, cols).getDisplayValues()[0].join("|") : "";
      bits.push(sheet.getName() + ":" + last + ":" + sample);
    });
  return bits.join("\n");
}

function exportBook_() {
  var parts = ["--- Fingerprint: " + fastFingerprint_() + " ---"];
  ["ENVIOS INTERIOR", "LISTA DE PRECIOS", "MUEBLES ARMADOS"].forEach(function (name) {
    var sheet = SpreadsheetApp.getActive().getSheetByName(name === "ENVIOS INTERIOR" ? ENVIO_SHEET_NAME_ : name);
    if (!sheet) return;
    parts.push("--- Sheet: " + name + " ---");
    if (name === "ENVIOS INTERIOR") {
      exportEnvios_(sheet, parts);
      return;
    }
    var rows = sheet.getDataRange().getDisplayValues();
    rows.forEach(function (row) {
      if (!row.some(function (cell) { return String(cell).trim(); })) return;
      parts.push(row.map(csvCell_).join(","));
    });
  });
  return writeExportCache_(parts.join("\n"));
}

function exportSheet_(name, day) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(name === "ENVIOS INTERIOR" ? ENVIO_SHEET_NAME_ : name);
  if (!sheet) return JSON.stringify({ ok: false, error: "No existe la pestaña solicitada: " + name });
  var isArmados = sheet.getName() === "MUEBLES ARMADOS";
  var cacheable = (sheet.getName() === ENVIO_SHEET_NAME_ || isArmados) && Boolean(day);
  var fingerprint = cacheable ? fastFingerprint_() : "";
  var cacheKey = cacheable
    ? "sheet_" + Utilities.base64EncodeWebSafe(sheet.getName()).slice(0, 40) + "_day_" + Utilities.base64EncodeWebSafe(String(day)).slice(0, 80) + "_fp_" + Utilities.base64EncodeWebSafe(fingerprint).slice(0, 80)
    : "";
  if (cacheable) {
    try {
      var cached = CacheService.getScriptCache().get(cacheKey);
      if (cached) return cached;
    } catch (error) {}
  }
  var logicalName = name === "ENVIOS INTERIOR" ? "ENVIOS INTERIOR" : sheet.getName();
  var parts = ["--- Fingerprint: " + fastFingerprint_() + " ---", "--- Sheet: " + logicalName + " ---"];
  if (sheet.getName() === ENVIO_SHEET_NAME_) {
    exportEnvios_(sheet, parts, day);
    // El catálogo es la única dependencia adicional de Depósito: se usa para
    // reconocer SKU, muebles repetidos y texto extra sin descargar Oficina.
    var prices = SpreadsheetApp.getActive().getSheetByName("LISTA DE PRECIOS");
    if (prices) {
      parts.push("--- Sheet: LISTA DE PRECIOS ---");
      prices.getDataRange().getDisplayValues().forEach(function (row) {
        if (!row.some(function (cell) { return String(cell).trim(); })) return;
        parts.push(row.map(csvCell_).join(","));
      });
    }
  } else if (isArmados) {
    if (!day) return JSON.stringify({ ok: false, error: "Indicá day para exportar MUEBLES ARMADOS." });
    exportArmadosDay_(sheet, day, parts);
  } else {
    sheet.getDataRange().getDisplayValues().forEach(function (row) {
      if (!row.some(function (cell) { return String(cell).trim(); })) return;
      parts.push(row.map(csvCell_).join(","));
    });
  }
  var result = parts.join("\n");
  if (cacheable && result.length < 95000) {
    try { CacheService.getScriptCache().put(cacheKey, result, 300); } catch (error) {}
  }
  return result;
}

function readExportCache_() {
  try {
    var fp = fastFingerprint_();
    var cache = CacheService.getScriptCache();
    if (cache.get("fp") !== fp) return "";
    var count = Number(cache.get("n") || "0");
    if (!count) return "";
    var keys = [];
    for (var i = 0; i < count; i++) keys.push("p" + i);
    var parts = cache.getAll(keys);
    var joined = "";
    for (var j = 0; j < count; j++) {
      if (!parts["p" + j]) return "";
      joined += parts["p" + j];
    }
    return joined.indexOf("--- Sheet:") === -1 ? "" : joined;
  } catch (error) {
    return "";
  }
}

function writeExportCache_(text) {
  try {
    var mark = text.match(/^--- Fingerprint: (.+) ---/);
    var fp = mark ? mark[1] : "";
    var cache = CacheService.getScriptCache();
    var size = 45000;
    var n = Math.max(1, Math.ceil(text.length / size));
    cache.put("fp", fp || "x", 21600);
    cache.put("n", String(n), 21600);
    for (var k = 0; k < n; k++) cache.put("p" + k, text.substring(k * size, (k + 1) * size), 21600);
  } catch (error) {
    return text;
  }
  return text;
}

function exportDayKey_(value) {
  var text = norm_(value).trim()
    .replace(/\bMERCOLES\b/g, "MIERCOLES")
    .replace(/\bOCTUBE\b/g, "OCTUBRE")
    .replace(/\bNOVIEMRE\b/g, "NOVIEMBRE");
  var match = /^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\s+0?(\d{1,2})(?:\s+DE)?\s+(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE)\b/.exec(text);
  return match ? match[1] + " " + Number(match[2]) + " DE " + match[3] : "";
}

function armadoDayKey_(value, referenceDay) {
  var text = norm_(value).replace(/\s*([/-])\s*/g, "$1").replace(/\s+/g, " ").trim();
  var months = { ENERO: 1, FEBRERO: 2, MARZO: 3, ABRIL: 4, MAYO: 5, JUNIO: 6, JULIO: 7, AGOSTO: 8, SEPTIEMBRE: 9, OCTUBRE: 10, NOVIEMBRE: 11, DICIEMBRE: 12 };
  var serial = /^\d{5}$/.test(text) ? Number(text) : 0;
  if (serial >= 30000 && serial <= 80000) {
    var serialDate = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
    return String(serialDate.getUTCDate()) + "/" + String(serialDate.getUTCMonth() + 1) + "/" + String(serialDate.getUTCFullYear());
  }
  var iso = /(?:^|\D)(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\D|$)/.exec(text);
  var numeric = iso ? null : /(?:^|\D)(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?:\D|$)/.exec(text);
  var words = /(?:LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)?\s*(\d{1,2})\s+DE\s+(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE)(?:\s+DE\s+(\d{4}))?/.exec(text);
  var day, month, year;
  if (iso) { year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]); }
  else if (numeric) { day = Number(numeric[1]); month = Number(numeric[2]); year = numeric[3] ? Number(numeric[3].length === 2 ? "20" + numeric[3] : numeric[3]) : 0; }
  else if (words) { day = Number(words[1]); month = months[words[2]]; year = Number(words[3] || 0); }
  else return "";
  if (!year) {
    var reference = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(referenceDay || ""));
    if (reference) {
      year = Number(reference[3]);
      var referenceMonth = Number(reference[2]);
      if (referenceMonth >= 10 && month <= 3) year++;
      else if (referenceMonth <= 3 && month >= 10) year--;
    } else {
      var today = new Date(), todayMonth = today.getMonth() + 1;
      year = today.getFullYear();
      if (todayMonth >= 10 && month <= 3) year++;
      else if (todayMonth <= 3 && month >= 10) year--;
    }
  }
  var date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
  return String(day) + "/" + String(month) + "/" + String(year);
}

function exportEnvios_(sheet, parts, day) {
  var fullHeight = Math.max(sheet.getLastRow(), 1);
  var width = Math.max(5, Math.min(sheet.getLastColumn(), 8));
  var selectedDay = exportDayKey_(day || "");
  var readStart = 1;
  var readHeight = fullHeight;
  if (selectedDay) {
    var range = dayRange_(sheet, selectedDay, fullHeight);
    if (range) {
      readStart = range.start;
      readHeight = range.end - range.start + 1;
    }
  }
  var values = sheet.getRange(readStart, 1, readHeight, width).getDisplayValues();
  var readEnd = readStart + readHeight - 1;
  var colorFrom = Math.max(readStart, fullHeight - 699);
  var colorEnd = Math.min(readEnd, fullHeight);
  var colorRows = colorEnd >= colorFrom ? colorEnd - colorFrom + 1 : 0;
  var fonts = [];
  var backs = [];
  var backsAll = [];
  if (colorRows > 0) {
    try {
      fonts = sheet.getRange(colorFrom, 1, colorRows, 2).getFontColors();
      backs = sheet.getRange(colorFrom, 1, colorRows, 2).getBackgrounds();
      // Fondo de la fila completa (hasta 8 columnas) solo para detectar el
      // separador azul: debe estar pintada entera, no solo la columna A.
      backsAll = sheet.getRange(colorFrom, 1, colorRows, 8).getBackgrounds();
    } catch (error) {
      fonts = [];
      backs = [];
      backsAll = [];
    }
  }
  var richStart = Math.max(readStart, fullHeight - 159);
  var richEnd = Math.min(readEnd, fullHeight);
  var richValues = [];
  if (richEnd >= richStart) {
    try {
      richValues = sheet.getRange(richStart, 2, richEnd - richStart + 1, 1).getRichTextValues();
    } catch (error) {
      richValues = [];
    }
  }
  values.forEach(function (row, index) {
    if (!row.some(function (cell) { return String(cell).trim(); })) return;
    var cells = row.map(csvCell_);
    var sheetRow = readStart + index;
    var colorIndex = sheetRow - colorFrom;
    var mark = colorIndex >= 0 && fonts[colorIndex] ? paintHex_(fonts[colorIndex][1], backs[colorIndex][1]) : "";
    var name = colorIndex >= 0 && fonts[colorIndex] ? paintHex_(fonts[colorIndex][0], backs[colorIndex][0]) : "";
    var richIndex = sheetRow - richStart;
    var hint = richIndex >= 0 && richValues[richIndex] ? highlightSpans_(richValues[richIndex][0]) : "";
    if (mark || name || hint) cells.push(csvCell_("@@COLOR:m=" + (mark || "") + ";n=" + (name || "") + (hint ? ";h=" + hint : "")));
    var rowBg = colorIndex >= 0 && backsAll[colorIndex] ? rowSeparatorBg_(backsAll[colorIndex]) : "";
    if (rowBg) cells.push(csvCell_("@@BG:" + rowBg));
    cells.push(csvCell_("@@ROW:" + sheetRow));
    parts.push(cells.join(","));
  });
}

function dayRange_(sheet, selectedDay, height) {
  var fingerprint = fastFingerprint_();
  var key = "day_ranges_" + Utilities.base64EncodeWebSafe(fingerprint).slice(0, 100);
  var cached = null;
  try {
    cached = CacheService.getScriptCache().get(key);
    if (cached) {
      var parsed = JSON.parse(cached);
      if (parsed && parsed[selectedDay]) return parsed[selectedDay];
    }
  } catch (error) {}

  var markers = sheet.getRange(1, 1, height, Math.min(3, sheet.getLastColumn())).getDisplayValues();
  var ranges = {};
  var current = "";
  var start = 0;
  for (var i = 0; i < markers.length; i++) {
    var rowDay = exportDayKey_(markers[i].join(" "));
    if (!rowDay) continue;
    if (current && start) {
      if (!ranges[current]) ranges[current] = { start: start, end: i };
      else ranges[current].end = i;
    }
    current = rowDay;
    start = i + 1;
  }
  if (current && start) {
    if (!ranges[current]) ranges[current] = { start: start, end: height };
    else ranges[current].end = height;
  }
  try { CacheService.getScriptCache().put(key, JSON.stringify(ranges), 300); } catch (error) {}
  return ranges[selectedDay] || null;
}

function dayIndex_(selectedSheet) {
  if (selectedSheet === "MUEBLES ARMADOS") return armadoDayIndex_();
  var fingerprint = fastFingerprint_(), cacheKey = "day_index_" + Utilities.base64EncodeWebSafe(fingerprint).slice(0, 100), cache;
  try {
    cache = CacheService.getScriptCache();
    var cached = cache.get(cacheKey);
    if (cached) { var parsed = JSON.parse(cached); if (parsed && parsed.ok && parsed.fingerprint === fingerprint) return parsed; }
  } catch (error) {}
  var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
  if (!sheet) return { ok: false, error: "No está la hoja " + ENVIO_SHEET_NAME_ + "." };
  var height = Math.max(sheet.getLastRow(), 1), markers = sheet.getRange(1, 1, height, Math.min(8, sheet.getLastColumn())).getDisplayValues();
  var ranges = {}, current = "", start = 0;
  for (var i = 0; i < markers.length; i++) {
    var found = exportDayKey_(markers[i].join(" ")); if (!found) continue;
    if (current && start) { if (!ranges[current]) ranges[current] = { start: start, end: i, count: 0 }; else ranges[current].end = i; }
    current = found; start = i + 1;
  }
  if (current && start) { if (!ranges[current]) ranges[current] = { start: start, end: height, count: 0 }; else ranges[current].end = height; }
  Object.keys(ranges).forEach(function (day) { for (var row = ranges[day].start; row <= ranges[day].end; row++) { var v = markers[row - 1] || []; if (v.some(function (cell) { return String(cell || "").trim(); }) && !exportDayKey_(v.join(" "))) ranges[day].count++; } });
  var days = Object.keys(ranges).map(function (day) { return { id: day, label: day, startRow: ranges[day].start, endRow: ranges[day].end, count: ranges[day].count }; });
  var result = { ok: true, fingerprint: fingerprint, days: days };
  try { cache.put(cacheKey, JSON.stringify(result), 300); } catch (error) {}
  return result;
}

function armadoDayIndex_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName("MUEBLES ARMADOS"), props = PropertiesService.getScriptProperties();
  if (!sheet) return { ok: true, fingerprint: fastFingerprint_(), days: [], desarmadosSinEntregar: 0 };
  var last = sheet.getLastRow(), baseline = props.getProperty("armados_known_last_row");
  if (baseline === null) inicializarArmadosBaseline_(sheet);
  var fp = fastFingerprint_(), key = "armados_day_index_" + Utilities.base64EncodeWebSafe(fp).slice(0, 100);
  try { var cached = CacheService.getScriptCache().get(key); if (cached) { var parsed = JSON.parse(cached); if (parsed && parsed.fingerprint === fp) return parsed; } } catch (error) {}
  var grouped = {}, desarmados = 0;
  if (last > 0) {
    var cg = sheet.getRange(1, 3, last, 5).getDisplayValues(), ab = sheet.getRange(1, 1, last, 2).getDisplayValues(), rowDays = {}, current = "";
    for (var r = 0; r < last; r++) { var candidate = armadoDayKey_(cg[r][0], current); if (candidate) current = candidate; if (current) rowDays[r] = current; }
    for (var j = 0; j < last; j++) {
      if (!(String(ab[j][0] || "").trim() || String(ab[j][1] || "").trim())) continue;
      var vals = cg[j] || [], delivered = vals.some(function (v) { return norm_(v) === "ENTREGADO"; });
      var state = norm_(vals[2]);
      var unassembled = state !== "ARMADO";
      if (!delivered && unassembled) desarmados++;
      var day = rowDays[j]; if (!day) continue;
      if (!grouped[day]) grouped[day] = { count: 0, dispatchCount: 0, unassembledCount: 0 };
      grouped[day].count++;
      if (!delivered) grouped[day].dispatchCount++;
      if (!delivered && unassembled) grouped[day].unassembledCount++;
    }
  }
  var days = Object.keys(grouped).map(function (day) { return { id: day, label: day, count: grouped[day].count, dispatchCount: grouped[day].dispatchCount, unassembledCount: grouped[day].unassembledCount }; });
  var result = { ok: true, fingerprint: fp, days: days, desarmadosSinEntregar: desarmados };
  try { CacheService.getScriptCache().put(key, JSON.stringify(result), 300); } catch (error) {}
  return result;
}

function exportArmadosDay_(sheet, day, parts) {
  var selected = armadoDayKey_(day), last = sheet.getLastRow(); if (!selected || last < 1) return;
  var dates = sheet.getRange(1, 3, last, 1).getDisplayValues(), current = "", ranges = [], start = 0;
  for (var i = 0; i < dates.length; i++) {
    var found = armadoDayKey_(dates[i][0], current); if (found) current = found;
    if (current === selected) { if (!start) start = i + 1; }
    else if (start) { ranges.push({ start: start, end: i }); start = 0; }
  }
  if (start) ranges.push({ start: start, end: last });
  ranges.forEach(function (range) {
    var rows = sheet.getRange(range.start, 1, range.end - range.start + 1, 7).getDisplayValues();
    rows.forEach(function (vals, index) {
      if (!vals.some(function (v) { return String(v).trim(); })) return;
      vals[2] = selected;
      vals.push("@@ROW:" + (range.start + index)); parts.push(vals.map(csvCell_).join(","));
    });
  });
}

function armadoIdentity_(row) {
  var venta = norm_(String(row[0] || "")).replace(/\s+/g, " ").trim();
  var mueble = norm_(String(row[1] || "")).replace(/\s+/g, " ").trim();
  return venta || mueble ? JSON.stringify([venta, mueble]) : "";
}

function inicializarArmadosBaseline_(sheet) {
  var props = PropertiesService.getScriptProperties(), last = sheet.getLastRow();
  var existing = props.getProperties(), updates = { armados_known_last_row: String(last) };
  Object.keys(existing).forEach(function (key) {
    if (key.indexOf("armados_row_sig_") === 0) props.deleteProperty(key);
  });
  // Formato nuevo: todas las firmas en UNA propiedad JSON (el cupo es de 50).
  var baseline = {};
  if (last > 0) {
    var rows = sheet.getRange(1, 1, last, 3).getDisplayValues(), currentDay = "";
    rows.forEach(function (row, index) {
      var candidate = armadoDayKey_(row[2]); if (candidate) currentDay = candidate;
      var identity = armadoIdentity_(row);
      if (identity) baseline["armados_row_sig_" + (index + 1)] = JSON.stringify([identity, currentDay]);
    });
  }
  updates["armados_baseline"] = JSON.stringify(baseline);
  props.setProperties(updates);
}

function registrarNuevosArmados_(sheet, revision, event) {
  var props = PropertiesService.getScriptProperties(), last = sheet.getLastRow();
  var known = props.getProperty("armados_known_last_row");
  if (known === null) { inicializarArmadosBaseline_(sheet); return; }
  var previous = Number(known) || 0, first = Math.max(1, previous + 1), end = last, selectedRows = {};
  var range = event && event.range;
  if (range && range.getSheet().getName() === sheet.getName()) {
    var firstColumn = range.getColumn(), lastColumn = firstColumn + range.getNumColumns() - 1;
    if (firstColumn > 3 || lastColumn < 1) return;
    first = range.getRow();
    end = Math.min(last, first + range.getNumRows() - 1);
    for (var selected = first; selected <= end; selected++) selectedRows[selected] = true;
  } else if (first > end) {
    props.setProperty("armados_known_last_row", String(last));
    return;
  } else {
    for (var appended = first; appended <= end; appended++) selectedRows[appended] = true;
  }
  if (end < 1) return;
  var rows = sheet.getRange(1, 1, end, 3).getDisplayValues();
  if (range && range.getSheet().getName() === sheet.getName()) {
    var rangeEnd = end, expandThroughGroup = false;
    for (var headerRow = first; headerRow <= end; headerRow++) {
      var header = rows[headerRow - 1] || [];
      if (armadoDayKey_(header[2]) && !armadoIdentity_(header)) expandThroughGroup = true;
    }
    if (expandThroughGroup && last > end) {
      end = last;
      rows = sheet.getRange(1, 1, end, 3).getDisplayValues();
    }
    for (var groupHeader = first; groupHeader <= rangeEnd; groupHeader++) {
      var groupRow = rows[groupHeader - 1] || [];
      if (!armadoDayKey_(groupRow[2]) || armadoIdentity_(groupRow)) continue;
      for (var following = groupHeader + 1; following <= last; following++) {
        if (armadoDayKey_((rows[following - 1] || [])[2])) break;
        selectedRows[following] = true;
      }
    }
  }
  var updates = { armados_known_last_row: String(last) }, events = readEvents_();
  var baseline = {};
  try { baseline = JSON.parse(props.getProperty("armados_baseline") || "{}") || {}; } catch (error) { baseline = {}; }
  var currentDay = "", created = false;
  for (var index = 0; index < rows.length; index++) {
    var row = rows[index], dayCandidate = armadoDayKey_(row[2]);
    if (dayCandidate) currentDay = dayCandidate;
    var rowNum = index + 1;
    if (!selectedRows[rowNum]) continue;
    var key = "armados_row_sig_" + rowNum, identity = armadoIdentity_(row);
    if (!identity) { baseline[key] = ""; continue; }
    var signature = JSON.stringify([identity, currentDay]), old = armadoRowSig_(props, rowNum) || baseline[key] || "", oldParts = [];
    try { oldParts = JSON.parse(old) || []; } catch (error) {}
    var oldIdentity = String(oldParts[0] || ""), oldDay = String(oldParts[1] || "");
    var identityChanged = identity !== oldIdentity, dayAdded = !oldDay && Boolean(currentDay);
    baseline[key] = signature;
    var values = sheet.getRange(rowNum, 1, 1, 7).getDisplayValues()[0];
    if (String(values[1] || "").trim() && currentDay && (identityChanged || dayAdded)) {
      events.push({ id: revision + "-armado-" + rowNum, revision: revision, kind: "armado", row: rowNum, day: currentDay, values: values });
      created = true;
    }
  }
  if (created) {
    while (events.length > 100) events.shift();
    updates.events = JSON.stringify(events);
  }
  updates["armados_baseline"] = JSON.stringify(baseline);
  props.setProperties(updates);
}

function highlightSpans_(rich) {
  if (!rich) return "";
  var full = String(rich.getText() || "");
  if (!full) return "";
  var runs = rich.getRuns();
  if (!runs || !runs.length) return "";
  var styles = [];
  var at = 0;
  for (var i = 0; i < runs.length; i++) {
    var run = runs[i];
    var text = String(run.getText() || "");
    var style = run.getTextStyle();
    var start = typeof run.getStartIndex === "function" ? run.getStartIndex() : at;
    var end = typeof run.getEndIndex === "function" ? run.getEndIndex() : start + text.length;
    styles.push({
      start: start,
      end: end,
      bold: Boolean(style && style.isBold && style.isBold() === true),
      color: String((style && style.getForegroundColor && style.getForegroundColor()) || "").toLowerCase(),
    });
    at = end;
  }
  var total = full.length;
  var boldCount = 0;
  var score = {};
  styles.forEach(function (item) {
    var len = Math.max(0, item.end - item.start);
    if (item.bold) boldCount += len;
    var key = item.color || "#000000";
    score[key] = (score[key] || 0) + len;
  });
  var base = "#000000";
  var best = -1;
  Object.keys(score).forEach(function (key) {
    if (score[key] > best) {
      best = score[key];
      base = key;
    }
  });
  var allBold = boldCount >= total && total > 0;
  var spans = [];
  styles.forEach(function (item) {
    if (item.end <= item.start) return;
    var different = item.color && item.color !== base && item.color !== "#000000" && item.color !== "#ffffff" && item.color !== "#fff";
    if ((item.bold && !allBold) || different) spans.push(item.start + "-" + item.end);
  });
  var covered = spans.reduce(function (sum, span) {
    var bits = span.split("-");
    return sum + (Number(bits[1]) - Number(bits[0]));
  }, 0);
  if (!spans.length || covered >= total) return "";
  return spans.join("|");
}

function paintHex_(font, back) {
  var f = keptColor_(font);
  var b = keptColor_(back);
  if (isStatus_(f)) return f;
  if (isStatus_(b)) return b;
  return "";
}

function isStatus_(hex) {
  return (
    hex === "#4a86e8" ||
    hex === "#ff00ff" ||
    hex === "#00ff00" ||
    hex === "#ffff00" ||
    hex === "#ff9900" ||
    hex === "#00ffff" ||
    hex === "#ff0000"
  );
}

function keptColor_(value) {
  var hex = String(value || "").trim().toLowerCase();
  if (!hex || hex === "#000000" || hex === "#ffffff" || hex === "#fff" || hex === "#000") return "";
  return hex;
}


function rowSeparatorBg_(backsRow) {
  // Separador de vuelta: la fila ENTERA pintada de azul estandar (todas las
  // columnas leidas), no solo la celda A. Devuelve el hex si se cumple.
  if (!backsRow || !backsRow.length) return "";
  var hex = "";
  for (var c = 0; c < backsRow.length; c++) {
    var v = String(backsRow[c] || "").toLowerCase();
    if (v !== "#3c78d8" && v !== "#3d85c6") return "";
    hex = v;
  }
  return hex;
}

function csvCell_(value) {
  var text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

function pintarEnviosBatch_(data) {
  var operations = data && data.operations;
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 50) {
    return { ok: false, error: "El lote debe incluir entre 1 y 50 operaciones." };
  }
  var seen = {};
  for (var i = 0; i < operations.length; i++) {
    var item = operations[i];
    var id = String(item && item.operationId || "").trim();
    if (!id || id.length > 240 || seen[id]) return { ok: false, error: "Cada operación del lote requiere un operationId único." };
    if (!item || typeof item.day !== "string" || !item.day.trim() || typeof item.tagged !== "boolean" || !(item.color === null || typeof item.color === "string")) {
      return { ok: false, error: "El lote contiene una operación de pintado inválida." };
    }
    seen[id] = true;
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (error) {
    return { ok: false, error: "Hay otra sincronización en curso. Probá de nuevo." };
  }
  try {
    // Optimización de tiempo: la hoja se lee UNA sola vez para todo el
    // lote (antes: por operación se leían la hoja entera dos veces, más
    // dayLabelsUntil_ dos veces, más flush por operación). Acá se buscan
    // todas las filas en memoria, se pinta y se audita igual que
    // pintarEnvio_ (mismos chequeos de identidad/esperado/idempotencia),
    // y la tarea pesada de Armados (marcarCambio_) se difiere al final
    // del tramo. Si Google corta igual, lo ya pintado quedó auditado y
    // la reintentada con el mismo operationId devuelve idempotent.
    var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
    if (!sheet) return { ok: false, error: "No está la hoja " + ENVIO_SHEET_NAME_ + "." };
    var auditSheet = auditSheet_();
    var last = sheet.getLastRow();
    if (last < 2) return { ok: false, error: "La hoja de envíos está vacía." };
    var allValues = sheet.getRange(1, 1, last, 5).getDisplayValues();
    var markerRows = sheet.getRange(1, 1, last, Math.min(3, sheet.getLastColumn())).getDisplayValues();
    var dayLabels = {};
    var currentDayLabel = "";
    for (var mi = 0; mi < markerRows.length; mi++) {
      var foundLabel = exportDayKey_(markerRows[mi].join(" "));
      if (foundLabel) currentDayLabel = foundLabel;
      if (currentDayLabel) dayLabels[mi + 1] = currentDayLabel;
    }
    var paintCache = {};
    function paintStateCached_(rowNum) {
      if (!paintCache[rowNum]) paintCache[rowNum] = envioPaintState_(sheet, rowNum);
      return paintCache[rowNum];
    }
    function findStrictRow_(item) {
      var expectedDay = exportDayKey_(item.day || "");
      if (!expectedDay) return { error: "El lote requiere un día de envío válido." };
      var clienteN = norm_(item.cliente);
      var muebleN = norm_(item.mueble).slice(0, 80);
      var transN = norm_(item.trans);
      var ventaC = compact_(item.venta);
      var matches = [];
      for (var r = 2; r <= last; r++) {
        if (norm_(dayLabels[r] || "") !== norm_(expectedDay)) continue;
        if (envioIdentityMatches_(allValues[r - 1], item, clienteN, muebleN, transN, ventaC)) matches.push(r);
      }
      if (matches.length > 1) return { ambiguous: true };
      return matches.length === 1 ? { row: matches[0] } : {};
    }
    var results = operations.map(function (item) {
      try {
        var finish = function (result) {
          var status = result.ok ? "applied" : result.notFound ? "notFound"
            : result.superseded ? "superseded" : result.conflict ? "conflict" : "failed";
          return {
            operationId: String(item.operationId),
            status: status,
            ok: result.ok === true,
            row: result.row,
            color: result.color,
            tagged: result.tagged,
            revision: result.revision,
            idempotent: result.idempotent === true,
            overwritten: result.overwritten === true,
            error: result.error,
          };
        };
        var strict = item.strictExpected === true;
        var foundInfo = strict ? findStrictRow_(item) : (function () {
          var requestedRow = Number(item.row) || 0;
          var clienteN2 = norm_(item.cliente);
          var muebleN2 = norm_(item.mueble).slice(0, 80);
          var transN2 = norm_(item.trans);
          var ventaC2 = compact_(item.venta);
          if (requestedRow >= 2 && requestedRow <= last && envioIdentityMatches_(allValues[requestedRow - 1], item, clienteN2, muebleN2, transN2, ventaC2)) return { row: requestedRow };
          var foundRows = [];
          for (var rr = 2; rr <= last; rr++) {
            if (envioIdentityMatches_(allValues[rr - 1], item, clienteN2, muebleN2, transN2, ventaC2)) foundRows.push(rr);
          }
          if (foundRows.length > 1) return { ambiguous: true };
          return foundRows.length === 1 ? { row: foundRows[0] } : {};
        })();
        if (foundInfo.error) return finish({ ok: false, error: foundInfo.error });
        if (foundInfo.ambiguous) return finish({ ok: false, conflict: true, ambiguous: true, error: "Hay más de una fila con la identidad de este envío; no se pintó ninguna." });
        if (!foundInfo.row) return finish({ ok: false, notFound: true, error: "El envío cambió o fue eliminado. Actualizá la vista antes de editar." });
        var found = foundInfo.row;
        var operationId = String(item.operationId || "").trim().slice(0, 240);
        var previousAuditRow = operationId ? findAuditRow_(auditSheet, operationId) : 0;
        var prior = null;
        if (previousAuditRow) prior = auditSheet.getRange(previousAuditRow, 1, 1, 15).getValues()[0];
        var venta = compact_(item.venta);
        var cliente = norm_(item.cliente);
        var mueble = norm_(item.mueble).slice(0, 80);
        var trans = norm_(item.trans);
        var expectedDay2 = strict ? exportDayKey_(item.day || "") : "";
        var previousPaint = paintStateCached_(found);
        if (previousAuditRow) {
          var sameAuditPayload = compact_(prior[6]) === venta && norm_(prior[7]) === cliente
            && norm_(prior[8]).slice(0, 80) === mueble && norm_(prior[9]) === trans
            && (strict !== true || norm_(prior[5]) === norm_(expectedDay2))
            && (prior[12] || null) === (item.color || null) && (prior[13] === true) === (item.tagged === true);
          if (!sameAuditPayload) {
            return finish({ ok: false, conflict: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "El operationId ya existe con un contenido distinto." });
          }
          var auditStatus = String(prior[3]);
          var desiredAlreadyApplied = previousPaint.color === (prior[12] || null) && previousPaint.tagged === (prior[13] === true);
          if (desiredAlreadyApplied) {
            if (auditStatus !== "CONFIRMADA") finishAudit_(auditSheet, previousAuditRow, "CONFIRMADA", found);
            return finish({ ok: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), idempotent: true });
          }
          if (auditStatus === "CONFIRMADA") {
            return finish({ ok: false, conflict: true, superseded: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "Esta operación ya fue confirmada pero quedó superada por una acción posterior." });
          }
          var auditBeforeStillCurrent = previousPaint.color === (prior[10] || null) && previousPaint.tagged === (prior[11] === true);
          if (!auditBeforeStillCurrent || auditStatus === "CONFLICTO") {
            finishAudit_(auditSheet, previousAuditRow, "CONFLICTO", found);
            return finish({ ok: false, conflict: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "Esta repetición quedó superada por una acción posterior. Realizá una nueva acción para volver a aplicar el estado." });
          }
        }
        var overwritten =
          (item.expectedColor !== undefined && previousPaint.color !== (item.expectedColor || null)) ||
          (item.expectedTagged !== undefined && previousPaint.tagged !== Boolean(item.expectedTagged));
        if (strict && overwritten) {
          return finish({ ok: false, conflict: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "Sheets cambió desde la lectura base; el pedido requiere resolver el conflicto." });
        }
        var auditRow = previousAuditRow || appendAuditStarted_(auditSheet, {
          operationId: operationId || Utilities.getUuid(),
          actor: String(item.actor || "usuario").trim().replace(/\s+/g, " ").slice(0, 254) || "usuario",
          row: found,
          day: dayLabels[found] || "",
          venta: venta,
          cliente: String(item.cliente || "").slice(0, 160),
          mueble: String(item.mueble || "").slice(0, 1000),
          trans: String(item.trans || "").slice(0, 160),
          beforeColor: previousPaint.color || null,
          beforeTagged: previousPaint.tagged === true,
          afterColor: item.color || null,
          afterTagged: item.tagged === true,
        });
        operationId = String(auditSheet.getRange(auditRow, 1).getValue());
        sheet.getRange(found, 2).setFontColor(item.muebleColor || null);
        sheet.getRange(found, 1).setFontColor(item.nombreColor || null);
        SpreadsheetApp.flush();
        var nextPaint = envioPaintState_(sheet, found);
        paintCache[found] = nextPaint;
        finishAudit_(auditSheet, auditRow, "CONFIRMADA", found);
        registrarEventoFila_(sheet, found, previousPaint, nextPaint);
        return finish({
          ok: true,
          row: found,
          operationId: operationId,
          overwritten: overwritten,
          color: nextPaint.color || null,
          tagged: nextPaint.tagged === true,
          revision: Number(versionRevision_() || 0),
        });
      } catch (error) {
        return { operationId: String(item.operationId), status: "failed", ok: false, error: String(error) };
      }
    });
    // Una sola vez por tramo (antes: por operación, leyendo toda la
    // pestaña de Armados): bump de revisión + baseline de Armados +
    // invalidación de caché. Se hace después de pintar/auditar todo, y
    // solo si hubo al menos un pintado real: una reintentada 100%
    // idempotente no debe mover la revisión de la hoja.
    var anyRealPaint = results.some(function (r) { return r.status === "applied" && r.idempotent !== true; });
    if (anyRealPaint) {
      try { marcarCambio(); } catch (error) {}
      try { invalidarCache_(); } catch (error) {}
    }
    return { ok: true, results: results };
  } finally {
    try { lock.releaseLock(); } catch (error) {}
  }
}

function pintarEnvio_(data, batchLockHeld) {
  // LockService mantiene la comparación y la escritura como una operación atómica.
  var lock = batchLockHeld ? null : LockService.getScriptLock();
  if (!batchLockHeld) {
    try {
      lock.waitLock(10000);
    } catch (error) {
      return { ok: false, error: "Hay otra sincronización en curso. Probá de nuevo." };
    }
  }
  try {
  var sheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
  if (!sheet) return { ok: false, error: "No está la hoja " + ENVIO_SHEET_NAME_ + "." };
  var operationId = String(data.operationId || "").trim().slice(0, 240);
  var auditSheet = auditSheet_();
  var previousAuditRow = operationId ? findAuditRow_(auditSheet, operationId) : 0;
  if (previousAuditRow) {
    var prior = auditSheet.getRange(previousAuditRow, 1, 1, 15).getValues()[0];
  }
  var last = sheet.getLastRow();
  if (last < 2) return { ok: false, error: "La hoja de envíos está vacía." };
  var venta = compact_(data.venta);
  var cliente = norm_(data.cliente);
  var mueble = norm_(data.mueble).slice(0, 80);
  var trans = norm_(data.trans);
  var found = -1;
  var requestedRow = Number(data.row) || 0;
  if (data.strictExpected === true) {
    var expectedDay = exportDayKey_(data.day || "");
    if (!expectedDay) return { ok: false, error: "El lote requiere un día de envío válido." };
    var strictDays = dayLabelsUntil_(sheet, last);
    var strictValues = sheet.getRange(1, 1, last, 5).getDisplayValues();
    var strictMatches = [];
    for (var strictIndex = 1; strictIndex < strictValues.length; strictIndex++) {
      if (norm_(strictDays[strictIndex + 1]) === norm_(expectedDay)
        && envioIdentityMatches_(strictValues[strictIndex], data, cliente, mueble, trans, venta)) strictMatches.push(strictIndex + 1);
    }
    if (strictMatches.length > 1) {
      return { ok: false, conflict: true, ambiguous: true, error: "Hay más de una fila con la identidad de este envío; no se pintó ninguna." };
    }
    if (strictMatches.length === 1) found = strictMatches[0];
  } else if (requestedRow >= 2 && requestedRow <= last) {
    var known = sheet.getRange(requestedRow, 1, 1, 5).getDisplayValues()[0];
    if (envioIdentityMatches_(known, data, cliente, mueble, trans, venta)) found = requestedRow;
  }

  if (found < 0 && data.strictExpected !== true) {
    var values = sheet.getRange(1, 1, last, 5).getDisplayValues();
    var matches = [];
    for (var i = 1; i < values.length; i++) {
      if (envioIdentityMatches_(values[i], data, cliente, mueble, trans, venta)) matches.push(i + 1);
    }
    if (matches.length > 1) {
      return { ok: false, conflict: true, error: "La fila cambió y hay más de un envío coincidente. Actualizá la vista y elegí el registro otra vez." };
    }
    if (matches.length === 1) found = matches[0];
  }
  if (found < 0) return { ok: false, notFound: true, error: "El envío cambió o fue eliminado. Actualizá la vista antes de editar." };

  var previousPaint = envioPaintState_(sheet, found);
  if (previousAuditRow) {
    var sameAuditPayload = compact_(prior[6]) === venta && norm_(prior[7]) === cliente
      && norm_(prior[8]).slice(0, 80) === mueble && norm_(prior[9]) === trans
      && (data.strictExpected !== true || norm_(prior[5]) === norm_(expectedDay))
      && (prior[12] || null) === (data.color || null) && (prior[13] === true) === (data.tagged === true);
    if (!sameAuditPayload) {
      return { ok: false, conflict: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "El operationId ya existe con un contenido distinto." };
    }
    var auditStatus = String(prior[3]);
    var desiredAlreadyApplied = previousPaint.color === (prior[12] || null) && previousPaint.tagged === (prior[13] === true);
    if (desiredAlreadyApplied) {
      if (auditStatus !== "CONFIRMADA") finishAudit_(auditSheet, previousAuditRow, "CONFIRMADA", found);
      return { ok: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), idempotent: true };
    }
    // Repetir una operación ya confirmada nunca debe reponer un estado viejo.
    // Una acción nueva tiene otro operationId y siempre puede sobrescribir.
    if (auditStatus === "CONFIRMADA") {
      return { ok: false, conflict: true, superseded: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "Esta operación ya fue confirmada pero quedó superada por una acción posterior." };
    }
    var auditBeforeStillCurrent = previousPaint.color === (prior[10] || null) && previousPaint.tagged === (prior[11] === true);
    if (!auditBeforeStillCurrent || auditStatus === "CONFLICTO") {
      finishAudit_(auditSheet, previousAuditRow, "CONFLICTO", found);
      return { ok: false, conflict: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "Esta repetición quedó superada por una acción posterior. Realizá una nueva acción para volver a aplicar el estado." };
    }
  }
  var overwritten =
    (data.expectedColor !== undefined && previousPaint.color !== (data.expectedColor || null)) ||
    (data.expectedTagged !== undefined && previousPaint.tagged !== Boolean(data.expectedTagged));
  if (data.strictExpected === true && overwritten) {
    return { ok: false, conflict: true, row: found, operationId: operationId, color: previousPaint.color, tagged: previousPaint.tagged, revision: Number(versionRevision_() || 0), error: "Sheets cambió desde la lectura base; el pedido requiere resolver el conflicto." };
  }
  var dayLabels = dayLabelsUntil_(sheet, found);
  var auditRow = previousAuditRow || appendAuditStarted_(auditSheet, {
    operationId: operationId || Utilities.getUuid(),
    actor: String(data.actor || "usuario").trim().replace(/\s+/g, " ").slice(0, 254) || "usuario",
    row: found,
    day: dayLabels[found] || "",
    venta: venta,
    cliente: String(data.cliente || "").slice(0, 160),
    mueble: String(data.mueble || "").slice(0, 1000),
    trans: String(data.trans || "").slice(0, 160),
    beforeColor: previousPaint.color || null,
    beforeTagged: previousPaint.tagged === true,
    afterColor: data.color || null,
    afterTagged: data.tagged === true,
  });
  operationId = String(auditSheet.getRange(auditRow, 1).getValue());
  sheet.getRange(found, 2).setFontColor(data.muebleColor || null);
  sheet.getRange(found, 1).setFontColor(data.nombreColor || null);
  SpreadsheetApp.flush();
  var nextPaint = envioPaintState_(sheet, found);
  finishAudit_(auditSheet, auditRow, "CONFIRMADA", found);
  marcarCambio();
  var sheetRevision = Number(versionRevision_() || 0);
  registrarEventoFila_(sheet, found, previousPaint, nextPaint);
  invalidarCache_();
  return {
    ok: true,
    row: found,
    operationId: operationId,
    overwritten: overwritten,
    color: nextPaint.color || null,
    tagged: nextPaint.tagged === true,
    revision: sheetRevision,
  };
  } finally {
    if (!batchLockHeld) try { lock.releaseLock(); } catch (error) {}
  }
}

function auditSheet_() {
  var spreadsheet = SpreadsheetApp.getActive();
  var sheet = spreadsheet.getSheetByName(AUDIT_SHEET_NAME_);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(AUDIT_SHEET_NAME_);
    sheet.appendRow(["operationId", "createdAt", "actor", "result", "row", "day", "venta", "cliente", "mueble", "transporte", "beforeColor", "beforeTagged", "afterColor", "afterTagged", "updatedAt"]);
    sheet.hideSheet();
  }
  return sheet;
}

function findAuditRow_(sheet, operationId) {
  if (!operationId || sheet.getLastRow() < 2) return 0;
  var match = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).createTextFinder(operationId).matchEntireCell(true).findNext();
  return match ? match.getRow() : 0;
}

function appendAuditStarted_(sheet, item) {
  var now = new Date();
  sheet.appendRow([item.operationId, now, item.actor, "INICIADA", item.row, item.day, item.venta, item.cliente, item.mueble, item.trans, item.beforeColor, item.beforeTagged, item.afterColor, item.afterTagged, now]);
  return sheet.getLastRow();
}

function finishAudit_(sheet, row, result, actualRow) {
  sheet.getRange(row, 4).setValue(result);
  sheet.getRange(row, 5).setValue(actualRow);
  sheet.getRange(row, 15).setValue(new Date());
  SpreadsheetApp.flush();
}

function operationStatus_(operationId) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    var audit = SpreadsheetApp.getActive().getSheetByName(AUDIT_SHEET_NAME_);
    if (!audit) return { ok: true, status: "no_encontrada" };
    var auditRow = findAuditRow_(audit, String(operationId || "").slice(0, 240));
    if (!auditRow) return { ok: true, status: "no_encontrada" };
    var record = audit.getRange(auditRow, 1, 1, 15).getValues()[0];
    var status = String(record[3] || "INICIADA");
    var envioSheet = SpreadsheetApp.getActive().getSheetByName(ENVIO_SHEET_NAME_);
    if (!envioSheet) return { ok: false, error: "No está la hoja " + ENVIO_SHEET_NAME_ + "." };
    var identity = { venta: record[6], cliente: record[7], mueble: record[8], trans: record[9] };
    var row = Number(record[4]) || 0;
    var last = envioSheet.getLastRow();
    var matches = [];
    if (row >= 2 && row <= last && envioIdentityMatches_(envioSheet.getRange(row, 1, 1, 5).getDisplayValues()[0], identity, norm_(identity.cliente), norm_(identity.mueble).slice(0, 80), norm_(identity.trans), compact_(identity.venta))) matches.push(row);
    if (!matches.length && last >= 2) {
      var values = envioSheet.getRange(2, 1, last - 1, 5).getDisplayValues();
      for (var i = 0; i < values.length; i++) if (envioIdentityMatches_(values[i], identity, norm_(identity.cliente), norm_(identity.mueble).slice(0, 80), norm_(identity.trans), compact_(identity.venta))) matches.push(i + 2);
    }
    if (matches.length !== 1) return { ok: true, status: "conflicto", error: "No se pudo identificar una única fila actual." };
    row = matches[0];
    var actual = envioPaintState_(envioSheet, row);
    var desired = actual.color === (record[12] || null) && actual.tagged === (record[13] === true);
    if (status === "CONFIRMADA") {
      if (desired) return { ok: true, status: "confirmada", row: row, color: actual.color, tagged: actual.tagged, revision: Number(versionRevision_() || 0) };
      return { ok: true, status: "conflicto", row: row, color: actual.color, tagged: actual.tagged, revision: Number(versionRevision_() || 0) };
    }
    if (desired) {
      finishAudit_(audit, auditRow, "CONFIRMADA", row);
      return { ok: true, status: "confirmada", row: row, color: actual.color, tagged: actual.tagged, revision: Number(versionRevision_() || 0) };
    }
    var before = actual.color === (record[10] || null) && actual.tagged === (record[11] === true);
    if (before && status === "INICIADA") return { ok: true, status: "iniciada" };
    finishAudit_(audit, auditRow, "CONFLICTO", row);
    return { ok: true, status: "conflicto", row: row, color: actual.color, tagged: actual.tagged, revision: Number(versionRevision_() || 0) };
  } catch (error) {
    return { ok: false, error: String(error) };
  } finally {
    try { lock.releaseLock(); } catch (error) {}
  }
}

function envioIdentityMatches_(row, data, cliente, mueble, trans, venta) {
  var sameClient = norm_(row[0]) === cliente;
  var sameMueble = norm_(row[1]).slice(0, 80) === mueble;
  var sameTrans = norm_(row[2] || "SIN TRANSPORTE") === (trans || "SIN TRANSPORTE");
  var sameVenta = venta ? compact_(row[4]) === venta : true;
  return sameClient && sameMueble && sameTrans && sameVenta;
}

function registrarEventoFila_(sheet, row, previousPaint, nextPaint) {
  var props = PropertiesService.getScriptProperties();
  var revision = String(versionRevision_() || new Date().getTime());
  var values = sheet.getRange(row, 1, 1, 5).getDisplayValues()[0];
  var fonts = sheet.getRange(row, 1, 1, 2).getFontColors()[0];
  var backs = sheet.getRange(row, 1, 1, 2).getBackgrounds()[0];
  var days = dayLabelsUntil_(sheet, row);
  var events = readEvents_();
  events.push({
    id: revision + "-paint-" + row,
    revision: revision,
    row: row,
    day: days[row] || "",
    trans: values[2] || "",
    values: values,
    mark: paintHex_(fonts[1], backs[1]),
    name: paintHex_(fonts[0], backs[0]),
    beforeColor: previousPaint && previousPaint.color ? previousPaint.color : null,
    afterColor: nextPaint && nextPaint.color ? nextPaint.color : null,
    kind: nextPaint && nextPaint.color === "cancelado" && (!previousPaint || previousPaint.color !== "cancelado") ? "cancelado" : "estado",
  });
  while (events.length > 100) events.shift();
  props.setProperty("events", JSON.stringify(events));
}

function markIdFromHex_(hex) {
  var ids = {
    "#4a86e8": "incompleto",
    "#ff00ff": "completo",
    "#00ff00": "separado",
    "#ffff00": "bajar",
    "#ff9900": "control1",
    "#00ffff": "control2",
    "#ff0000": "cancelado",
  };
  return ids[String(hex || "").toLowerCase()] || null;
}

function envioPaintState_(sheet, row) {
  var fonts = sheet.getRange(row, 1, 1, 2).getFontColors()[0];
  var backs = sheet.getRange(row, 1, 1, 2).getBackgrounds()[0];
  var name = markIdFromHex_(paintHex_(fonts[0], backs[0]));
  var furniture = markIdFromHex_(paintHex_(fonts[1], backs[1]));
  var canceled = name === "cancelado" || furniture === "cancelado";
  return {
    color: canceled ? "cancelado" : furniture || name,
    tagged: !canceled && Boolean(name),
  };
}

function actualizarArmado_(data) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (error) {
    return { ok: false, error: "Hay otra actualización en curso. Probá de nuevo." };
  }
  try {
    var sheet = SpreadsheetApp.getActive().getSheetByName("MUEBLES ARMADOS");
    if (!sheet) return { ok: false, error: "No está la hoja MUEBLES ARMADOS." };
    var row = Number(data.row) || 0;
    var last = sheet.getLastRow();
    var found = -1;
    if (row >= 2 && row <= last) {
      var currentVenta = compact_(sheet.getRange(row, 1).getDisplayValue());
      var currentText = norm_(sheet.getRange(row, 2).getDisplayValue());
      var venta = compact_(data.venta);
      var sku = norm_(data.sku);
      if ((!venta || currentVenta === venta) && (!sku || currentText.indexOf(sku) >= 0)) found = row;
    }
    if (found < 0) {
      var values = sheet.getRange(1, 1, last, 2).getDisplayValues();
      var venta = compact_(data.venta);
      var sku = norm_(data.sku);
      var mueble = norm_(data.mueble);
      for (var i = values.length - 1; i >= 1; i--) {
        var sameVenta = venta && compact_(values[i][0]) === venta;
        var sameSku = sku && norm_(values[i][1]).indexOf(sku) >= 0;
        var sameMueble = mueble && norm_(values[i][1]).slice(0, 160) === mueble.slice(0, 160);
        if (sameVenta || sameSku || sameMueble) {
          found = i + 1;
          break;
        }
      }
    }
    if (found < 0) return { ok: false, error: "No encontré esa fila en MUEBLES ARMADOS." };
    var separado = norm_(data.separado == null ? sheet.getRange(found, 4).getDisplayValue() : data.separado);
    var estado = norm_(data.estado == null ? sheet.getRange(found, 5).getDisplayValue() : data.estado);
    if (estado === "ARMADO" && separado !== "SI") return { ok: false, error: "No se puede marcar ARMADO si el mueble no está separado (SEPARADO debe ser SI)." };
    if (estado === "EN PROCESO" && separado !== "SI") return { ok: false, error: "No se puede marcar EN PROCESO si el mueble no está separado (SEPARADO debe ser SI)." };
    // Solo una instrucción explícita separado=NO limpia estado; de otro modo se conserva.
    if (data.separado != null && norm_(data.separado) === "NO") estado = "";
    sheet.getRange(found, 4).setValue(data.separado == null ? "" : data.separado);
    sheet.getRange(found, 5).setValue(estado);
    marcarCambio();
    invalidarCache_();
    return { ok: true, row: found };
  } catch (error) {
    return { ok: false, error: String(error) };
  } finally {
    try { lock.releaseLock(); } catch (error) {}
  }
}

function norm_(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function compact_(value) {
  return norm_(value).replace(/\s/g, "");
}
