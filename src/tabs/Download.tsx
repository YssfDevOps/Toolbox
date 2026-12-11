import { useState, type FormEvent } from "react";
import { api, type MediaInfo } from "../api";
import JobList from "../components/JobList";
import OutputPicker from "../components/OutputPicker";

const HEIGHTS = [2160, 1440, 1080, 720, 480];

function isWebLink(text: string) {
  return /^https?:\/\/[^\s/?#]+/i.test(text.trim());
}

function minutes(seconds: number | null) {
  if (!seconds) return null;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function Download() {
  const [url, setUrl] = useState("");
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<"mp4" | "mp3">("mp4");
  const [height, setHeight] = useState<string>("best");
  const [outDir, setOutDir] = useState<string | null>(null);

  async function probe(e: FormEvent) {
    e.preventDefault();
    setInfo(null);
    setError(null);
    if (!isWebLink(url)) {
      setError("Pega un enlace que empiece por http:// o https://");
      return;
    }
    setBusy(true);
    try {
      setInfo(await api.downloadProbe(url.trim()));
      setHeight("best");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!info) return;
    try {
      const maxHeight = format === "mp4" && height !== "best" ? Number(height) : null;
      await api.downloadStart(url.trim(), info.title, { format, maxHeight }, outDir);
      setInfo(null);
      setUrl("");
    } catch (err) {
      setError(String(err));
    }
  }

  const top = info?.heights[0] ?? 0;
  const heights = HEIGHTS.filter((h) => h <= top);

  return (
    <>
      <h1>Descargar</h1>
      <p className="lede">Vídeo o audio de un enlace, con yt-dlp.</p>
      <p className="notice">
        Para uso personal. Respeta las condiciones de cada sitio y los derechos de autor. No se descargan contenidos con DRM ni
        privados, y la app no usa tus cookies ni tus cuentas.
      </p>
      <form className="url-form" onSubmit={probe}>
        <label htmlFor="dl-url">Enlace</label>
        <div className="row">
          <input
            id="dl-url"
            type="url"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button type="submit" className="secondary" disabled={busy || !url.trim()}>
            {busy ? "Consultando…" : "Consultar"}
          </button>
        </div>
      </form>
      {error && <p className="job-error" role="alert">{error}</p>}
      {info && (
        <div className="media-card">
          <p className="media-title">{info.title}</p>
          {minutes(info.duration) && <p className="muted">Duración {minutes(info.duration)}</p>}
          <fieldset className="targets">
            <legend>Formato</legend>
            <div className="chips">
              <label className="radio-chip">
                <input type="radio" name="fmt" checked={format === "mp4"} onChange={() => setFormat("mp4")} />
                Vídeo (MP4)
              </label>
              <label className="radio-chip">
                <input type="radio" name="fmt" checked={format === "mp3"} onChange={() => setFormat("mp3")} />
                Solo audio (MP3)
              </label>
            </div>
          </fieldset>
          {format === "mp4" && (
            <div className="field">
              <label htmlFor="dl-quality">Calidad</label>
              <select id="dl-quality" value={height} onChange={(e) => setHeight(e.target.value)}>
                <option value="best">La mejor disponible</option>
                {heights.map((h) => (
                  <option key={h} value={String(h)}>
                    {h === 2160 ? "4K (2160p)" : `${h}p`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <OutputPicker dir={outDir} onChange={setOutDir} fallback="la carpeta Descargas" />
          <button type="button" className="primary" onClick={start}>
            Descargar {format.toUpperCase()}
          </button>
        </div>
      )}
      <JobList kind="download" />
    </>
  );
}
