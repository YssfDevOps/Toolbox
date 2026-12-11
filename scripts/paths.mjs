// Carpeta de datos de Toolbox: la misma que calcula la app (src-tauri/src/paths.rs).
import { join } from "node:path";

export const DATA_DIR = "io.github.yssfdevops.toolbox";

export function dataRoot(env = process.env) {
  return env.TOOLBOX_DATA ?? join(env.LOCALAPPDATA ?? "", DATA_DIR);
}

export function enginesRoot(env = process.env) {
  return env.TOOLBOX_ENGINES ?? join(dataRoot(env), "engines");
}
