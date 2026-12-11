# local-toolbox: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una app de escritorio para Windows 11 que convierte archivos, descarga vídeos, edita PDF, intercambia archivos con el iPhone y ofrece una colección de utilidades, procesándolo todo en el PC.

**Architecture:** Tauri 2 con backend Rust y una cola de trabajos. Cada motor es un programa externo fijado por SHA-256, que se lanza con argumentos en lista y dentro de un Job Object de Windows. Stirling-PDF es un servidor local que solo arranca cuando se usa PDF. LocalSend se implementa en Rust dentro de la app. Utilidades es una copia fijada de OpenJellyKit, servida desde la propia app en una vista aislada y sin acceso al backend.

**Tech Stack:** Rust estable (MSVC), Tauri 2, tokio, reqwest y axum con rustls, rcgen; React, TypeScript, Vite, Vitest, pdfjs-dist; OpenJellyKit (Next.js, exportación estática) compilado con pnpm 11.

**Spec:** `docs/design.md` y `docs/vision.md`.

**Fuera de este plan:** `local-vault` y `live-captions-firefox`, que según la visión general van en otros repositorios.

## Global Constraints

- Solo Windows 11 x64. Interfaz en español. Sin telemetría, cuentas ni nube.
- Ningún archivo del usuario sale del PC, salvo el envío al iPhone que el usuario elija.
- Cada binario figura en `engines/manifest.json` con versión, origen oficial, licencia y SHA-256. Nada se ejecuta si el hash no coincide.
- Solo yt-dlp se actualiza solo: hash verificado, registro visible y opción para desactivarlo.
- Firewall de salida bloqueado para todos los motores salvo yt-dlp.
- Las entradas del usuario nunca pasan por una shell: siempre `Command::args`.
- Nunca se sobrescribe un archivo existente; el resultado lleva sufijo.
- Temporales en una carpeta privada, borrados al terminar cada trabajo y al cerrar la app.
- Sin cookies del navegador por defecto en Descargar. No se elude DRM.
- Utilidades no puede llamar al backend de la app ni hacer peticiones fuera de su propio origen.
- No se usa el código, el nombre ni la marca de jellykit.site.
- Al final de cada hito la app compila, pasa sus pruebas y se puede usar.
- Trabajo en la rama `feat/local-toolbox`, con un commit por tarea. Sin push salvo petición expresa.

## Review Focus

1. Nombres con espacios, tildes, emoji, `-` inicial, `%` o `[0]`: se tratan como texto literal (tareas 4 y 5).
2. Dos trabajos que producen el mismo nombre a la vez: dos archivos distintos, ninguno perdido (tarea 3).
3. Arrancar sin internet, o actualizar yt-dlp durante una descarga: la app abre y la descarga no se rompe (tarea 8).
4. PDF dañado o con contraseña: mensaje comprensible y ningún archivo de salida vacío (tarea 11).
5. Un dispositivo de la red envía un nombre como `..\..\x.exe` o `CON`: se guarda saneado dentro de la carpeta elegida (tarea 15).
6. Una herramienta de Utilidades intenta llamar a la app o abrir una conexión externa: la llamada no existe y la conexión se bloquea (tareas 17 y 18).

## Decisiones tomadas al contrastar el diseño con los motores actuales

