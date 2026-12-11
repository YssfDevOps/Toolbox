//! Lo que comparten todos los módulos: carpetas, motores y la cola de trabajos.
use crate::jobs::JobQueue;
use crate::manifest::Engines;
use crate::paths::AppPaths;
use std::sync::Arc;

#[derive(Clone)]
pub struct Services {
    pub paths: AppPaths,
    pub engines: Arc<Engines>,
    pub queue: JobQueue,
}

impl Services {
    pub fn new(paths: AppPaths, queue: JobQueue) -> Services {
        let engines = Arc::new(Engines::bundled(paths.engines.clone()));
        Services { paths, engines, queue }
    }

    /// Carpeta con la configuración segura de ImageMagick (policy.xml).
    pub fn magick_config_dir(&self) -> std::io::Result<std::path::PathBuf> {
        let dir = self.paths.root.join("config").join("imagemagick");
        std::fs::create_dir_all(&dir)?;
        std::fs::write(dir.join("policy.xml"), include_str!("../../engines/magick-policy.xml"))?;
        Ok(dir)
    }
}
