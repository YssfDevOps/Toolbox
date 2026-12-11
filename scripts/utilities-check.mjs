// Lógica pura de la comprobación de Utilidades: qué no puede llegar a la carpeta servida.
export const PINNED = "24202e246a3bf329010ad590ae30c0d413a8446b";
export const XLSX_SHA256 = "8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8";

/** Entorno de compilación sin nada de Vercel, Sentry ni variables públicas de Next. */
export function cleanEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (/^(VERCEL|SENTRY|NEXT_PUBLIC_)/i.test(k)) continue;
    out[k] = v;
  }
  out.NEXT_TELEMETRY_DISABLED = "1";
  return out;
}

const TEXT = /\.(html|js|mjs|css|json|txt|webmanifest|svg)$/i;

/** Problemas de un archivo de out/: mapas de código, analítica de Vercel o un DSN de Sentry. */
export function problemsOf(path, readText) {
  const p = [];
  if (/\.map$/i.test(path)) p.push(`${path}: mapa de código fuente`);
  if (!TEXT.test(path)) return p;
  const text = readText();
  if (text.includes("_vercel/insights") || text.includes("_vercel/speed-insights")) p.push(`${path}: analítica de Vercel`);
  if (/https:\/\/[0-9a-f]{8,}@[a-z0-9.-]*sentry\.io/i.test(text) || /ingest(\.[a-z]+)?\.sentry\.io/i.test(text)) p.push(`${path}: DSN de Sentry`);
  return p;
}
