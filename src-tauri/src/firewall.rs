//! Cortafuegos de Windows: cada motor que no necesita internet queda bloqueado hacia fuera, y
//! Enviar (LocalSend) solo puede recibir en redes privadas. Las reglas las crea la propia app,
//! relanzada con permiso de administrador (`toolbox.exe --apply-firewall`), tras un aviso de Windows.
use crate::manifest::Engines;
use std::path::{Path, PathBuf};

pub const PREFIX: &str = "Toolbox - sin red - ";
pub const SEND_PREFIX: &str = "Toolbox - Enviar - ";
/// Nombres de las versiones anteriores: se borran al aplicar las nuevas.
const LEGACY: &[&str] = &["Local Toolbox - sin red - ", "Local Toolbox - Enviar - "];
pub const CLI_FLAG: &str = "--apply-firewall";
/// Lo que se aplicó la última vez, para saber si hace falta volver a hacerlo.
const MARKER: &str = "firewall.json";

#[derive(Debug, Clone, PartialEq)]
pub struct Rule {
    pub name: String,
    pub program: PathBuf,
}

fn list_exes(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let p = e.path();
        if p.is_dir() {
            list_exes(&p, out);
        } else if p.extension().and_then(|x| x.to_str()).is_some_and(|x| ["exe", "bin", "com"].contains(&x.to_ascii_lowercase().as_str())) && std::fs::metadata(&p).is_ok_and(|m| m.len() > 0) {
            out.push(p);
        }
    }
}

/// Una regla de salida bloqueada por cada ejecutable de los motores sin red (también los auxiliares).
pub fn plan(engines: &Engines) -> Vec<Rule> {
    let mut rules = vec![];
    for e in engines.entries().iter().filter(|e| !e.network) {
        let dir = engines.root().join(&e.id);
        let mut exes = vec![];
        list_exes(&dir, &mut exes);
        exes.sort();
        for exe in exes {
            let rel = exe.strip_prefix(&dir).unwrap_or(&exe).to_string_lossy().replace('/', "\\");
            rules.push(Rule { name: format!("{PREFIX}{}\\{rel}", e.id), program: exe });
        }
    }
    rules
}

pub fn add_args(rule: &Rule) -> Vec<String> {
    vec![
        "advfirewall".into(), "firewall".into(), "add".into(), "rule".into(), format!("name={}", rule.name), "dir=out".into(), "action=block".into(),
        format!("program={}", rule.program.display()), "enable=yes".into(), "profile=any".into(),
    ]
}

pub fn send_args(app: &Path, protocol: &str) -> Vec<String> {
    vec![
        "advfirewall".into(), "firewall".into(), "add".into(), "rule".into(), format!("name={SEND_PREFIX}{protocol}"), "dir=in".into(), "action=allow".into(),
        format!("program={}", app.display()), format!("protocol={protocol}"), "localport=53317".into(), "profile=private".into(), "enable=yes".into(),
    ]
}

/// Huella de lo que hay que aplicar: si cambia (motor nuevo, app movida), se pide de nuevo.
pub fn fingerprint(engines: &Engines, app: &Path) -> String {
    let mut s = format!("{}\n", app.display());
    for r in plan(engines) {
        s.push_str(&format!("{}\n", r.program.display()));
    }
    {
        use sha2::Digest;
        hex::encode(sha2::Sha256::digest(s.as_bytes()))
    }
}

pub fn is_applied(root: &Path, engines: &Engines, app: &Path) -> bool {
    std::fs::read_to_string(root.join(MARKER)).is_ok_and(|m| m.trim() == fingerprint(engines, app))
}

#[cfg(windows)]
fn netsh(args: &[String]) -> bool {
    use std::os::windows::process::CommandExt;
    let exe = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join("System32").join("netsh.exe");
    std::process::Command::new(exe).args(args).creation_flags(0x0800_0000).output().is_ok_and(|o| o.status.success())
}

#[cfg(not(windows))]
fn netsh(_args: &[String]) -> bool {
    false
}

/// Aplica todas las reglas. Necesita permiso de administrador. Devuelve el número de reglas creadas.
pub fn apply(root: &Path, engines: &Engines, app: &Path) -> Result<usize, String> {
    // Primero se borran las de antes, también las de Local Toolbox. netsh solo borra por nombre
    // exacto, así que se borra cada nombre que pudo crearse.
    let mut names: Vec<String> = plan(engines).into_iter().map(|r| r.name).collect();
    for legacy in LEGACY {
        names.extend(plan(engines).into_iter().map(|r| r.name.replacen(PREFIX, legacy, 1)));
    }
    for p in ["TCP", "UDP"] {
        names.push(format!("{SEND_PREFIX}{p}"));
        names.extend(LEGACY.iter().map(|l| format!("{l}{p}")));
    }
    for n in &names {
        netsh(&["advfirewall".into(), "firewall".into(), "delete".into(), "rule".into(), format!("name={n}")]);
    }
    let rules = plan(engines);
    let mut created = 0;
    for r in &rules {
        if !netsh(&add_args(r)) {
            return Err(format!("Windows no ha aceptado la regla para {}.", r.program.display()));
        }
        created += 1;
    }
    for p in ["TCP", "UDP"] {
        if !netsh(&send_args(app, p)) {
            return Err("Windows no ha aceptado la regla de Enviar.".into());
        }
        created += 1;
    }
    std::fs::write(root.join(MARKER), fingerprint(engines, app)).map_err(|e| e.to_string())?;
    Ok(created)
}

