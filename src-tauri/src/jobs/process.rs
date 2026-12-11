//! Lanza un motor como proceso hijo: sin shell, sin consola, dentro de un Job Object
//! que mata todo su árbol al cancelar o al cerrarse la app.
use std::ffi::OsString;
use std::path::PathBuf;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Default)]
pub struct ProcessSpec {
    pub exe: PathBuf,
    pub args: Vec<OsString>,
    pub cwd: PathBuf,
    pub env: Vec<(OsString, OsString)>,
}

#[derive(Debug, thiserror::Error)]
pub enum ProcessError {
    #[error("Cancelado")]
    Cancelled,
    #[error("El proceso terminó con código {code:?}: {tail}")]
    Failed { code: Option<i32>, tail: String },
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Ejecuta `spec` hasta el final. `on_line` recibe cada línea de stdout; stderr se guarda para el error.
pub fn run(
    spec: ProcessSpec,
    mut on_line: impl FnMut(&str) + Send,
    cancel: CancellationToken,
) -> Result<(), ProcessError> {
    use std::io::{BufRead, BufReader};
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::sync::mpsc;
    use std::time::Duration;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let job = Job::new()?;
    let mut child = Command::new(&spec.exe)
        .args(&spec.args)
        .current_dir(&spec.cwd)
        .envs(spec.env.iter().map(|(k, v)| (k, v)))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()?;
    job.assign(&child)?;

    let (tx, rx) = mpsc::channel::<(bool, String)>();
    let readers: Vec<_> = [
        (false, Box::new(child.stdout.take().unwrap()) as Box<dyn std::io::Read + Send>),
        (true, Box::new(child.stderr.take().unwrap())),
    ]
    .into_iter()
    .map(|(is_err, pipe)| {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let mut reader = BufReader::new(pipe);
            let mut buf = Vec::new();
            // ffmpeg separa el progreso con \r; se trata como fin de línea.
            while reader.read_until(b'\n', &mut buf).unwrap_or(0) > 0 {
                for part in String::from_utf8_lossy(&buf).split('\r') {
                    let line = part.trim_end();
                    if !line.is_empty() {
                        let _ = tx.send((is_err, line.to_string()));
                    }
                }
                buf.clear();
            }
        })
    })
    .collect();
    drop(tx);

    let mut tail: Vec<String> = Vec::new();
    let mut handle = |(is_err, line): (bool, String), tail: &mut Vec<String>| {
        // Solo stdout llega a quien lee la salida; stderr se guarda para explicar errores.
        if !is_err {
            on_line(&line);
        } else {
            tail.push(line);
            if tail.len() > 20 {
                tail.remove(0);
            }
        }
    };
    let status = loop {
        if cancel.is_cancelled() {
            job.terminate();
            let _ = child.wait();
            return Err(ProcessError::Cancelled);
        }
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(msg) => handle(msg, &mut tail),
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break child.wait()?,
        }
        if let Some(status) = child.try_wait()? {
            break status;
        }
    };
    for r in readers {
        let _ = r.join();
    }
    while let Ok(msg) = rx.try_recv() {
        handle(msg, &mut tail);
    }
    // Lo que quede vivo del árbol (p. ej. soffice.bin) termina con el trabajo.
    job.terminate();
    if status.success() {
        Ok(())
    } else {
        Err(ProcessError::Failed { code: status.code(), tail: tail.join("\n") })
    }
}

/// Proceso de larga duración (un servidor local). Muere con la app o al llamar a `stop`.
pub struct Background {
    child: std::process::Child,
    job: Job,
}

impl Background {
    /// Lanza `spec` sin consola, con stdin, stdout y stderr descartados.
    pub fn spawn(spec: &ProcessSpec, clear_env: bool) -> std::io::Result<Background> {
        use std::os::windows::process::CommandExt;
        use std::process::{Command, Stdio};
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let job = Job::new()?;
        let mut cmd = Command::new(&spec.exe);
        if clear_env {
            cmd.env_clear();
            for k in ["SystemRoot", "SystemDrive", "WINDIR", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "TEMP", "TMP", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE"] {
                if let Some(v) = std::env::var_os(k) {
                    cmd.env(k, v);
                }
            }
        }
        let child = cmd
            .args(&spec.args)
            .current_dir(&spec.cwd)
            .envs(spec.env.iter().map(|(k, v)| (k, v)))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        job.assign(&child)?;
        Ok(Background { child, job })
    }

