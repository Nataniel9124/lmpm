import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  type Auth,
  type User,
} from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import { isAuthorizedGoogleEmail } from "./authorized-google.ts";
import { FIREBASE_PUBLIC_CONFIG } from "./firebase-config.ts";

export type FirebaseClientConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
};

function readConfig(): FirebaseClientConfig | null {
  // Config pública versionada (firebase-config.ts) + API key por env: es la
  // única parte que no puede ir al repo. Sin API key no hay config.
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  if (typeof apiKey !== "string" || !apiKey.trim()) return null;
  const values = {
    apiKey,
    ...FIREBASE_PUBLIC_CONFIG,
  };

  return Object.values(values).every((value) => typeof value === "string" && value.trim())
    ? values as FirebaseClientConfig
    : null;
}

let cachedApp: FirebaseApp | null | undefined;
let cachedDb: Firestore | null | undefined;
let cachedAuth: Auth | null | undefined;

function getFirebaseApp(): FirebaseApp | null {
  if (cachedApp !== undefined) return cachedApp;
  const config = readConfig();
  if (!config) {
    cachedApp = null;
    return null;
  }
  cachedApp = getApps()[0] ?? initializeApp(config);
  return cachedApp;
}

export function getFirebaseDb(): Firestore | null {
  if (cachedDb !== undefined) return cachedDb;
  const app = getFirebaseApp();
  if (!app) {
    cachedDb = null;
    return cachedDb;
  }
  try {
    // Long-polling forzado en vez del canal dedicado (Write/channel), que
    // los bloqueadores cortan con ERR_BLOCKED_BY_CLIENT; la caché
    // persistente permite que las escrituras sobrevivan a la recarga y
    // se sincronicen al recuperar la conexión.
    cachedDb = initializeFirestore(app, {
      experimentalForceLongPolling: true,
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    try {
      cachedDb = initializeFirestore(app, {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      });
    } catch {
      cachedDb = null;
    }
  }
  return cachedDb;
}

export function getFirebaseAuth(): Auth | null {
  if (cachedAuth !== undefined) return cachedAuth;
  const app = getFirebaseApp();
  cachedAuth = app ? getAuth(app) : null;
  return cachedAuth;
}

export function userIdentity(user: User) {
  return {
    uid: user.uid,
    email: user.email?.trim() ?? "",
    displayName: user.displayName?.trim() || user.email?.trim() || "Usuario Google",
    photoURL: user.photoURL,
  };
}

export async function signInWithGoogle(): Promise<User> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error("Firebase no está configurado en este despliegue.");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const credential = await signInWithPopup(auth, provider);
  if (credential.user.isAnonymous || !credential.user.email || !credential.user.providerData.some((provider) => provider.providerId === "google.com")) {
    throw new Error("La cuenta no devolvió un correo Google verificable. Probá con otra cuenta.");
  }
  return credential.user;
}

/** El acceso a Firestore solo está disponible después de iniciar sesión con Google. */
export async function ensureFirebaseAuth(): Promise<Auth | null> {
  const auth = getFirebaseAuth();
  return auth?.currentUser && isAuthorizedGoogleUser(auth.currentUser) ? auth : null;
}

export function isAuthorizedGoogleUser(user: User | null | undefined): user is User {
  return Boolean(
    user && !user.isAnonymous && user.email && user.emailVerified &&
    user.providerData.some((provider) => provider.providerId === "google.com") &&
    isAuthorizedGoogleEmail(user.email),
  );
}

export async function getAuthorizedGoogleIdToken(): Promise<string> {
  const user = getFirebaseAuth()?.currentUser;
  if (!isAuthorizedGoogleUser(user)) {
    throw new Error("Sesión no autorizada. Iniciá sesión con una de las cuentas Google habilitadas.");
  }
  return user.getIdToken();
}

export function isFirebaseConfigured(): boolean {
  return getFirebaseDb() !== null;
}
