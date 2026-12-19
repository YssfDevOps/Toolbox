import { Clapperboard, Download as DownloadIcon, Globe, Link2, LoaderCircle, Music, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, type MediaInfo } from "../api";
import ActionBar from "../components/ActionBar";
import { SideCard, Split } from "../components/Layout";
import { SectionResults } from "../components/Results";
import { Gate } from "../components/Setup";

const HEIGHTS = [2160, 1440, 1080, 720, 480, 360];

function isWebLink(text: string) {
  return /^https?:\/\/[^\s/?#]+/i.test(text.trim());
}

function duration(seconds: number | null) {
  if (!seconds) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

const SITES = ["YouTube", "Vimeo", "TikTok", "Instagram", "X / Twitter", "Twitch", "SoundCloud", "Dailymotion", "Bandcamp", "Reddit"];

function Sites() {
  return (
    <SideCard title="Funciona con" icon={<Globe size={16} />}>
      <ul className="chips" aria-label="Algunas webs compatibles">
        {SITES.map((s) => (
          <li key={s}>{s}</li>
        ))}
        <li className="chip-more">y cientos más</li>
      </ul>
      <p className="side-note">
        Solo para uso personal: respeta los derechos de autor y las condiciones de cada web. No se descargan contenidos con DRM ni privados, y Toolbox no usa tus
        cuentas ni tus cookies.
      </p>
    </SideCard>
  );
}

const heightLabel = (h: number) => (h === 2160 ? "4K" : h === 1440 ? "2K" : `${h}p`);

export default function Download() {
  const [url, setUrl] = useState("");
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [probing, setProbing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<"mp4" | "mp3">("mp4");
  const [height, setHeight] = useState<number | null>(null);
  const [outDir, setOutDir] = useState<string | null>(null);

  async function probe(e?: FormEvent, value = url) {
    e?.preventDefault();
    setInfo(null);
    setError(null);
    if (!isWebLink(value)) {
      setError("Pega un enlace completo, que empiece por http:// o https://");
      return;
    }
    setProbing(true);
    try {
      setInfo(await api.downloadProbe(value.trim()));
      setHeight(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setProbing(false);
    }
  }

  async function start() {
    if (!info) return;
    setStarting(true);
    setError(null);
    try {
      await api.downloadStart(url.trim(), info.title, { format, maxHeight: format === "mp4" ? height : null }, outDir);
      setInfo(null);
      setUrl("");
    } catch (err) {
      setError(String(err));
    } finally {
      setStarting(false);
    }
  }

  const top = info?.heights[0] ?? 0;
  const heights = HEIGHTS.filter((h) => h <= top);

  return (
    <Split
      side={
        <>
          <SectionResults kind="download" title="Descargas" empty="Lo que descargues aparecerá aquí, con su progreso y un botón para abrirlo." />
          <Sites />
        </>
      }
    >
      <Gate need="download" what="descargar vídeo y audio">
        <div className="link-zone" data-compact={!!info}>
          {!info && (
            <div className="link-zone-head">
              <span className="tray-icon">
                <DownloadIcon size={24} />
              </span>
              <strong>Pega el enlace de lo que quieras guardar</strong>
              <span className="muted small">Un vídeo, una canción o una lista de reproducción.</span>
            </div>
          )}
        <form className="url-bar" onSubmit={probe}>
          <label htmlFor="dl-url" className="sr-only">
            Enlace del vídeo o del audio
          </label>
          <div className="search">
            <Link2 size={18} />
            <input
              id="dl-url"
              className="input"
              type="url"
              inputMode="url"
              spellCheck={false}
              autoComplete="off"
              placeholder="Pega aquí el enlace del vídeo o de la canción"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (info) setInfo(null);
              }}
              onPaste={(e) => {
                // Al pegar un enlace completo en la caja vacía se busca sin más.
                const text = e.clipboardData.getData("text").trim();
                if (!url.trim() && isWebLink(text) && !probing) {
                  e.preventDefault();
                  setUrl(text);
                  probe(undefined, text);
                }
              }}
              autoFocus
            />
          </div>
          {url && !probing && (
            <button type="button" className="btn quiet icon" onClick={() => (setUrl(""), setInfo(null), setError(null))} aria-label="Borrar el enlace" title="Borrar el enlace">
              <X size={16} />
            </button>
          )}
          <button type="submit" className="btn primary" disabled={probing || !url.trim()}>
            {probing ? <LoaderCircle size={17} className="spin" /> : null}
            {probing ? "Buscando…" : "Buscar"}
          </button>
        </form>
        </div>

        {error && (
          <p className="callout error" role="alert">
            {error}
          </p>
        )}

        {info && (
          <>
            <div className="media">
              <span className="media-thumb">{format === "mp3" ? <Music size={28} /> : <Clapperboard size={28} />}</span>
              <div className="stack" style={{ gap: 4 }}>
                <p className="media-title">{info.title}</p>
                <p className="media-meta">
                  {[duration(info.duration) && `Duración ${duration(info.duration)}`, top ? `Hasta ${heightLabel(top)}` : null].filter(Boolean).join(". ")}
                </p>
              </div>
            </div>

            <section className="block" aria-labelledby="dl-what">
              <div className="block-head">
                <h2 id="dl-what">Qué quieres guardar</h2>
              </div>
              <div className="choice-cards">
                <label className="choice card">
                  <input type="radio" name="fmt" checked={format === "mp4"} onChange={() => setFormat("mp4")} />
                  <span className="row" style={{ gap: 8 }}>
                    <Clapperboard size={17} /> Vídeo
                  </span>
                  <small>MP4, se abre en cualquier sitio</small>
                </label>
                <label className="choice card">
                  <input type="radio" name="fmt" checked={format === "mp3"} onChange={() => setFormat("mp3")} />
                  <span className="row" style={{ gap: 8 }}>
                    <Music size={17} /> Solo audio
                  </span>
                  <small>MP3, para escuchar</small>
                </label>
              </div>
            </section>

            {format === "mp4" && heights.length > 0 && (
              <section className="block" aria-labelledby="dl-q">
                <div className="block-head">
                  <h2 id="dl-q">Calidad</h2>
                  <span className="hint">Más calidad, archivo más grande</span>
                </div>
                <div className="choices">
                  <button type="button" className="choice" aria-pressed={height === null} onClick={() => setHeight(null)}>
                    La mejor
                  </button>
                  {heights.map((h) => (
                    <button key={h} type="button" className="choice" aria-pressed={height === h} onClick={() => setHeight(h)}>
                      {heightLabel(h)}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <ActionBar
              outDir={outDir}
              onOutDir={setOutDir}
              useDownloads
              label={format === "mp3" ? "Descargar audio" : "Descargar vídeo"}
              icon={<DownloadIcon size={18} />}
              onRun={start}
              busy={starting}
            />
          </>
        )}

        {!info && !probing && (
          <ol className="steps" aria-label="Cómo se usa">
            <li className="step">
              <strong>Copia el enlace</strong>
              <span>En YouTube y otras webs: Compartir → Copiar enlace.</span>
            </li>
            <li className="step">
              <strong>Pégalo arriba</strong>
              <span>Con Ctrl+V. Se busca al momento.</span>
            </li>
            <li className="step">
              <strong>Elige vídeo o audio</strong>
              <span>Y la calidad. Se guarda en tu carpeta de Descargas.</span>
            </li>
          </ol>
        )}

      </Gate>
    </Split>
  );
}
