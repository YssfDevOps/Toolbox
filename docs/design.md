# local-toolbox: diseño

## Intención
Una sola app de escritorio para Windows 11 que reúne las herramientas que el usuario usaba en webs externas: convertir archivos, editar PDFs, descargar vídeos y pasar archivos al iPhone. Todo se procesa en el PC. El valor para el usuario es tenerlo todo en un sitio, rápido, y sin que sus documentos pasen por servidores ajenos.

## Objetivos
- Arrastrar y soltar archivos, elegir operación, obtener resultado junto al original o en la carpeta elegida.
- Convertir: audio, vídeo, imágenes y documentos (por ejemplo MP4→MP3). Referencia de variedad: vert.sh.
- PDF: cubrir las herramientas de iLovePDF (unir, dividir, comprimir, rotar, ordenar y extraer páginas, marcas de agua, numeración, proteger y desproteger, OCR, firmar, censurar, comparar, PDF↔imágenes y PDF↔Office, HTML a PDF, reparar).
- Descargar: pegar un enlace (YouTube, X, Instagram y otros que soporte yt-dlp), elegir calidad y formato (MP4 o MP3) y bajarlo gratis.
- Enviar: intercambiar archivos con el iPhone usando el protocolo LocalSend; en el móvil se usa la app oficial.
- Utilidades: una pestaña con una colección amplia de herramientas pequeñas al estilo de jellykit.site (desarrollo, texto, datos CSV/JSON, diseño y color, calculadoras, QR, hashes y contraseñas, imágenes, metadatos, facturas, ZIP, etc.), todas procesadas en el navegador integrado de la app. "Local" aquí significa que el usuario no quiere que sus datos se guarden fuera; no exige funcionar sin internet.

## No-objetivos
Cuentas, nube, telemetría, app de iOS propia, versiones para otros sistemas, saltarse DRM.

## Anti-objetivos (aunque funcione, es un fallo si ocurre)
- Un archivo del usuario sale del PC (salvo el envío al iPhone elegido por el usuario).
- Un motor se actualiza solo sin comprobar su hash.
- Un motor de PDF o conversión consigue abrir una conexión de red.

## Enfoque elegido (conversado con el usuario)
App "centro de mando" con motores existentes como componentes. Se descartaron: fork y fusión de código de varios proyectos (lenguajes distintos, mantenimiento inasumible) e instalar todo por separado (no es centralizado).

