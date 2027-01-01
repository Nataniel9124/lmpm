#!/usr/bin/env node
/**
 * Run a command with `.grok/app-env.json` merged into its environment.
 *
 * `dev`, `build` and `preview` all route through this wrapper, so the dev
 * server, the built bundle and the preview server can never disagree about
 * `VITE_AUTH_ENABLED` — a divergence that only shows up as a built-output
 * mismatch long after the fact. Anything that starts Vite directly bypasses it.
 *
 * Only `VITE_`-prefixed keys are honored from `.grok/app-env.json`: the file is
 * a build flag carrier, not a secret store, and only `VITE_` vars reach the
 * browser anyway. A real `process.env` entry always wins, so an explicit
 * override still works.
 *
 * Netlify keeps non-secret browser config in `[build.environment]`. Direct
 * local builds do not automatically read that TOML section, so Netlify builds
 * load its `VITE_` entries here before the workspace overrides. Firebase's API
 * key is intentionally not in TOML; it must arrive from Netlify's environment.
 * A Netlify production build fails closed if any of the six Firebase values is
 * missing, rather than publishing a bundle that cannot initialize auth.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { constants as osConstants } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const APP_ENV_REL_PATH = ".grok/app-env.json";
export const NETLIFY_CONFIG_REL_PATH = "netlify.toml";

const VITE_PREFIX = "VITE_";
// La config pública de Firebase vive versionada en src/lib/firebase-config.ts
// (única fuente). Del entorno solo se exige la API key, que no puede ir al repo.
export const REQUIRED_FIREBASE_BUILD_ENV = [
  "VITE_FIREBASE_API_KEY",
];
const FIREBASE_BROWSER_API_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{35}$/;

/**
 * Parse an app-env document, keeping only `VITE_`-prefixed string entries.
 * Anything unparseable is an empty environment — a workspace without the file
 * must behave exactly like today (auth on, no overrides).
 */
export function parseAppEnv(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const env = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!key.startsWith(VITE_PREFIX)) continue;
    if (typeof value !== "string") continue;
    env[key] = value;
  }
  return env;
}

/** The app env recorded under `root`, or `{}` when the file is absent. */
export function readAppEnv(root) {
  try {
    return parseAppEnv(readFileSync(join(root, APP_ENV_REL_PATH), "utf8"));
  } catch {
    return {};
  }
}

