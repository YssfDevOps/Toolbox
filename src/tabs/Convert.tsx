import { useCallback, useEffect, useState } from "react";
import { api, type Target } from "../api";
import DropZone from "../components/DropZone";
import JobList from "../components/JobList";
import OutputPicker from "../components/OutputPicker";

export default function Convert() {
  const [files, setFiles] = useState<string[]>([]);
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [outDir, setOutDir] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onFiles = useCallback((paths: string[]) => {
    setFiles(paths);
    setChosen(null);
    setError(null);
  }, []);

  useEffect(() => {
    if (files.length === 0) return setTargets(null);
    let alive = true;
    api.convertTargets(files).then((t) => alive && setTargets(t));
    return () => {
      alive = false;
    };
  }, [files]);

  async function start() {
    if (!chosen) return;
    try {
      await api.convertStart(files, chosen, outDir);
      setFiles([]);
      setChosen(null);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <>
      <h1>Convertir</h1>
      <p className="lede">Audio, vídeo, imágenes y documentos. El original no se toca.</p>
      <DropZone files={files} onFiles={onFiles} hint="Suelta aquí los archivos que quieras convertir." />
      {targets && targets.length === 0 && (
        <p className="notice">
          {files.length > 1
            ? "Estos archivos no tienen ningún formato de salida en común. Conviértelos por separado."
            : "Todavía no se puede convertir este tipo de archivo."}
        </p>
      )}
      {targets && targets.length > 0 && (
        <fieldset className="targets">
          <legend>Convertir a</legend>
          <div className="chips">
            {targets.map((t) => (
              <button key={t.ext} type="button" className="chip" aria-pressed={chosen === t.ext} onClick={() => setChosen(t.ext)}>
                {t.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {files.length > 0 && (
        <>
          <OutputPicker dir={outDir} onChange={setOutDir} />
          <button type="button" className="primary" disabled={!chosen} onClick={start}>
            {chosen ? `Convertir a ${chosen.toUpperCase()}` : "Elige un formato"}
          </button>
        </>
      )}
      {error && <p className="job-error">{error}</p>}
      <JobList kind="convert" />
    </>
  );
}
