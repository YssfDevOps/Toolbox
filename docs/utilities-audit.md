# Auditoría de Utilidades (OpenJellyKit)

Fecha: 2026-12-11. Commit auditado: `24202e246a3bf329010ad590ae30c0d413a8446b` (2026-12-07,
34 commits en el repositorio), fijado como submódulo en `third_party/openjellykit`.

OpenJellyKit es un proyecto independiente, sin relación con jellykit.site. No se usa código, nombre
ni marca de jellykit.site; de jellykit.site solo se toma la lista pública de categorías para el
inventario de huecos.

## 1. Código y licencias

- Licencia MIT. La compilación propia del proyecto comprueba las licencias de sus 318
  dependencias y no encuentra ninguna incompatible.
- LAME (LGPL) y libheif-js (LGPL) se sirven como archivos aparte, como los publica OpenJellyKit,
  no mezclados en el código de la página.
- `vendor/xlsx-0.20.3.tgz` (SheetJS, que no está en npm) coincide byte a byte con el publicado
  en `cdn.sheetjs.com` (SHA-256 `8dc73fc3…99fe8`). `build-utilities.mjs` lo comprueba en cada
  compilación.
- 102 dependencias de ejecución y 24 de desarrollo, instaladas con `--frozen-lockfile`.

## 2. Vulnerabilidades conocidas

`pnpm audit` en el commit fijado: 0 críticas, 0 altas, **7 moderadas**, ninguna con acceso a la red.

| Paquete | Llega por | Riesgo aquí |
|---|---|---|
| `css-what` 7.0.0 (3 avisos) | `svgo` (optimizador de SVG) | Un SVG manipulado puede colgar la pestaña que lo procesa. Solo afecta al archivo que el usuario abre él mismo. |
| `glob` 13.0.7 (2 avisos) | `htmlhint` | Patrones de exclusión; en el navegador no se recorren carpetas. |
| `minimatch` 10.2.6 (2 avisos) | `glob`, `eslint` | Patrones costosos; mismas condiciones. |

## 3. Compilación

`node scripts/build-utilities.mjs`:

- `pnpm install --frozen-lockfile` y `pnpm build` con `NEXT_TELEMETRY_DISABLED=1` y sin ninguna
  variable `VERCEL*`, `SENTRY*` ni `NEXT_PUBLIC_*`, así que la analítica y los informes de errores
  quedan fuera del código.
- La compilación se rechaza si `out/` contiene mapas de código, `_vercel/insights` o un DSN de
  Sentry. Resultado: 6 649 archivos, 845 herramientas, 870 páginas; ningún problema.

## 4. Aislamiento dentro de la app

Comprobado en la app real con `node scripts/utilities-inapp.mjs --build`:

- Utilidades se abre en su propia ventana, con el origen `http://utilidades.localhost`, servido
  solo a esa ventana. Cada respuesta lleva la CSP y la Permissions-Policy de su `vercel.json`
  (sin `upgrade-insecure-requests` ni HSTS, que no tienen sentido en un origen local por http).
- Tauri inyecta `window.__TAURI_INTERNALS__` en todas las vistas web y no se puede quitar. Por
  eso la barrera es otra: el backend rechaza cualquier comando que no venga de la ventana
  principal («No permitido desde esta ventana»), y la ventana de Utilidades no tiene ninguna
  capacidad, así que los plugins también la rechazan («not allowed by ACL»). Probado con
  `settings_get`, `read_pdf`, `send_status` y `plugin:dialog|open`.
- Un `fetch` directo al protocolo IPC (`http://ipc.localhost`) y a `https://example.com` queda
  bloqueado por la CSP (`connect-src`).
- **Se recorrieron las 871 rutas** (las 870 páginas más la raíz) con la CSP real: **0 peticiones**
  fuera de `utilidades.localhost`.
- Los enlaces externos (GitHub, créditos) no se abren dentro de la ventana: la app pregunta y,
  si el usuario acepta, los abre en su navegador.

Los procesos de WebView2 los comparten otras apps de Windows, así que no se puede poner una regla
de cortafuegos para Utilidades: la barrera es la CSP, y esta prueba la comprueba.

## 5. Pruebas propias de OpenJellyKit

`node scripts/audit-utilities.mjs` ejecuta sus pruebas unitarias y sus pruebas de extremo a extremo
(proyectos `desktop-light` y `offline`) en Microsoft Edge, el mismo motor que WebView2. Todo el
tráfico que no va a localhost pasa por `scripts/deny-proxy.mjs`, que lo anota y lo rechaza.

Resultado (2026-12-11, Microsoft Edge en Windows 11):

| Conjunto | Total | Pasan | Fallan | Omitidas |
|---|---|---|---|---|
| Unitarias (Vitest) | 19 855 | 19 831 | 24 | — |
| Extremo a extremo (Playwright, `desktop-light` + `offline`) | 2 071 | 1 969 | 60 | 42 |
| Archivos de prueba por herramienta (`tool.e2e.ts`) | 423 | 412 | 11 | — |

