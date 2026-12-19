import type { ReactNode } from "react";

/**
 * Página en dos columnas: el trabajo a la izquierda y, al lado, lo que ayuda a hacerlo
 * (resultados, información). Con la ventana estrecha la columna lateral pasa debajo.
 */
export function Split({ children, side, sideLabel = "Información y resultados" }: { children: ReactNode; side: ReactNode; sideLabel?: string }) {
  return (
    <div className="page split">
      <div className="work">{children}</div>
      <aside className="side" aria-label={sideLabel}>
        {side}
      </aside>
    </div>
  );
}

/** Tarjeta de la columna lateral. `wideOnly`: solo cuando hay sitio para la columna. */
export function SideCard({
  icon,
  title,
  action,
  children,
  wideOnly = false,
  label,
}: {
  icon?: ReactNode;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  wideOnly?: boolean;
  label?: string;
}) {
  return (
    <section className={wideOnly ? "side-card wide-only" : "side-card"} aria-label={label ?? title}>
      <header className="side-card-head">
        {icon && <span className="side-card-icon">{icon}</span>}
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}
