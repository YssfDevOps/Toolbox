// Estado compartido por toda la app: sección abierta, ajustes, componentes, trabajos y avisos.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type AppInfo, type AppUpdateCheck, type ComponentId, type JobView, type SetupProgress, type SetupStatus, type Settings } from "./api";

export type Section = "convert" | "download" | "pdf" | "send" | "utilities" | "settings";

export interface Toast {
  id: number;
  kind: "done" | "failed" | "info";
  title: string;
  text?: string;
  jobId?: number;
}

interface Install {
  running: boolean;
  progress: SetupProgress | null;
  error: string | null;
  /** Componentes que se están instalando. */
  ids: ComponentId[];
}

interface Store {
  section: Section;
  go: (s: Section) => void;
  settings: Settings | null;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  setup: SetupStatus | null;
  refreshSetup: () => Promise<SetupStatus | null>;
  info: AppInfo | null;
  jobs: JobView[];
  toasts: Toast[];
  pushToast: (t: Omit<Toast, "id">) => void;
  dropToast: (id: number) => void;
  install: Install;
  startInstall: (ids: ComponentId[]) => Promise<boolean>;
  cancelInstall: () => void;
  activityOpen: boolean;
  setActivityOpen: (open: boolean) => void;
  /** Quita de la lista un trabajo terminado, o todos los terminados. */
  dismissJobs: (id: number | null) => void;
  /** Última comprobación de versiones nuevas de Toolbox. */
  appUpdate: AppUpdateCheck | null;
  checkAppUpdate: () => Promise<AppUpdateCheck>;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore fuera de StoreProvider");
  return s;
}

/** Tema efectivo: el del sistema salvo que se elija otro. */
function applyTheme(theme: Settings["theme"] | undefined) {
  const dark = theme === "dark" || (theme !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function StoreProvider({ children, initialSection = "convert" }: { children: ReactNode; initialSection?: Section }) {
  const [section, setSection] = useState<Section>(initialSection);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [install, setInstall] = useState<Install>({ running: false, progress: null, error: null, ids: [] });
  const [activityOpen, setActivityOpen] = useState(false);
  const [appUpdate, setAppUpdate] = useState<AppUpdateCheck | null>(null);
  const autoChecked = useRef(false);
  const nextToast = useRef(1);
  const known = useRef(new Map<number, JobView["state"]>());

  const pushToast = useCallback((t: Omit<Toast, "id">) => {
    const id = nextToast.current++;
    setToasts((list) => [...list.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), t.kind === "failed" ? 9000 : 6000);
  }, []);
  const dropToast = useCallback((id: number) => setToasts((list) => list.filter((x) => x.id !== id)), []);

  const refreshSetup = useCallback(async () => {
    try {
      const s = await api.setupStatus();
      setSetup(s);
      return s;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    api.settingsGet().then((s) => {
      setSettings(s);
      applyTheme(s.theme);
    }).catch(() => {});
    api.appInfo().then(setInfo).catch(() => {});
    refreshSetup();
  }, [refreshSetup]);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const on = () => applyTheme(settings?.theme);
    mq?.addEventListener?.("change", on);
    return () => mq?.removeEventListener?.("change", on);
  }, [settings?.theme]);

  // Trabajos: lista inicial y cada cambio. Avisa al terminar o fallar.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    const upsert = (j: JobView, fresh: boolean) => {
      const before = known.current.get(j.id);
      known.current.set(j.id, j.state);
      if (fresh && before !== j.state) {
        if (j.state === "done") pushToast({ kind: "done", title: doneTitle(j), text: j.title, jobId: j.id });
        if (j.state === "failed") pushToast({ kind: "failed", title: "No se ha podido terminar", text: j.error ?? j.title, jobId: j.id });
      }
      setJobs((list) => {
        const i = list.findIndex((x) => x.id === j.id);
        if (i < 0) return [...list, j];
        const copy = list.slice();
        copy[i] = j;
        return copy;
      });
    };
    api.onJobChanged((j) => upsert(j, true)).then((u) => (alive ? (stop = u) : u())).catch(() => {});
    api.jobList().then((list) => alive && list.forEach((j) => upsert(j, false))).catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, [pushToast]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    api
      .onSetupProgress((p) => setInstall((s) => ({ ...s, progress: p })))
      .then((u) => (alive ? (stop = u) : u()))
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  const checkAppUpdate = useCallback(async () => {
    const r = await api.appUpdateCheck().catch((e): AppUpdateCheck => ({ result: "error", message: String(e) }));
    setAppUpdate(r);
    return r;
  }, []);

  // Una sola consulta silenciosa al abrir la app, si está permitido en Ajustes.
  useEffect(() => {
    if (!settings || autoChecked.current) return;
    autoChecked.current = true;
    if (!settings.appUpdateCheck) return;
    setTimeout(() => void checkAppUpdate(), 4000);
  }, [settings, checkAppUpdate]);

  const saveSettings = useCallback(
    async (patch: Partial<Settings>) => {
      if (!settings) return;
      const next = { ...settings, ...patch };
      setSettings(next);
      if (patch.theme) applyTheme(patch.theme);
      await api.settingsSet(next);
    },
    [settings],
  );

  const startInstall = useCallback(
    async (ids: ComponentId[]) => {
      if (!ids.length) return true;
      setInstall({ running: true, progress: null, error: null, ids });
      try {
        await api.setupInstall(ids);
        setInstall({ running: false, progress: null, error: null, ids: [] });
        await refreshSetup();
        pushToast({ kind: "done", title: "Componentes listos", text: "Ya puedes usar todas las herramientas que has instalado." });
        return true;
      } catch (e) {
        const msg = String(e);
        setInstall({ running: false, progress: null, error: msg === "Cancelado" ? null : msg, ids: [] });
        await refreshSetup();
        return false;
      }
    },
    [refreshSetup, pushToast],
  );

  const dismissJobs = useCallback((id: number | null) => {
    const finished = (j: JobView) => j.state !== "running" && j.state !== "queued";
    setJobs((list) => list.filter((j) => !(finished(j) && (id === null || j.id === id))));
    api.jobDismiss(id).catch(() => {});
  }, []);

  const cancelInstall = useCallback(() => {
    api.setupCancel().catch(() => {});
  }, []);

  const value = useMemo<Store>(
    () => ({
      section,
      go: setSection,
      settings,
      saveSettings,
      setup,
      refreshSetup,
      info,
      jobs,
      toasts,
      pushToast,
      dropToast,
      install,
      startInstall,
      cancelInstall,
      activityOpen,
      setActivityOpen,
      dismissJobs,
      appUpdate,
      checkAppUpdate,
    }),
    [section, settings, saveSettings, setup, refreshSetup, info, jobs, toasts, pushToast, dropToast, install, startInstall, cancelInstall, activityOpen, dismissJobs, appUpdate, checkAppUpdate],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function doneTitle(j: JobView) {
  switch (j.kind) {
    case "convert":
      return "Conversión terminada";
    case "download":
      return "Descarga terminada";
    case "send":
      return "Enviado";
    default:
      return j.outputs.length > 1 ? `Listo: ${j.outputs.length} archivos` : "Listo";
  }
}

/** ¿Está instalado este componente? `null` mientras no se sabe. */
export function useComponent(id: ComponentId) {
  const { setup } = useStore();
  return setup ? (setup.components.find((c) => c.id === id) ?? null) : null;
}