/// Relanza la app como administrador para aplicar las reglas y espera a que termine.
#[cfg(windows)]
pub fn apply_elevated() -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject, INFINITE};
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};

    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let wide = |s: &std::ffi::OsStr| s.encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let verb = wide("runas".as_ref());
    let file = wide(exe.as_os_str());
    let params = wide(CLI_FLAG.as_ref());
    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = SEE_MASK_NOCLOSEPROCESS;
    info.lpVerb = verb.as_ptr();
    info.lpFile = file.as_ptr();
    info.lpParameters = params.as_ptr();
    info.nShow = 0; // SW_HIDE
    // SAFETY: todas las cadenas viven hasta el final de la función y la estructura está inicializada.
    let ok = unsafe { ShellExecuteExW(&mut info) };
    if ok == 0 {
        let err = unsafe { GetLastError() };
        // 1223: el usuario ha pulsado «No» en el aviso de Windows.
        return Err(if err == 1223 { "Has cancelado el permiso de administrador. Puedes aplicarlo más tarde desde Ajustes.".into() } else { format!("No se ha podido pedir permiso de administrador (error {err}).") });
    }
    let mut code: u32 = 1;
    unsafe {
        WaitForSingleObject(info.hProcess, INFINITE);
        GetExitCodeProcess(info.hProcess, &mut code);
        CloseHandle(info.hProcess);
    }
    if code == 0 { Ok(()) } else { Err("No se han podido crear todas las reglas del cortafuegos.".into()) }
}

#[cfg(not(windows))]
pub fn apply_elevated() -> Result<(), String> {
    Err("El cortafuegos solo se configura en Windows.".into())
}

/// Punto de entrada de `toolbox.exe --apply-firewall` (ya como administrador). Devuelve el código de salida.
pub fn cli() -> i32 {
    let paths = crate::paths::AppPaths::from_env();
    let engines = Engines::bundled(paths.engines.clone());
    let app = std::env::current_exe().unwrap_or_default();
    match apply(&paths.root, &engines, &app) {
        Ok(_) => 0,
        Err(e) => {
            let _ = std::fs::write(paths.root.join("firewall-error.txt"), e);
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_every_executable_of_offline_engines_only() {
        let d = tempfile::tempdir().unwrap();
        for f in ["ffmpeg/bin/ffmpeg.exe", "ffmpeg/bin/ffprobe.exe", "ffmpeg/doc/readme.txt", "yt-dlp/yt-dlp.exe", "libreoffice/program/soffice.bin"] {
            let p = d.path().join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, "x").unwrap();
        }
        let e = Engines::bundled(d.path().to_path_buf());
        let rules = plan(&e);
        let names: Vec<&str> = rules.iter().map(|r| r.name.as_str()).collect();
        assert!(names.contains(&"Toolbox - sin red - ffmpeg\\bin\\ffmpeg.exe"), "{names:?}");
        assert!(names.contains(&"Toolbox - sin red - libreoffice\\program\\soffice.bin"));
        assert!(!names.iter().any(|n| n.contains("yt-dlp") || n.contains("readme")));
        assert_eq!(rules.len(), 3);
    }

    #[test]
    fn rule_arguments_are_single_tokens() {
        let r = Rule { name: format!("{PREFIX}x"), program: PathBuf::from("C:\\Program Files\\a b\\x.exe") };
        let a = add_args(&r);
        assert!(a.contains(&"program=C:\\Program Files\\a b\\x.exe".to_string()));
        assert!(a.contains(&"dir=out".to_string()) && a.contains(&"action=block".to_string()));
        let s = send_args(Path::new("C:\\T\\toolbox.exe"), "UDP");
        assert!(s.contains(&"profile=private".to_string()) && s.contains(&"localport=53317".to_string()) && s.contains(&"dir=in".to_string()));
    }

    #[test]
    fn marker_tracks_changes() {
        let d = tempfile::tempdir().unwrap();
        let e = Engines::bundled(d.path().join("engines"));
        let app = Path::new("C:\\T\\toolbox.exe");
        assert!(!is_applied(d.path(), &e, app));
        std::fs::write(d.path().join(MARKER), fingerprint(&e, app)).unwrap();
        assert!(is_applied(d.path(), &e, app));
        assert!(!is_applied(d.path(), &e, Path::new("D:\\otra\\toolbox.exe")));
    }
}