| Tema | Decisión | Motivo |
|---|---|---|
| Token de Stirling-PDF | Ruta base aleatoria de 256 bits por sesión (`SYSTEM_ROOTURIPATH`), puerto aleatorio y `SERVER_ADDRESS=127.0.0.1` | Las claves API solo existen en `app/proprietary`, la parte no MIT que el diseño prohíbe usar |
| Variante de Stirling-PDF | `Stirling-PDF-server.jar` 3.5.0 | Se compila sin el módulo propietario y sin interfaz web; 232 MB frente a 328 |
| Java | JRE Temurin 25 | Stirling 3.5.0 se compila para Java 25 |
| Analítica de Stirling | `SYSTEM_ENABLEANALYTICS=false`, además del firewall | Incluye PostHog |
| Comparar PDF | Se hace en nuestra interfaz con pdfjs-dist y un diff de texto | Stirling no lo ofrece por API, solo en su web |
| Office y HTML a PDF | Stirling, sin LibreOffice | Stirling 3.5.0 ya no lo usa |
| LibreOffice | Solo en Convertir, para formatos que pandoc no cubre | El diseño lo pide "donde haga falta" |
| ffmpeg | Compilación "essentials" 9.1 de gyan.dev | Versión con URL estable; las de BtbN cambian bajo la misma URL `latest` |
| YouTube | Se incluye Deno, con red bloqueada | yt-dlp necesita un motor de JavaScript para YouTube |
| Utilidades | Submódulo de git `third_party/openjellykit` fijado al commit `24202e246a3b` (7 dic 2026) | El diseño pide una copia fijada; un submódulo fija el commit sin meter 6 187 archivos en el historial |
| CSP de Utilidades | La aplica la app al servir cada archivo, copiada de su `vercel.json` | En el sitio compilado la CSP no está en los HTML: la pone Vercel como cabecera |
| Telemetría al compilar Utilidades | `NEXT_TELEMETRY_DISABLED=1` y sin variables `VERCEL*` ni `SENTRY*` | Next.js envía datos anónimos al compilar; la analítica y los informes de errores solo se activan en Vercel |
| Ubicación de motores | `%LOCALAPPDATA%\LocalToolbox\engines` | Ruta fija para las reglas del firewall y actualizable sin ser administrador |

## Estructura de archivos

```
engines/manifest.json         binarios fijados
scripts/fetch-engines.mjs     descarga, verifica y extrae
scripts/firewall.mjs          reglas (administrador, una vez)
scripts/check-network.mjs     prueba de privacidad
src-tauri/src/
  paths.rs manifest.rs settings.rs temp.rs output.rs
  jobs/{mod,process}.rs       cola; proceso hijo, progreso y cancelación
  convert/{mod,catalog,ffmpeg,image,document}.rs
  download/{mod,args,progress,update}.rs
  pdf/{engine,ops}.rs
  send/{identity,protocol,discovery,server,client}.rs
  commands.rs lib.rs main.rs
src/
  App.tsx api.ts              pestañas; llamadas tipadas al backend
  components/{DropZone,JobList,OutputPicker}.tsx
  tabs/{Convert,Download,Pdf,Send,Settings,Utilities}.tsx
third_party/openjellykit/     submódulo fijado (Utilidades)
scripts/build-utilities.mjs   compila Utilidades sin telemetría
scripts/audit-utilities.mjs   pruebas de OpenJellyKit con proxy que bloquea la red
src-tauri/src/utilities.rs    sirve Utilidades con su CSP, aislado del backend
  pdf/{PageGrid,RedactCanvas,compare}.ts(x)
```

---

## Hito 1: estructura, Convertir y Descargar

### Task 1: Entorno y esqueleto de la app

**Files:** Create: proyecto Tauri en la raíz, `src/App.tsx`, `src/App.test.tsx`, `src-tauri/src/{paths,settings}.rs`, `README.md`. Move: los dos documentos a `docs/`.

**Interfaces — Produces:**
- `paths::AppPaths { root, engines, temp, logs }` y `AppPaths::new(local_app_data: &Path) -> AppPaths`
- `settings::Settings { output_dir: Option<PathBuf>, ytdlp_auto_update: bool, device_alias: String }`, con `load(&Path) -> Settings` y `save(&self, &Path) -> io::Result<()>`

- [ ] Instalar con winget `Rustlang.Rustup` y `Microsoft.VisualStudio.2022.BuildTools` (carga de trabajo de C++). Comprobar que `cargo --version` responde. Windows pedirá permiso de administrador para Build Tools.
- [ ] Crear la rama, mover los documentos y generar el proyecto con la plantilla `react-ts` de Tauri 2.
- [ ] Pruebas en rojo: `settings_default_enables_ytdlp_update`; `settings_roundtrip`; `corrupt_settings_fall_back_to_default`; en Vitest, `App` muestra las pestañas Convertir, Descargar, PDF, Enviar y Ajustes.
- [ ] Implementar. Capacidades de Tauri mínimas: sin plugin de shell. CSP `default-src 'self'`, más `ipc:` y `http://ipc.localhost` en `connect-src`. PDF y Enviar muestran "Disponible en un hito posterior".
- [ ] `cargo test`, `npm test` y `npm run tauri build -- --no-bundle` terminan sin errores. Commit.

