// Conversión de un recuadro dibujado sobre la vista de una página a puntos PDF.
// Resultado: esquina superior izquierda y tamaño, en puntos, sobre la página sin girar
// (lo que espera el motor para censurar zonas).
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function toPage(px: number, py: number, page: { width: number; height: number }, rotation: number, scale: number): [number, number] {
  const x = px / scale;
  const y = py / scale;
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return [y, page.height - x];
    case 180:
      return [page.width - x, page.height - y];
    case 270:
      return [page.width - y, x];
    default:
      return [x, y];
  }
}

const round = (n: number) => Math.round(n * 100) / 100;

export function toPdfArea(r: Rect, page: { width: number; height: number }, rotation: number, scale: number): Rect {
  const [x1, y1] = toPage(r.x, r.y, page, rotation, scale);
  const [x2, y2] = toPage(r.x + r.width, r.y + r.height, page, rotation, scale);
  return {
    x: round(Math.min(x1, x2)),
    y: round(Math.min(y1, y2)),
    width: round(Math.abs(x2 - x1)),
    height: round(Math.abs(y2 - y1)),
  };
}
