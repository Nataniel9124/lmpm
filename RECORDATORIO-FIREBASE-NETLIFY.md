# Recordatorio: Firebase y Netlify en LMPM

La autenticación anónima de Firebase es independiente de `VITE_AUTH_ENABLED`. Esta última variable controla el modo de autenticación propio de la app; no habilita ni deshabilita Firebase Authentication.

## Si vuelve a aparecer `API_KEY_INVALID`

1. En Firebase Console, abrir el proyecto `lmpm-sync` y entrar en **Configuración del proyecto → General → Tus apps → lmpm-web-test**.
2. Tomar de la configuración de esa app web los valores actuales de `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` y `appId`. Asegurarse de que todos correspondan al mismo proyecto.
3. Actualizar los valores `VITE_FIREBASE_*` de `netlify.toml`. Si también hay variables `VITE_FIREBASE_*` configuradas en Netlify, mantenerlas sincronizadas con esos mismos valores.
4. En Firebase Console, confirmar que **Authentication → Método de acceso → Anónimo** siga habilitado.
5. Volver a desplegar Netlify: las variables `VITE_*` se incorporan durante el build, por lo que una recarga del navegador no basta.
6. Verificar en las herramientas de desarrollo del navegador que la solicitud de Identity Toolkit `accounts:signUp` ya no responda `API_KEY_INVALID`. Después comprobar que no haya errores `permission-denied` de Firestore.

La API key web forma parte de la configuración pública del cliente. No se debe guardar aquí su valor literal; consultarlo siempre en Firebase Console. Si el proveedor anónimo funciona pero Firestore devuelve `permission-denied`, revisar las reglas de Firestore: es un problema distinto de la API key.

## Referencias verificadas

- Firebase Console, configuración del proyecto y app web: https://console.firebase.google.com/project/lmpm-sync/settings/general
- Firebase Console, método de acceso: https://console.firebase.google.com/project/lmpm-sync/authentication/providers
- Netlify, variables del sitio `lmpm2-0`: https://app.netlify.com/projects/lmpm2-0/configuration/env

Verificación del 23-12-2026: la app web `lmpm-web-test` pertenece al proyecto `lmpm-sync`; el proveedor Anónimo figura como habilitado. La clave configurada en el build de Netlify tenía un carácter adicional respecto de la clave mostrada por Firebase Console. La corrección quedó publicada en el deploy de producción `6b2c5e66c533a978b0a69cff`.