### Task 2: Manifiesto y descarga verificada de motores

**Files:** Create: `engines/manifest.json`, `scripts/fetch-engines.mjs`, `scripts/fetch-engines.test.mjs`, `src-tauri/src/manifest.rs`, `THIRD_PARTY.md`.

**Interfaces — Produces:**
- Entrada: `{ id, version, url, sha256, license, archive: "zip"|"7z"|"msi"|"nsis"|"none", exe, exeSha256, network: boolean, hashSource }`
- `manifest::Engines::resolve(&self, id: &str) -> Result<PathBuf, EngineError>`, con `EngineError::{Missing, HashMismatch, Unknown}`. Calcula el hash la primera vez que se usa cada motor en la sesión.

- [ ] Pruebas en rojo: el script rechaza un archivo con un byte cambiado y no deja nada extraído; `resolve` devuelve `HashMismatch` con un exe alterado y `Missing` si no está.
- [ ] Implementar. El manifiesto va incrustado en la app con `include_str!`. LibreOffice se extrae con `msiexec /a` (no se instala). Tesseract se extrae con 7-Zip, también fijado.
- [ ] Fijar ffmpeg 9.1, ImageMagick 7.1.2-37 (portable Q16 x64), pandoc 3.14, LibreOffice 26.2.7, yt-dlp 2026.12.06 y Deno 2.9.9. Los motores de PDF se añaden en la tarea 10.
- [ ] Contrastar cada SHA-256 con el publicado por el proyecto. Si no publica ninguno, poner `hashSource: "calculado"` y decirlo en `THIRD_PARTY.md`. Leer la licencia de cada componente y anotarla ahí.
- [ ] `npm run engines` termina con todos los motores en "verificado". Commit.

### Task 3: Cola de trabajos, procesos, temporales y salida

**Files:** Create: `src-tauri/src/{temp,output}.rs`, `src-tauri/src/jobs/{mod,process}.rs`.

**Interfaces — Produces:**
- `output::reserve(dir: &Path, stem: &str, suffix: &str, ext: &str) -> io::Result<PathBuf>`: crea el archivo con `create_new`; si existe, prueba ` (2)`, ` (3)`…
- `temp::JobDir::new(&AppPaths) -> io::Result<JobDir>` (se borra en `Drop`) y `temp::purge(&AppPaths)`
- `process::run(spec: ProcessSpec, on_line: impl FnMut(&str) + Send, cancel: CancellationToken) -> Result<(), ProcessError>`, con `ProcessSpec { exe: PathBuf, args: Vec<OsString>, cwd: PathBuf, env: Vec<(OsString, OsString)> }` y `ProcessError::{Cancelled, Failed { code, tail }, Io}`
- `JobQueue::submit(title: String, work: JobFn) -> JobId`, `cancel(JobId)`, `list() -> Vec<JobView>`; evento `job-changed` con `JobView { id, title, state: "queued"|"running"|"done"|"failed"|"cancelled", progress: Option<f32>, outputs, error }`

- [ ] Pruebas en rojo: `reserve_never_overwrites`; `parallel_reserve_returns_distinct_paths` (20 hilos); `cancel_kills_grandchildren`; `failed_job_removes_partial_output`; `job_dir_removed_after_panic`; `purge_clears_leftovers`.
- [ ] Implementar. Cada proceso entra en un Job Object con `KILL_ON_JOB_CLOSE`, de modo que cancelar o cerrar la app mata todo el árbol. Sin ventana de consola. Dos trabajos simultáneos.
- [ ] `temp::purge` se ejecuta al arrancar y al cerrar. Plugin de instancia única, para que una segunda ventana no borre los temporales de la primera.
- [ ] `cargo test` pasa. Commit.

### Task 4: Convertir audio y vídeo

**Files:** Create: `src-tauri/src/convert/{mod,catalog,ffmpeg}.rs`; Test: `src-tauri/tests/convert_media.rs`.

