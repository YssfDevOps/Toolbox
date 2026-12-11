import { AudioLines, Braces, Briefcase, Calculator, Database, FileArchive, FileText, Image, LoaderCircle, Palette, QrCode, ShieldCheck, SquareArrowOutUpRight, Type } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { useSectionVisible } from "../visibility";

const CATEGORIES = [
  { path: "/image/", label: "Imágenes", icon: <Image size={18} /> },
  { path: "/pdf/", label: "PDF", icon: <FileText size={18} /> },
  { path: "/data/", label: "Datos: CSV, JSON, Excel", icon: <Database size={18} /> },
  { path: "/code/", label: "Programación", icon: <Braces size={18} /> },
  { path: "/text/", label: "Texto", icon: <Type size={18} /> },
  { path: "/design/", label: "Diseño y color", icon: <Palette size={18} /> },
  { path: "/files/", label: "Archivos y ZIP", icon: <FileArchive size={18} /> },
  { path: "/calc/", label: "Calculadoras", icon: <Calculator size={18} /> },
  { path: "/business/", label: "Negocio y facturas", icon: <Briefcase size={18} /> },
  { path: "/social/", label: "Redes sociales y QR", icon: <QrCode size={18} /> },
  { path: "/media/", label: "Audio y vídeo", icon: <AudioLines size={18} /> },
  { path: "/security/", label: "Seguridad y contraseñas", icon: <ShieldCheck size={18} /> },
];

export default function Utilities() {
  const visible = useSectionVisible();
  const [status, setStatus] = useState<{ commit: string | null; preparing: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    let timer: number | undefined;
    const load = () =>
      api
        .utilitiesStatus()
        .then((s) => {
          if (!alive) return;
          setStatus(s);
          if (s.preparing) timer = window.setTimeout(load, 1500);
        })
        .catch((e) => alive && setError(String(e)));
    load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [visible]);

  async function open(path: string | null = null) {
    setError(null);
    try {
      await api.utilitiesOpen(path);
    } catch (e) {
      setError(String(e));
    }
  }

  const ready = !!status?.commit;

  return (
    <div className="page">
      <div className="hero-util">
        <h2>Calculadoras, conversores, editores y generadores, sin salir de tu PC</h2>
        <p>
          Se abren en una ventana aparte que no puede conectarse a internet ni tocar el resto de la app. Los enlaces externos solo se abren en tu
          navegador si lo confirmas.
        </p>
        <button type="button" className="btn primary big" disabled={!ready} onClick={() => open()}>
          {status?.preparing ? <LoaderCircle size={18} className="spin" /> : <SquareArrowOutUpRight size={18} />}
          {status?.preparing ? "Preparando…" : "Abrir Utilidades"}
        </button>
      </div>

      {status && !status.commit && !status.preparing && (
        <p className="callout warn">
          Esta copia de Toolbox no incluye Utilidades. Si la has compilado tú, ejecuta <code>node scripts/build-utilities.mjs</code> y vuelve a esta
          sección.
        </p>
      )}
      {error && (
        <p className="callout error" role="alert">
          {error}
        </p>
      )}

      <section className="block" aria-labelledby="util-cats">
        <div className="block-head">
          <h2 id="util-cats">Ir directamente a</h2>
        </div>
        <div className="cat-grid">
          {CATEGORIES.map((c) => (
            <button key={c.path} type="button" className="cat" disabled={!ready} onClick={() => open(c.path)}>
              {c.icon}
              {c.label}
            </button>
          ))}
        </div>
      </section>

      {status?.commit && (
        <p className="muted small">
          Basado en OpenJellyKit (licencia MIT), versión <code>{status.commit.slice(0, 12)}</code>. Es un proyecto independiente de Toolbox.
        </p>
      )}
    </div>
  );
}
