import { useEffect, useState } from "react";
import { api } from "../api";

const CATEGORIES = [
  "Imágenes",
  "PDF",
  "Datos (CSV, JSON, Excel)",
  "Desarrollo",
  "Texto",
  "Diseño y color",
  "Archivos y ZIP",
  "Calculadoras",
  "Negocio y facturas",
  "Redes sociales y QR",
  "Audio y vídeo",
  "Seguridad, hashes y contraseñas",
];

export default function Utilities() {
  const [commit, setCommit] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .utilitiesStatus()
      .then((s) => setCommit(s.commit))
      .catch((e) => setError(String(e)));
  }, []);

  async function open() {
    setError(null);
    try {
      await api.utilitiesOpen();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <>
      <h1>Utilidades</h1>
      <p className="lede">Unas 845 herramientas pequeñas que trabajan dentro de la app, sin subir nada a ningún servidor.</p>
      <ul className="chips" aria-label="Categorías">
        {CATEGORIES.map((c) => (
          <li key={c} className="chip">
            {c}
          </li>
        ))}
      </ul>
      {commit === null && (
        <p className="notice">
          Falta compilar Utilidades. Ejecuta <code>node scripts/build-utilities.mjs</code> en el repositorio y vuelve a esta pestaña.
        </p>
      )}
      <button type="button" className="primary" disabled={!commit} onClick={open}>
        Abrir Utilidades
      </button>
      {error && (
        <p className="job-error" role="alert">
          {error}
        </p>
      )}
      <p className="muted">
        Se abren en una ventana aparte que no puede hablar con el resto de la app ni conectarse a internet. Los enlaces externos
        solo se abren en tu navegador si lo confirmas.
      </p>
      {commit && (
        <p className="muted">
          Basado en OpenJellyKit (licencia MIT), versión fijada <code>{commit.slice(0, 12)}</code>. Es un
          proyecto independiente.
        </p>
      )}
    </>
  );
}
