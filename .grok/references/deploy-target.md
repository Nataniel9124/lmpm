# Build & deploy target — LMPM

## Destino vigente

El destino productivo confirmado es Netlify, sitio `lmpm2-0` (Site ID `67d0e546-1099-4267-8a63-fbb5ae6c398f`). No publicar en Vercel. Evitar commits o pushes a GitHub como mecanismo de deploy: la publicación aprobada para este proyecto se hizo directamente desde el checkout local con Netlify CLI, sin commit ni push.

El último deploy registrado quedó `ready` en producción. La publicación directa incluyó el build de la aplicación y la función server de Netlify; no publica por sí sola reglas de Firestore ni Apps Script, y no debe usarse para escribir datos en Firebase o Sheets.

## Flujo de build y publicación

`netlify.toml` define `npm run build:netlify`, la carpeta `dist`, Node 22 y `NITRO_PRESET=netlify`. El comando directo de producción, solo cuando el usuario lo haya autorizado, es:

```bash
npx --yes netlify-cli@latest deploy --prod
```

La carpeta de trabajo debe estar vinculada al Site ID correcto. Después del deploy, verificar que Netlify reporte estado `ready`, contexto `production` y el sitio `lmpm2-0`; probar la URL estable y la URL única del deploy. El smoke visual actual confirma la pantalla de acceso Google de producción. No afirmar que se probó el interior autenticado si no hubo login.

`vercel.json` permanece en el repositorio por legado, pero no representa el destino vigente. No ejecutar Vercel CLI, no usar `vercel --prod` ni registrar cambios en Vercel.

## Calidad del build y renderizado

Que compile no garantiza que el deploy se renderice. Verificar que los JS/CSS referenciados existan, que los assets se sirvan con su MIME correcto y que las rutas SSR/SPA no intercepten `/assets/*`. Tras modificar código, volver a ejecutar el build antes del smoke visual del artefacto desplegado.

La configuración del proyecto ya establece los puertos de desarrollo y preview; no recrear `vite.config.ts` ni cambiar sus contratos al tocar despliegue. Preservar el plugin de PWA y el preset Netlify requerido por el build de producción. Evitar APIs de Node solo disponibles en build-time, dependencias faltantes y secretos hardcodeados.