**Interfaces — Produces:**
- `catalog::targets_for(ext: &str) -> Vec<Target>`, con `Target { ext, engine: Engine, label }` y `Engine::{Ffmpeg, Magick, Pandoc, LibreOffice}`
- `convert::submit(queue, input: PathBuf, target_ext: String, out_dir: Option<PathBuf>) -> Result<JobId, ConvertError>`; sin `out_dir`, el resultado va junto al original
- Característica de Cargo `engine-tests` para las pruebas que usan motores reales

Formatos: vídeo mp4, mkv, webm, mov, avi, gif; audio mp3, m4a, wav, flac, ogg, opus. Todo vídeo admite también salida de audio.

- [ ] Pruebas en rojo: `mp4_offers_mp3`; `unknown_extension_offers_nothing`; `progress_parses_out_time`; con motores, MP4→MP3 real desde `-ñ 100% [0] 🎵.mp4`, comprobando que el original conserva su hash; un vídeo sin audio a MP3 falla con "Este vídeo no tiene audio".
- [ ] Implementar con `-nostdin -protocol_whitelist file,pipe -progress pipe:1`, rutas absolutas y duración obtenida con ffprobe.
- [ ] `cargo test --features engine-tests --test convert_media` pasa. Commit.

### Task 5: Convertir imágenes y documentos

**Files:** Create: `src-tauri/src/convert/{image,document}.rs`, `engines/magick-policy.xml`; Modify: `catalog.rs`; Test: `src-tauri/tests/convert_docs.rs`.

**Interfaces — Consumes:** `process::run`, `JobDir`, `Target`, `convert::submit`.

Imágenes (ImageMagick): jpg, png, webp, avif, heic (solo lectura), tiff, bmp, gif, ico, svg (solo lectura). Pandoc: md, html, docx, odt, epub, rtf, txt, tex. LibreOffice: doc, xls, xlsx, ods, csv, ppt, pptx, odp entre sí, y documentos a PDF.

- [ ] Pruebas en rojo con motores: PNG→WebP desde `foto[0]%d.png`; HEIC→JPG; MD→DOCX; XLSX→CSV; DOCX→PDF; un SVG y un HTML que enlazan a un servidor local de prueba no le hacen ninguna petición.
- [ ] Implementar. ImageMagick interpreta `[0]` y `%d` en los nombres, así que recibe la imagen copiada a `JobDir` como `in.<ext>`. Su política desactiva los delegados y los codificadores `URL`, `HTTP`, `HTTPS` y `MSL`. Pandoc se lanza con `--sandbox`. LibreOffice usa un perfil propio en `JobDir` (`-env:UserInstallation`), con las macros desactivadas y los enlaces externos sin actualizar.
- [ ] Las pruebas pasan. Commit.

### Task 6: Interfaz de Convertir

**Files:** Create: `src/api.ts`, `src/components/{DropZone,JobList,OutputPicker}.tsx`, `src/tabs/Convert.tsx`, `src-tauri/src/commands.rs`, y sus pruebas `.test.tsx`.

**Interfaces — Produces:** comandos `convert_targets(paths)`, `convert_start(paths, targetExt, outDir)`, `job_list()`, `job_cancel(id)`, `open_folder(jobId)`.

- [ ] Pruebas en rojo: varios archivos muestran solo los destinos comunes; si no hay ninguno se explica; un trabajo en curso ofrece Cancelar; uno terminado, Abrir carpeta; uno fallido muestra su error.
- [ ] Implementar con la skill frontend-design: arrastrar y soltar nativo de Tauri, uso completo con teclado, temas claro y oscuro. `open_folder` recibe un id de trabajo, no una ruta libre.
- [ ] Abrir la app, convertir un MP4 a MP3 y cancelar otra conversión a medias. Commit.

### Task 7: Descargar

**Files:** Create: `src-tauri/src/download/{mod,args,progress}.rs`, `src/tabs/Download.tsx`, y pruebas.

**Interfaces — Produces:**
- `args::build(url: &Url, choice: Choice, tools: &Tools, out: &Path) -> Vec<OsString>`
- `Choice { format: "mp4"|"mp3", quality: "best"|"2160"|"1440"|"1080"|"720"|"480" }`
- `download::probe(url) -> Result<MediaInfo, DownloadError>`, con `MediaInfo { title, duration, heights: Vec<u32> }`