    pub fn is_running(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    pub fn stop(&mut self) {
        self.job.terminate();
        let _ = self.child.wait();
    }
}

impl Drop for Background {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Job Object con KILL_ON_JOB_CLOSE: si la app muere, Windows mata también a los hijos.
struct Job(windows_sys::Win32::Foundation::HANDLE);

unsafe impl Send for Job {}

impl Job {
    fn new() -> std::io::Result<Job> {
        use windows_sys::Win32::System::JobObjects::*;
        unsafe {
            let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if h.is_null() {
                return Err(std::io::Error::last_os_error());
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok == 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(Job(h))
        }
    }

    fn assign(&self, child: &std::process::Child) -> std::io::Result<()> {
        use std::os::windows::io::AsRawHandle;
        let ok = unsafe {
            windows_sys::Win32::System::JobObjects::AssignProcessToJobObject(self.0, child.as_raw_handle() as _)
        };
        if ok == 0 { Err(std::io::Error::last_os_error()) } else { Ok(()) }
    }

    fn terminate(&self) {
        unsafe {
            windows_sys::Win32::System::JobObjects::TerminateJobObject(self.0, 1);
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            windows_sys::Win32::Foundation::CloseHandle(self.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn powershell(script: &str) -> ProcessSpec {
        ProcessSpec {
            exe: PathBuf::from(r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"),
            args: ["-NoProfile", "-NonInteractive", "-Command", script].map(OsString::from).to_vec(),
            cwd: std::env::temp_dir(),
            env: vec![],
        }
    }

    fn alive(pid: u32) -> bool {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Threading::{
            GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        };
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return false;
            }
            let mut code = 0u32;
            GetExitCodeProcess(h, &mut code);
            CloseHandle(h);
            code == 259 // STILL_ACTIVE
        }
    }

    #[test]
    fn stdout_reaches_callback_and_args_are_literal() {
        let mut lines = vec![];
        let spec = ProcessSpec {
            exe: PathBuf::from("node"),
            args: ["-e", "console.log(process.argv[1]); console.error('aviso')", "a & b | c \"d\""]
                .map(OsString::from)
                .to_vec(),
            cwd: std::env::temp_dir(),
            env: vec![],
        };
        run(spec, |l| lines.push(l.to_string()), CancellationToken::new()).unwrap();
        assert!(lines.contains(&"a & b | c \"d\"".to_string()), "{lines:?}");
        assert!(!lines.contains(&"aviso".to_string()), "stderr no se mezcla con stdout");
    }

    #[test]
    fn non_zero_exit_is_failed_with_tail() {
        let err = run(powershell("[Console]::Error.WriteLine('roto'); exit 3"), |_| {}, CancellationToken::new())
            .unwrap_err();
        match err {
            ProcessError::Failed { code, tail } => {
                assert_eq!(code, Some(3));
                assert!(tail.contains("roto"));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn cancel_kills_grandchildren() {
        let cancel = CancellationToken::new();
        let c2 = cancel.clone();
        let mut pid = None;
        let script = "$p = Start-Process -PassThru -WindowStyle Hidden ping -ArgumentList '-n','60','127.0.0.1'; \
                      Write-Output (\"PID=\" + $p.Id); Start-Sleep 60";
        let err = run(
            powershell(script),
            |l| {
                if let Some(p) = l.strip_prefix("PID=") {
                    pid = p.trim().parse::<u32>().ok();
                    c2.cancel();
                }
            },
            cancel,
        )
        .unwrap_err();
        assert!(matches!(err, ProcessError::Cancelled));
        let pid = pid.expect("el script informó del nieto");
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(!alive(pid), "el nieto {pid} sigue vivo");
    }
}
