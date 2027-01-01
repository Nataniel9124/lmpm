// Única fuente de verdad de la configuración pública de Firebase.
//
// Estos valores son identificadores del proyecto (viajan en el bundle del
// cliente, son visibles en cualquier request a Firestore): no son secretos.
// La API key web NO vive acá: llega por VITE_FIREBASE_API_KEY desde el
// entorno de Netlify, para que el secret scanning del deploy no la marque y
// para que haya un solo lugar donde rotarla.
//
// Antes estos valores vivían en netlify.toml [build.environment] y el
// wrapper de build los fusionaba con .grok/app-env.json y process.env: tres
// fuentes que podían divergir (el incidente histórico de API_KEY_INVALID).
// Ahora el código lee todo de este archivo + la env de la API key, y el
// chequeo de build solo exige esa env.

export const FIREBASE_PROJECT_ID = "lmpm-sync";

export const FIREBASE_PUBLIC_CONFIG = {
  authDomain: "lmpm-sync.firebaseapp.com",
  projectId: FIREBASE_PROJECT_ID,
  storageBucket: "lmpm-sync.firebasestorage.app",
  messagingSenderId: "620057612765",
  appId: "1:620057612765:web:35a8e3323d62b09cef2634",
} as const;