- [ ] Pruebas en rojo: `rejects_non_http_urls` (`file:///`, `--exec`, texto vacío); `url_follows_double_dash`; `never_passes_cookies`; `mp3_extracts_audio`; `1080_limits_height`; `ignores_user_config`; `progress_line_parses`.
- [ ] Implementar con `--ignore-config --no-playlist --no-update --windows-filenames --downloader native`. Se fuerza el descargador nativo porque ffmpeg no tendrá red. Se descarga en `JobDir` y se mueve al nombre reservado.
- [ ] La pestaña indica que es de uso personal y sujeta a las condiciones de cada sitio. Los errores por contenido privado o con DRM se explican y no se eluden.
- [ ] Prueba manual con un vídeo de licencia libre, en MP4 y en MP3. Commit.

### Task 8: Actualización verificada de yt-dlp

**Files:** Create: `src-tauri/src/download/update.rs`, `src/tabs/Settings.tsx`, y pruebas.

**Interfaces — Produces:**
- `update::check_and_install(src: &dyn ReleaseSource, store: &YtdlpStore) -> UpdateOutcome`, con `UpdateOutcome::{UpToDate, Installed { from, to }, HashMismatch, Offline, Disabled}`
- `YtdlpStore::current() -> Result<PathBuf, EngineError>`, que sustituye a `Engines::resolve("yt-dlp")`
- Registro en `logs/ytdlp-updates.jsonl`: fecha, versión anterior, versión nueva, hash y resultado

- [ ] Pruebas en rojo con una fuente falsa: `good_hash_installs`; `bad_hash_keeps_old_and_warns`; `missing_hash_entry_is_mismatch`; `offline_keeps_old`; `disabled_makes_no_request`; `older_release_not_installed`; `update_during_download_keeps_running_exe`.
- [ ] Implementar: al arrancar y en segundo plano, leer la última release oficial, bajar `SHA2-256SUMS` y `yt-dlp.exe`, y verificar antes de instalar. Cada versión se guarda en su archivo y un puntero indica la activa, así que una descarga en curso no se ve afectada.
- [ ] Ajustes muestra el interruptor, el registro, la carpeta de salida y las versiones de los motores. Un hash incorrecto muestra un aviso visible en toda la app. Commit.

### Task 9: Firewall, prueba de privacidad y cierre del hito 1

**Files:** Create: `scripts/firewall.mjs`, `scripts/firewall-rules.mjs`, `scripts/check-network.mjs`; Modify: `README.md`.

> Cambio respecto al plan inicial: los scripts son de Node y no de PowerShell, porque en este PC la ejecución de scripts de PowerShell está desactivada y no se debe saltar esa directiva.

- [ ] `firewall.mjs` crea con `netsh advfirewall` una regla de bloqueo de salida por cada `.exe` de las carpetas de motores con `network: false`. Así se incluyen los auxiliares como `soffice.bin` y `java.exe`. Tiene `-Remove` y `-WhatIf`, se puede repetir sin duplicar reglas y recibe la ruta de motores como parámetro, porque el administrador puede ser otra cuenta.
- [ ] `check-network.mjs` hace dos comprobaciones: vigila las conexiones de los procesos de la app mientras ejecuta un lote de conversiones, y falla si un motor sin red conecta fuera de `127.0.0.1` o `::1`; e intenta abrir una URL HTTPS con ffmpeg, que debe fallar. La segunda es necesaria porque la vigilancia por muestreo puede perder conexiones muy cortas.
- [ ] Confirmar que el script detecta el fallo: antes de crear las reglas, la segunda comprobación debe dar error.
- [ ] **Necesita al usuario:** ejecutar `firewall.mjs` como administrador.
- [ ] Todas las pruebas, `check-network.mjs` y la compilación del instalador terminan bien. Commit.

---

## Hito 2: PDF

### Task 10: Stirling-PDF como motor interno

**Files:** Create: `src-tauri/src/pdf/engine.rs`; Modify: `engines/manifest.json`, `THIRD_PARTY.md`; Test: `src-tauri/tests/pdf_engine.rs`.

**Interfaces — Produces:**
- `PdfEngine::ensure_started(&self) -> Result<PdfClient, PdfError>` y `PdfEngine::stop(&self)`
- `PdfClient::post(&self, endpoint: &str, form: multipart::Form, dest: &Path, cancel: CancellationToken) -> Result<(), PdfError>`
- `PdfError::{StartTimeout, WrongPassword, Corrupt, Rejected(String), Cancelled, Io}`

