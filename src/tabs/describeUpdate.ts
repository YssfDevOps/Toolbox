import type { UpdateOutcome } from "../api";

/** Resultado de buscar una versión nueva de yt-dlp, en palabras. */
export function describeUpdate(o: UpdateOutcome): string {
  switch (o.result) {
    case "upToDate":
      return `Ya tienes la última versión (${o.version}).`;
    case "installed":
      return `Actualizado de ${o.from} a ${o.to}.`;
    case "hashMismatch":
      return `La versión ${o.version} no coincide con su huella SHA-256 oficial. No se ha instalado y se sigue usando la anterior.`;
    case "offline":
      return "Sin conexión. Se sigue usando la versión instalada.";
    case "disabled":
      return "La actualización automática está apagada.";
    case "error":
      return `No se ha podido comprobar: ${o.message}`;
  }
}
