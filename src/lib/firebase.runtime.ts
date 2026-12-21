import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, signInAnonymously, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

export type FirebaseClientConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
};

function readConfig(): FirebaseClientConfig | null {
  const values = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };

  return Object.values(values).every((value) => typeof value === "string" && value.trim())
    ? values as FirebaseClientConfig
    : null;
}

let cachedApp: FirebaseApp | null | undefined;
let cachedDb: Firestore | null | undefined;
let cachedAuth: Auth | null | undefined;
let authPromise: Promise<Auth | null> | null = null;

/**
 * Firebase es opcional durante la transición: sin variables VITE_FIREBASE_* la
 * aplicación conserva el flujo actual basado en Apps Script.
 */
export function getFirebaseDb(): Firestore | null {
  if (cachedDb !== undefined) return cachedDb;

  const config = readConfig();
  if (!config) {
    cachedApp = null;
    cachedDb = null;
    return cachedDb;
  }

  cachedApp = getApps()[0] ?? initializeApp(config);
  cachedDb = getFirestore(cachedApp);
  return cachedDb;
}

export async function ensureFirebaseAuth(): Promise<Auth | null> {
  if (cachedAuth !== undefined) return cachedAuth;
  if (authPromise) return authPromise;
  authPromise = ensureFirebaseAuthOnce();
  try {
    return await authPromise;
  } finally {
    authPromise = null;
  }
}

async function ensureFirebaseAuthOnce(): Promise<Auth | null> {
  const db = getFirebaseDb();
  if (!db || !cachedApp) {
    cachedAuth = null;
    return cachedAuth;
  }

  const auth = getAuth(cachedApp);
  try {
    if (!auth.currentUser) await signInAnonymously(auth);
    cachedAuth = auth;
  } catch {
    cachedAuth = null;
  }
  return cachedAuth;
}

export function isFirebaseConfigured(): boolean {
  return getFirebaseDb() !== null;
}