- [ ] Fijar `Stirling-PDF-server.jar` 3.5.0, JRE Temurin 25, qpdf 12.4.3 y Tesseract 5.4.0.20240606 con los idiomas español e inglés. Comprobar que el jar no contiene clases `stirling.software.proprietary`.
- [ ] Pruebas en rojo con motores: `listens_only_on_loopback`; `request_without_secret_path_is_404`; `secret_changes_between_starts`; `port_in_use_retries`; `stop_leaves_no_java_process`; `temp_files_removed_after_job`.
- [ ] Implementar: arranque al primer uso, con las variables de la tabla de decisiones, directorio de trabajo y `baseTmpDir` en la carpeta privada, y `PATH` limitado a qpdf, Tesseract y `System32`. El secreto va en una variable de entorno, nunca en los argumentos ni en el registro.
- [ ] Si alguna prueba demuestra que la ruta secreta no protege todos los endpoints, parar y consultar al usuario antes de seguir.
- [ ] Las pruebas pasan. Commit.

### Task 11: Operaciones de PDF

**Files:** Create: `src-tauri/src/pdf/ops.rs`; Test: `src-tauri/tests/pdf_ops.rs`.

**Interfaces — Produces:** `enum PdfOp` (serde, etiqueta `op`) y `ops::submit(queue, engine, inputs: Vec<PathBuf>, op: PdfOp, out_dir: Option<PathBuf>) -> Result<JobId, PdfError>`.

| Grupo | Variantes de `PdfOp` |
|---|---|
| Organizar | `Merge`, `Split { ranges }`, `Extract { pages }`, `Reorder { order }`, `Rotate { angle }` |
| Optimizar | `Compress { level }`, `Repair`, `Ocr { langs }` |
| Editar | `Watermark { text, opacity }`, `PageNumbers { position, start }`, `Redact { areas }` |
| Seguridad | `Protect { password }`, `Unprotect { password }`, `SignImage { image, page, rect }`, `SignCert { p12, password }` |
| Convertir | `ToImages { format, dpi }`, `FromImages`, `ToWord`, `ToPowerPoint`, `ToExcel`, `FromOffice`, `FromHtml` |

- [ ] Pruebas en rojo con motores, una por variante, que comprueban el resultado y no solo que exista: número y orden de páginas, texto encontrado tras el OCR, apertura que exige contraseña, firma que valida.
- [ ] `redacted_text_is_gone`: el texto censurado no aparece al extraer el texto del resultado. Tapar con un rectángulo no basta.
- [ ] Pruebas de error: PDF truncado → `Corrupt`; contraseña incorrecta → `WrongPassword`; rango `5-2` o página inexistente → `Rejected`. En los tres casos no queda archivo de salida.
- [ ] Implementar leyendo los nombres de los campos en el OpenAPI del propio motor. Las contraseñas no se guardan ni se registran. Commit.

### Task 12: Interfaz de PDF y cierre del hito 2

**Files:** Create: `src/tabs/Pdf.tsx`, `src/pdf/{PageGrid.tsx,RedactCanvas.tsx,compare.ts}`, y pruebas.

**Interfaces — Produces:** `compare(a: string[], b: string[]): PageDiff[]`, con `PageDiff { page: number, parts: { kind: "same"|"added"|"removed", text: string }[] }`.

- [ ] Pruebas en rojo: `compare` detecta una palabra cambiada y una página añadida; `PageGrid` reordena con ratón y con teclado; `RedactCanvas` convierte píxeles a puntos PDF en una página girada 90°.
- [ ] Implementar: cuadrícula de herramientas por grupos, miniaturas con pdfjs-dist empaquetado en local, y comparación en dos columnas. Si un PDF escaneado no tiene texto, Comparar propone hacer antes el OCR.
- [ ] Probar cada herramienta en la app. Ampliar `check-network.mjs` con un lote de PDF.
- [ ] **Necesita al usuario:** repetir `firewall.mjs` para incluir los motores nuevos.
- [ ] Todas las pruebas y la compilación terminan bien. Commit.

---

## Hito 3: Enviar