## Decisiones tomadas (calls del diseñador salvo que se indique)
- **Shell:** Tauri 2 con backend Rust y frontend TypeScript/React. El backend gestiona una cola de trabajos, lanza cada motor como proceso hijo, muestra progreso y permite cancelar.
- **Convertir:** ffmpeg para audio y vídeo; para imágenes, ImageMagick o libvips; para documentos, pandoc y LibreOffice portable donde haga falta. El constructor decide las combinaciones exactas por formato.
- **PDF:** Stirling-PDF como motor interno, escuchando solo en `127.0.0.1` con puerto aleatorio y token por sesión, con Java embebido. Es la decisión que más pesa en tamaño (cientos de MB). Plan B si pesa demasiado: qpdf + mupdf + OCRmyPDF/Tesseract + LibreOffice. Comprobar la LICENSE de Stirling-PDF (núcleo MIT; algunas partes pueden ser de pago, no usar esas).
- **Descargar:** yt-dlp + ffmpeg. Es el único módulo con acceso a red. Por defecto no usa cookies del navegador. Actualización de yt-dlp (decisión del usuario: no quiere tener que tocar nada): al arrancar la app comprueba si hay versión nueva y la instala automáticamente, verificando antes el hash publicado en la release oficial; si la verificación falla, no instala y avisa. Deja un registro visible de cada actualización y se puede desactivar en ajustes. Es la única excepción a la regla de componentes fijados; el resto sigue sin actualizarse solo. Módulo marcado como de uso personal y sujeto a las condiciones de cada sitio.
- **Enviar:** implementar el protocolo LocalSend (HTTPS con certificados autofirmados y huella, sobre red local) en Rust y comprobar interoperabilidad con la app oficial en el iPhone. Plan B: integrar el programa oficial de escritorio. Pedir confirmación en el PC para recibir y mostrar la huella del dispositivo emparejado.
- **Seguridad:** manifiesto de binarios con SHA-256; reglas de firewall de salida para todos los motores salvo yt-dlp; carpeta temporal privada; entradas de usuario nunca pasan por una shell (siempre argumentos en lista) para evitar inyección de comandos.
- **Salida:** nunca sobrescribir el original; nombre nuevo con sufijo.
- **Utilidades (investigado el 2026-12-10):** jellykit.site anuncia unas 549 herramientas que se ejecutan en el navegador, pero no es de código abierto, así que no se puede reutilizar su código ni su marca; solo se replica la funcionalidad. OpenJellyKit (`github.com/OpenJellyKit/openjellykit`) es un proyecto independiente, sin relación con jellykit.site, con licencia MIT, hecho con Next.js (exportación estática) y motores WebAssembly (pdf.js, Tesseract.js, qpdf, libheif, LAME), con una CSP que limita la red a su propio origen. Anuncia 845 herramientas, pero el repositorio es nuevo y pequeño (unos 15 commits, sin estrellas ni releases), así que su calidad real no está verificada. Decisión (call del diseñador, el usuario dejó elegir): incluir una copia de OpenJellyKit fijada a un commit concreto (carpeta `third_party/openjellykit`), auditar su código y dependencias antes de usarla, generar el sitio estático con `pnpm build` y cargar `out/` dentro de la ventana de Tauri como pestaña "Utilidades". Mantener su CSP, dejar desactivados analytics y reportes de errores (en builds locales ya vienen apagados) y comprobar con la verificación de red que no hace peticiones externas. Las herramientas de PDF y conversión de esa colección conviven con los motores nativos de las otras pestañas; el constructor decide si oculta las duplicadas.
- **Inventario de huecos:** antes de dar el hito por cerrado, comparar el catálogo de OpenJellyKit con las categorías de jellykit.site (Imágenes, PDF, Datos, Desarrollo, Texto, Diseño, Archivos, Utilidades, Negocio, Social, Medios, Seguridad) y listar lo que falta. Si falta algo importante (por ejemplo editor LaTeX, Screenshot Studio), se evalúa añadirlo como herramienta propia. Lo que no esté disponible no es un problema, según el usuario.

## Hitos
1. Estructura de la app + Convertir + Descargar.
2. PDF.
3. Enviar.
4. Utilidades (OpenJellyKit integrado). Es barato una vez existe la app, así que puede adelantarse si el usuario lo prefiere.

## Cómo se ejecuta (decisión del usuario y del diseñador)
Un solo plan de implementación con los cuatro hitos, ejecutados uno detrás de otro en la misma sesión de Claude Code, sin construir todo a ciegas: al final de cada hito la app debe compilar, pasar sus pruebas y poder usarse antes de empezar el siguiente. Puntos que necesitan al usuario: ejecutar una vez como administrador el script del firewall (hito 1), y probar el envío con su iPhone real (hito 3), porque Claude Code no puede emparejarse con un iPhone.

## Estado del entorno (2026-12-10)
Smart App Control de Windows bloqueó la compilación con Rust. El usuario lo ha desactivado y ya se pueden compilar y ejecutar programas sin firma. Windows Defender sigue activo. Al retomar, el constructor debe volver a compilar desde cero y comprobar que las pruebas ya escritas pasan antes de avanzar. Si algún programa sigue sin ejecutarse, debe registrar el mensaje exacto y consultarlo con el usuario; no debe intentar saltarse ninguna protección de Windows.

## Queda a criterio del constructor
Diseño visual, librerías de interfaz, estructura interna de módulos, qué motor concreto convierte qué formato, formato del manifiesto, forma exacta del script del firewall.

## Preguntas abiertas
- Ninguna pendiente. El usuario aceptó Stirling-PDF como motor de PDF, con el plan B ligero solo si el peso resulta un problema. También aceptó ejecutar el script de firewall como administrador y probar el envío con su iPhone, con la app oficial de LocalSend ya instalada.