/** Parse quoted `VITE_` string entries from Netlify's `[build.environment]`. */
export function parseNetlifyBuildEnv(text) {
  const env = {};
  let inBuildEnvironment = false;

  for (const line of text.split(/\r?\n/)) {
    const section = line.match(/^\s*\[([^\]]+)\]\s*(?:#.*)?$/);
    if (section) {
      inBuildEnvironment = section[1].trim() === "build.environment";
      continue;
    }
    if (!inBuildEnvironment) continue;

    const entry = line.match(/^\s*(VITE_[A-Z0-9_]+)\s*=\s*("(?:\\.|[^"\\])*"|'[^']*')\s*(?:#.*)?$/);
    if (!entry) continue;

    let value;
    if (entry[2].startsWith('"')) {
      try {
        value = JSON.parse(entry[2]);
      } catch {
        continue;
      }
    } else {
      value = entry[2].slice(1, -1);
    }
    env[entry[1]] = value;
  }

  return env;
}

/** The public VITE_ entries in Netlify's build environment, or `{}` if absent. */
export function readNetlifyBuildEnv(root) {
  try {
    return parseNetlifyBuildEnv(readFileSync(join(root, NETLIFY_CONFIG_REL_PATH), "utf8"));
  } catch {
    return {};
  }
}

/** File values under the process environment: an explicit override wins. */
export function mergeAppEnv(appEnv, processEnv) {
  return { ...appEnv, ...processEnv };
}

/** Return the names of Firebase build-env values missing (hoy: solo la API key). */
export function missingFirebaseBuildEnv(env) {
  const missing = REQUIRED_FIREBASE_BUILD_ENV.filter((key) => typeof env[key] !== "string" || !env[key].trim());
  const apiKey = env.VITE_FIREBASE_API_KEY;
  if (!missing.includes("VITE_FIREBASE_API_KEY") && !FIREBASE_BROWSER_API_KEY_PATTERN.test(apiKey.trim())) {
    missing.push("VITE_FIREBASE_API_KEY (invalid format)");
  }
  return missing;
}

/**
 * El token compartido con el Apps Script debe existir en el build de Netlify:
 * sin él la función serverless no puede leer ni escribir la planilla (el
 * script es fail-closed). Solo se exige en builds de Netlify; en preview
 * local puede faltar y la app lo reporta como error de conexión.
 */
export function missingScriptTokenEnv(env) {
  const token = typeof env.APPS_SCRIPT_TOKEN === "string" ? env.APPS_SCRIPT_TOKEN.trim() : "";
  return token.length >= 32 ? [] : ["APPS_SCRIPT_TOKEN (missing or shorter than 32 chars)"];
}

/**
 * Translate a child's `exit` `(code, signal)` into this process's exit status.
 *
 * Do not re-raise the signal with `process.kill(process.pid, signal)`: under
 * qemu-user (amd64 image builds on an arm host) a self-directed signal is
 * routinely delivered as SIGSEGV to the wrong process, which takes down the
 * test worker and fails the image build. `128 + signo` is what a shell reports
 * for a signal-killed command, so a cancelled `vite build` is still a failure.
 */
export function exitStatusFromChild(code, signal) {
  if (signal) {
    const signo = osConstants.signals[signal];
    return 128 + (typeof signo === "number" ? signo : 1);
  }
  return code ?? 1;
}

/** The workspace root (this file lives in `<root>/scripts/`). */
export function projectRoot() {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

/**
 * Whether `moduleUrl` is the script node was asked to run.
 *
 * Both sides are resolved through symlinks: node realpaths `import.meta.url`
 * but leaves `process.argv[1]` as typed, so comparing them raw makes a CLI
 * launched through a symlinked path (`/tmp` on macOS) a silent no-op.
 */
export function isMainModule(moduleUrl) {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === fileURLToPath(moduleUrl);
  } catch {
    return false;
  }
}

function main(argv) {
  const [command, ...args] = argv;
  if (!command) {
    console.error("usage: node scripts/with-app-env.mjs <command> [args…]");
    process.exit(2);
  }

  const root = projectRoot();
  const isViteBuild = command === "vite" && args[0] === "build";
  const netlifyEnv = isViteBuild ? readNetlifyBuildEnv(root) : {};
  // Marcador de versión visible en la app: Netlify expone COMMIT_REF en el
  // build; en local queda sin definir y la app muestra "local".
  const buildVersionEnv = isViteBuild && !process.env.VITE_APP_VERSION && process.env.COMMIT_REF
    ? { VITE_APP_VERSION: process.env.COMMIT_REF }
    : {};
  const env = mergeAppEnv(mergeAppEnv(mergeAppEnv(netlifyEnv, readAppEnv(root)), buildVersionEnv), process.env);
  if (isViteBuild && env.NITRO_PRESET === "netlify") {
    const missing = missingFirebaseBuildEnv(env);
    if (missing.length) {
      console.error(`[with-app-env] Firebase build config is incomplete; missing: ${missing.join(", ")}`);
      process.exit(1);
    }
    const missingToken = missingScriptTokenEnv(env);
    if (missingToken.length) {
      console.error(`[with-app-env] Apps Script token is incomplete; missing: ${missingToken.join(", ")}`);
      process.exit(1);
    }
  }

  const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");
  const executable = command === "vite" && existsSync(viteBin) ? process.execPath : command;
  const executableArgs = executable === process.execPath && command === "vite" ? [viteBin, ...args] : args;
  const child = spawn(executable, executableArgs, { stdio: "inherit", env });
  // The dev server is long-running and is stopped by signalling this wrapper.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => child.kill(signal));
  }
  child.on("error", (err) => {
    console.error(`[with-app-env] failed to run ${command}:`, err?.message || err);
    process.exit(127);
  });
  child.on("exit", (code, signal) => {
    process.exit(exitStatusFromChild(code, signal));
  });
}

if (isMainModule(import.meta.url)) {
  main(process.argv.slice(2));
}
