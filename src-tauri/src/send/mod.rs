//! Enviar: protocolo LocalSend v2 sobre la red local, con HTTPS y huella de certificado.
pub mod identity;
pub mod client;
pub mod discovery;
pub mod protocol;
pub mod server;
pub mod service;
pub mod tls;

#[derive(Debug, thiserror::Error)]
pub enum SendError {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("No se ha podido crear la identidad del equipo: {0}")]
    Identity(String),
    #[error("La huella del dispositivo no coincide con la anunciada. Por seguridad no se envía nada.")]
    FingerprintMismatch,
    #[error("El dispositivo ha rechazado el envío.")]
    Rejected,
    #[error("El dispositivo está ocupado con otro envío.")]
    Busy,
    #[error("El dispositivo pide un PIN. Desactívalo en LocalSend del otro dispositivo para usar Local Toolbox.")]
    PinRequired,
    #[error("No se ha podido conectar con el dispositivo: {0}")]
    Connect(String),
    #[error("El dispositivo ha respondido con un error ({0}).")]
    Status(u16),
    #[error("Cancelado")]
    Cancelled,
}