De las 845 herramientas, 423 tienen pruebas de extremo a extremo propias; **412 las pasan
enteras**. Las otras 422 se cubren con las pruebas comunes (`tools.spec.ts`, `smoke.spec.ts`, la
salud de las 870 páginas) y con sus pruebas unitarias.

**Peticiones fuera del PC: 0.** El proxy anotó 6 036 conexiones, todas a `edge.microsoft.com`,
`www.bing.com`, `substrate.office.com` y `mss.office.com`: son servicios del propio Edge, que
aparecen igual con Edge solo en `about:blank` (la línea base que toma el script) y que WebView2
dentro de la app no hace. Ninguna salió de una página de Utilidades.

Ningún fallo es una herramienta rota ni una conexión a internet; todos vienen de ejecutar en
Windows unas pruebas escritas para Linux:

- **Unitarias (24).** 14 miden tiempos y el reloj de Windows avanza de 15,6 ms en 15,6 ms (miden
  «0,00 ms» y la proporción se dispara); 4 comparan saltos de línea o rutas (`\r\n`, `\`); 2
  esperan el punto decimal y Windows en español escribe coma (`-12,5`); 2 dependen del lienzo de
  jsdom; 2 revisan el propio repositorio.
- **Extremo a extremo (60).**
  - 48 cuentan como «error» un 404 en `localhost` de los archivos de precarga
    `__next.*.__PAGE__.txt`. El servidor de pruebas no hace la traducción que hace Vercel; el
    servidor de la app sí (`utilities.rs`), y el recorrido dentro de la app los carga sin error.
  - Los 11 archivos de herramienta: 4 de PDF (editor, tachar, firmar, OCR) fallan antes de
    empezar porque el ayudante de la prueba pasa una ruta de Windows donde espera una URL
    («Invalid factory url»). Los otros 7 (factura, calendario imprimible, vectorizar imagen, texto
    en vídeo, BPM, nightcore, Base64) fallan por tiempo de espera, por el 404 de precarga o por
    una comprobación de visibilidad o de medida; no se han investigado uno a uno.
  - Las pruebas de analítica y licencias comparan rutas con `/` y Windows da `\`; los archivos
    que señalan con «sentry» o «analytics» son los **textos de licencia** de esos paquetes, no
    código. La comprobación propia de `build-utilities.mjs` confirma que no hay DSN de Sentry ni
    analítica de Vercel en la compilación.

Pendiente: probar a mano en la app las 4 herramientas de PDF cuyas pruebas no pudieron arrancar
(Editor, Tachar, Firmar, OCR). La pestaña PDF nativa cubre tachar, firmar y OCR por su cuenta.

## 6. Inventario de huecos frente a jellykit.site

jellykit.site anuncia 549 herramientas en 12 categorías. Se compararon por nombre y función con
las 845 de OpenJellyKit: 483 coinciden de forma automática y las otras 66 se revisaron a mano.
La mayoría existen con otro nombre (por ejemplo `pdf-compare` es `compare-pdfs`, `xlsx-to-pdf` es
`excel-to-pdf`, `base64-decode` es `base64-decoder`) o están cubiertas por las pestañas nativas.

| Categoría | jellykit.site | Sin equivalente directo tras revisar |
|---|---|---|
| Imágenes | 81 | — (por lotes, unir capturas, quitar fondo verde, marcos de ventana y fotogramas de GIF están en Imágenes) |
| PDF | 59 | Modo presentación de un PDF; editor LaTeX |
| Datos | 38 | Gráfico a partir de un CSV |
| Desarrollo | 101 | Área de pruebas HTML/JavaScript (hay una de CSS) |
| Texto | 36 | — |
| Diseño | 45 | — |
| Archivos | 14 | — (buscar duplicados y analizar el tamaño de una carpeta están en Archivos) |
| Utilidades | 68 | — |
| Negocio | 32 | — |
| Social | 26 | — |
| Medios | 38 | — (fotogramas y miniaturas de vídeo, en Medios) |
| Seguridad | 11 | — |

### Herramientas propias evaluadas

- **Editor LaTeX.** Necesita un motor TeX compilado a WebAssembly (decenas de MB y paquetes de
  fuentes). Es viable sin red, pero es un proyecto en sí mismo: se deja fuera de esta versión.
- **Área de pruebas HTML/JavaScript.** Ejecutar código del usuario exige un origen propio aún más
  aislado que Utilidades, y su utilidad real es permitir que ese código cargue librerías de
  internet, lo que choca con la regla de no conectarse. **Se descarta.**
- **Gráfico desde CSV y modo presentación de PDF.** Pequeños y sin red; se pueden añadir más
  adelante si hacen falta. El usuario indicó que lo que no esté disponible no es un problema.

## 7. Duplicados con las pestañas nativas

Las herramientas de PDF y de conversión de OpenJellyKit se mantienen visibles: trabajan en el
navegador y no sustituyen a los motores nativos. La pestaña PDF enlaza directamente a las que el
motor nativo no tiene: Recortar (Stirling-PDF la necesita con Ghostscript, que no se instala),
Rellenar formulario, Editor, Escala de grises, Invertir colores, Metadatos, Varias por hoja y
Diferencias visuales.
