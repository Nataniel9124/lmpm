# LMPM

App interna de Muebles Económicos para trabajar sobre la planilla de precios y stock: muestra tres pestañas (**Envíos Interior**, **Muebles Armados** y **Lista de Precios**), permite marcar estados de envío/armado entre usuarios en tiempo real vía Firestore, y sincroniza esos cambios a la planilla de Google Sheets pintando las celdas correspondientes a través de un Apps Script.

## Arquitectura

```
Google Sheets (planilla "Precios y Stock")
        ▲  │  lectura por pestaña/día + pintado por lote (POST)
        │  ▼
   Apps Script (apps-script/Codigo.gs)   ← token compartido fail-closed
        ▲  │
        │  ▼
   Netlify (función serverless `server`)  ← APPS_SCRIPT_TOKEN (secreto)
        ▲  │
        │  ▼
   App React (TanStack Start + Vite + Nitro)
        ▲  │
        │  ▼
   Firestore (lmpm_live_state, lmpm_operations, lmpm_presence,
              lmpm_notifications, lmpm_dispatch)
```

- La app **solo lee tres hojas**: `ENVIOS INTERIOR DIC`, `MUEBLES ARMADOS` y `LISTA DE PRECIOS`. El resto de pestañas de la planilla no se lee ni se referencia.
- Los cambios de estado se publican primero en Firestore (`lmpm_live_state`, estado `pendiente`/`dirty:true`, con revisión CAS). Al tocar **Sincronizar**, la app pide un snapshot fresco del día al Apps Script, planifica el pintado contra la hoja y manda los lotes (de a 5) al script, que pinta y audita cada fila. Solo después se confirma el documento en Firestore (`confirmado`, `dirty:false`).
- La versión desplegada se ve en el header de la app (`v` + primeros 7 caracteres del commit; `local` en desarrollo). Sirve para confirmar qué build está corriendo en cada dispositivo.

## Despliegue

### App (Netlify)

Un push a `main` dispara el deploy automático en Netlify (`npm run build:netlify`). No hace falta ningún paso manual. Verificar que el deploy quede `ready` y que su `commit_ref` coincida con el commit pusheado.

### Apps Script (manual, solo cuando cambia `apps-script/Codigo.gs`)

1. Abrir el proyecto de Apps Script y pegar el contenido de `apps-script/Codigo.gs`.
2. **No** ejecutar `instalarToken` salvo que se esté rotando el token (ver abajo): el token ya vive en la propiedad `version` del script.
3. Publicar una **versión nueva** de la implementación (Manage deployments → Edit → New version). Sin publicar versión nueva, la URL `/exec` sigue corriendo el código anterior.

### Reglas de Firestore

Hay un solo archivo de reglas: `firestore.rules` (lo apunta `firebase.json`). Para publicarlas: Firebase Console → Firestore → Reglas, o `firebase deploy --only firestore:rules` con una sesión autenticada. El test de reglas corre contra ese mismo archivo:

```bash
npm run test:firestore-rules   # emulador local, proyecto demo-lmpm-phase1
```

## Variables de entorno

En Netlify (Settings → Environment variables):

| Variable | Notas |
|---|---|
| `APPS_SCRIPT_URL` | URL `/exec` de la implementación publicada del Apps Script. |
| `APPS_SCRIPT_TOKEN` | **Secreto.** Mismo valor que el token embebido en la propiedad `version` del Apps Script (`<revision>#<token>`). Sin él (≥32 caracteres) el build de Netlify falla a propósito y el script rechaza todo (fail-closed). |
| `VITE_FIREBASE_API_KEY` | API key web de Firebase. Es la **única** variable de Firebase que va por entorno: el resto de la config pública vive versionada en `src/lib/firebase-config.ts` (única fuente de verdad). El build de Netlify falla si falta o tiene formato inválido. |

`VITE_AUTH_ENABLED=false` está fijo en `netlify.toml`: la autenticación real de la app es Firebase Auth con Google y allowlist de correos. La allowlist vive en dos lugares —`src/lib/authorized-google.ts` (código) y el `in [...]` de `googleUser()` en `firestore.rules` (las reglas no pueden importar código)— y `src/lib/allowlist-sync.test.ts` falla si divergen: al dar de alta/baja una persona, tocar ambos archivos. El código de better-auth/PGLite del scaffolding original quedó apagado y no participa del login.

## Rotar el token compartido

1. Generar un token nuevo (64 caracteres hex).
2. En el Apps Script: reemplazar el placeholder de `instalarToken()` por el token nuevo, ejecutarla **una vez**, y volver a dejar el placeholder en el repo. La función lo embebe en la propiedad `version` y consolida la baseline de Muebles Armados en una sola propiedad JSON (`armados_baseline`).
3. Actualizar `APPS_SCRIPT_TOKEN` en Netlify con el mismo valor y redesplegar la app.
4. Publicar versión nueva de la implementación del script.

**Nunca** commitear el token: Netlify tiene secret scanning activo y bloquea el deploy si aparece un literal con ese formato.

## Resolver un cambio pendiente atascado

Si un estado no llega a la hoja (quedan pendientes en Firebase):

1. Pulsación larga (1,5 s) sobre el botón **Sincronizar** del header: abre la revisión a pantalla completa con la lista de pendientes (cliente, mueble, transporte, venta, color deseado vs. hoja, autor y fecha).
2. Reintentar con **Sincronizar**, o descartar el cambio con **Descartar cambio pendiente**: publica el estado actual de la hoja sin pintar nada en Sheets y limpia el pendiente.
3. Los avisos de esa pantalla (y los del board) se cierran solos a los 6 segundos o con un deslizamiento horizontal.

Causas históricas ya resueltas (no re-diagnosticar): `venta` vacía descartada por validación, lote rechazado por `tagged` indefinido, timeout de inactividad de Google al leer la hoja por operación (el lote ahora la lee una sola vez), y documentos legacy de ID largo con sufijo `|ROW:n|REV:r`.

## Tests

```bash
npm test               # 209 tests de scripts + ~150 de librería
npm run typecheck      # tsc --noEmit
npm run test:firestore-rules
```

El lint (`npm run lint`) tiene problemas preexistentes y no es bloqueante. El CI de GitHub Actions está desactivado por ahora (bloqueo de facturación de la cuenta); el workflow se puede restaurar desde el commit `37a07cd`.

## Notas

- `src/data/snapshot-export.txt` es un fallback offline de solo lectura que usa el servidor cuando el script no responde. No borrar.
- `.grok/skills/og/` se conserva porque lo leen los tests de `scripts/brand-check.mjs` y `scripts/write-atomic.mjs` (utilidades de marca/OG del scaffolding original, sin uso en la app).
