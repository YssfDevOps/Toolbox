import logoUrl from "../assets/logo.svg";

/** El logo de Toolbox: una caja con una herramienta de cada color de sección. */
export default function Logo({ size = 32, className }: { size?: number; className?: string }) {
  return <img src={logoUrl} width={size} height={size} alt="" aria-hidden="true" className={className} draggable={false} />;
}