### Task 13: Identidad y mensajes de LocalSend

**Files:** Create: `src-tauri/src/send/{identity,protocol}.rs`.

**Interfaces — Produces:**
- `Identity::load_or_create(&Path) -> Result<Identity, SendError>` y `Identity::fingerprint(&self) -> &str` (SHA-256 del certificado DER)
- `protocol::{DeviceInfo, Announcement, FileMeta, PrepareUploadRequest, PrepareUploadResponse}` según el protocolo v2
- `protocol::safe_name(&str) -> String`

- [ ] Pruebas en rojo: los ejemplos JSON del protocolo se leen y se vuelven a escribir; los campos desconocidos y los tipos de dispositivo nuevos se aceptan; la huella no cambia entre arranques; `safe_name` con `..\..\x.exe`, `C:\x`, `CON`, `a:b`, nombre vacío y 400 caracteres.
- [ ] Implementar con rcgen. La clave privada se guarda cifrada con DPAPI. Commit.

### Task 14: Descubrimiento y envío

**Files:** Create: `src-tauri/src/send/{discovery,client}.rs`.

**Interfaces — Produces:**
- `Discovery::start(identity, alias) -> Discovery` y `Discovery::devices(&self) -> Vec<Device>`, con `Device { alias, model, addr, port, fingerprint }`
- `client::send(device: &Device, files: Vec<PathBuf>, cancel, on_progress) -> Result<(), SendError>`

- [ ] Pruebas en rojo: se ignora el anuncio propio; se responde solo con `announce: true`; un certificado cuya huella no coincide con la anunciada aborta antes de enviar ningún dato; 403 → "El dispositivo ha rechazado el envío"; cancelar llama a `/cancel`.
- [ ] Implementar: multicast `224.0.0.167:53317` en todas las interfaces privadas, con registro HTTP por la subred como alternativa y la opción de escribir la IP. Solo funciona con la pestaña Enviar abierta o con "recibir siempre" activado. Commit.

### Task 15: Recepción

**Files:** Create: `src-tauri/src/send/server.rs`; Test: `src-tauri/tests/send_roundtrip.rs`.

**Interfaces — Produces:** `Server::start(identity, paths, approver: Arc<dyn Approver>) -> Result<Server, SendError>`, y el rasgo `Approver::ask(&self, req: IncomingRequest) -> Decision`, con `Decision::{Accept { file_ids, dir }, Reject}`.

- [ ] Pruebas en rojo: ida y vuelta completa entre nuestro cliente y nuestro servidor; nada se escribe antes de aceptar; token incorrecto u otra IP → 403; segunda sesión → 409; SHA-256 incorrecto → 422 y archivo borrado; más bytes de los anunciados → se corta; nombre malicioso → queda dentro de la carpeta; sin respuesta en 60 s → rechazado.
- [ ] Implementar `/register`, `/info`, `/prepare-upload`, `/upload` y `/cancel` sobre HTTPS. La huella del emisor se comprueba conectando de vuelta a su servidor; si no se puede, se muestra como "no verificada". Commit.

### Task 16: Interfaz de Enviar, interoperabilidad y cierre

**Files:** Create: `src/tabs/Send.tsx` y pruebas; Modify: `scripts/firewall.mjs`, `scripts/check-network.mjs`, `README.md`.

- [ ] Pruebas en rojo: la solicitud entrante muestra alias, huella, archivos y tamaño; el botón con el foco inicial es Rechazar; un dispositivo ya aceptado cuya huella cambia muestra un aviso.
- [ ] Implementar. `firewall.mjs` añade una regla de entrada para la app en el puerto 53317, TCP y UDP, solo en redes privadas.
- [ ] Probar en ambos sentidos con `LocalSend-CLI` 1.19.0 oficial, fijado en el manifiesto solo para desarrollo. Si no puede convivir con la app en el mismo PC, anotarlo como no comprobado.
- [ ] **Necesita al usuario:** repetir `firewall.mjs` y probar con el iPhone real: enviar una foto, recibir un vídeo, rechazar un envío. Si no funciona y no tiene arreglo razonable, consultar el plan B del diseño.
- [ ] Todas las pruebas, `check-network.mjs` y el instalador terminan bien. Commit.

---

## Hito 4: Utilidades

