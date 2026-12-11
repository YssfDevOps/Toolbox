//! TLS de LocalSend: certificados autofirmados. El cliente no confía en autoridades: fija la
//! huella esperada, y aun así comprueba la firma del servidor (debe tener la clave privada).
use super::identity::{fingerprint_of, Identity};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::CryptoProvider;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, ServerConfig, SignatureScheme};
use std::sync::{Arc, Mutex};

/// ring basta para LocalSend (los móviles no negocian claves post-cuánticas) y evita compilar aws-lc.
#[allow(deprecated)]
pub fn provider() -> Arc<CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

pub fn server_config(id: &Identity) -> Result<Arc<ServerConfig>, rustls::Error> {
    let cfg = ServerConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()?
        .with_no_client_auth()
        .with_single_cert(
            vec![CertificateDer::from(id.cert_der().to_vec())],
            PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(id.key_der().to_vec())),
        )?;
    Ok(Arc::new(cfg))
}

/// Qué huella presentó el servidor y si coincidía con la esperada.
#[derive(Debug, Default, Clone)]
pub struct Seen {
    pub fingerprint: Option<String>,
    pub mismatch: bool,
}

#[derive(Debug)]
pub struct Pinned {
    expected: Option<String>,
    seen: Arc<Mutex<Seen>>,
    provider: Arc<CryptoProvider>,
}

impl ServerCertVerifier for Pinned {
    fn verify_server_cert(&self, end_entity: &CertificateDer<'_>, _: &[CertificateDer<'_>], _: &ServerName<'_>, _: &[u8], _: UnixTime) -> Result<ServerCertVerified, rustls::Error> {
        let fp = fingerprint_of(end_entity);
        let mut seen = self.seen.lock().unwrap();
        seen.fingerprint = Some(fp.clone());
        if let Some(e) = &self.expected {
            if !e.eq_ignore_ascii_case(&fp) {
                seen.mismatch = true;
                return Err(rustls::Error::General("huella distinta".into()));
            }
        }
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(&self, message: &[u8], cert: &CertificateDer<'_>, dss: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(message, cert, dss, &self.provider.signature_verification_algorithms)
    }

    fn verify_tls13_signature(&self, message: &[u8], cert: &CertificateDer<'_>, dss: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(message, cert, dss, &self.provider.signature_verification_algorithms)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

/// Configuración de cliente que exige `expected` (si se conoce) y anota la huella vista.
pub fn client_config(expected: Option<&str>) -> (Arc<ClientConfig>, Arc<Mutex<Seen>>) {
    let seen = Arc::new(Mutex::new(Seen::default()));
    let p = provider();
    let verifier = Pinned { expected: expected.map(str::to_string), seen: seen.clone(), provider: p.clone() };
    let cfg = ClientConfig::builder_with_provider(p)
        .with_safe_default_protocol_versions()
        .expect("versiones TLS por defecto")
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(verifier))
        .with_no_client_auth();
    (Arc::new(cfg), seen)
}