Se puede adelantar a después del hito 1 si el usuario lo prefiere: solo depende del esqueleto de la app.

### Task 17: OpenJellyKit fijado, compilado y servido por la app

**Files:** Create: `.gitmodules`, `third_party/openjellykit` (submódulo), `scripts/build-utilities.mjs`, `src-tauri/src/utilities.rs`, `src/tabs/Utilities.tsx`; Modify: `THIRD_PARTY.md`, `src-tauri/tauri.conf.json`, `src/App.tsx`; Test: `src-tauri/src/utilities.rs`, `src/tabs/Utilities.test.tsx`.

**Interfaces — Produces:**
- `utilities::resolve(root: &Path, url_path: &str) -> Option<PathBuf>`: `/a/b/` → `a/b/index.html`; nunca sale de `root`
- `utilities::headers() -> Vec<(&'static str, String)>`: CSP y Permissions-Policy leídas de su `vercel.json` al compilar
- Esquema propio `utilidades://` (en WebView2, `http://utilidades.localhost`), servido por `register_asynchronous_uri_scheme_protocol`

- [ ] Añadir el submódulo en el commit `24202e246a3bf329010ad590ae30c0d413a8446b`. Comprobar que `vendor/xlsx-0.20.3.tgz` coincide con el publicado por SheetJS.
- [ ] `build-utilities.mjs`: `pnpm install --frozen-lockfile` y `pnpm build` con `NEXT_TELEMETRY_DISABLED=1` y un entorno sin `VERCEL*`, `SENTRY*` ni `NEXT_PUBLIC_*`. Falla si `out/` contiene `_vercel/insights`, el DSN de Sentry o archivos `.map`. El resultado se copia a `%LOCALAPPDATA%\LocalToolbox\utilities`.
- [ ] Pruebas en rojo: `resolve_maps_folders_to_index_html`; `resolve_rejects_traversal` (`/../settings.json`, `/%2e%2e/`, `/C:/`); `unknown_path_gives_404_page`; `every_response_carries_the_csp`.
- [ ] Implementar. Utilidades va en una vista web propia, con su propio origen y sin ninguna capacidad de Tauri, así que no puede llamar al backend. Si el registro del service worker falla en ese esquema, no importa: los archivos ya están en el PC.
- [ ] Prueba en la app: `window.__TAURI_INTERNALS__` no existe dentro de Utilidades; los enlaces externos (GitHub, créditos) se abren en el navegador del sistema solo tras un clic, nunca dentro de la vista.
- [ ] Decisión sobre duplicados: las herramientas de PDF y conversión de OpenJellyKit se mantienen visibles, porque trabajan en el navegador y no sustituyen a los motores nativos. La pestaña PDF enlaza a las que el motor nativo no cubre, como Comparar visual. Commit.

### Task 18: Auditoría de red y de funcionamiento de Utilidades

**Files:** Create: `scripts/audit-utilities.mjs`, `scripts/deny-proxy.mjs`, `docs/utilities-audit.md`; Modify: `scripts/check-network.mjs`.

- [ ] `audit-utilities.mjs` lanza las pruebas de OpenJellyKit (smoke de las 870 rutas, pruebas por herramienta y modo sin conexión) en Edge, el mismo motor que WebView2. Todo el tráfico que no va a localhost pasa por `deny-proxy.mjs`, que lo registra y lo rechaza. Falla si el registro no está vacío.
- [ ] `check-network.mjs` añade una pasada por Utilidades dentro de la app: recorre todas las rutas con la CSP real y anota cualquier petición que no sea a `utilidades.localhost`. Los procesos de WebView2 son compartidos con otras apps de Windows, así que aquí no hay regla de firewall: la barrera es la CSP más esta prueba.
- [ ] `docs/utilities-audit.md` recoge el commit, las licencias, las vulnerabilidades conocidas, las pruebas que pasan y fallan, y las conexiones registradas.
- [ ] Inventario de huecos frente a las 12 categorías de jellykit.site, con lo que falta. Se evalúan como herramientas propias el editor LaTeX y el área de pruebas HTML/JavaScript; esta última se descarta si exige permitir conexiones externas.
- [ ] Todas las pruebas, la auditoría y la compilación terminan bien. Commit.

