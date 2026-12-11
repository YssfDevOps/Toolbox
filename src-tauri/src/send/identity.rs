//! Identidad del equipo para LocalSend: certificado autofirmado y su huella (SHA-256 del
//! certificado DER). La clave privada se guarda cifrada con DPAPI para el usuario de Windows.
use super::SendError;
use sha2::{Digest, Sha256};
use std::path::Path;

pub struct Identity {
    cert_der: Vec<u8>,
    key_der: Vec<u8>,
    fingerprint: String,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Stored {
    cert: String,
    /// Clave PKCS#8 cifrada con DPAPI, en hexadecimal.
    key_dpapi: String,
}

pub fn fingerprint_of(cert_der: &[u8]) -> String {
    hex::encode(Sha256::digest(cert_der))
}

fn dpapi(data: &[u8], protect: bool) -> Result<Vec<u8>, SendError> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::*;
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    let ok = unsafe {
        if protect {
            CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        } else {
            CryptUnprotectData(&input, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        }
    };
    if ok == 0 {
        return Err(SendError::Identity(std::io::Error::last_os_error().to_string()));
    }
    let v = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec() };
    unsafe { LocalFree(out.pbData as _) };
    Ok(v)
}

impl Identity {
    pub fn generate() -> Result<Identity, SendError> {
        let mut params = rcgen::CertificateParams::new(vec!["localsend".to_string()]).map_err(|e| SendError::Identity(e.to_string()))?;
        params.distinguished_name.push(rcgen::DnType::CommonName, format!("Local Toolbox {}", &crate::pdf::engine::random_hex(4)));
        params.not_before = rcgen::date_time_ymd(2024, 1, 1);
        params.not_after = rcgen::date_time_ymd(2044, 1, 1);
        let key = rcgen::KeyPair::generate().map_err(|e| SendError::Identity(e.to_string()))?;
        let cert = params.self_signed(&key).map_err(|e| SendError::Identity(e.to_string()))?;
        let cert_der = cert.der().to_vec();
        Ok(Identity { fingerprint: fingerprint_of(&cert_der), cert_der, key_der: key.serialize_der() })
    }

    /// Carga la identidad guardada o crea una nueva. La huella no cambia entre arranques.
    pub fn load_or_create(file: &Path) -> Result<Identity, SendError> {
        if let Ok(text) = std::fs::read_to_string(file) {
            if let Ok(s) = serde_json::from_str::<Stored>(&text) {
                if let (Ok(cert_der), Ok(enc)) = (hex::decode(&s.cert), hex::decode(&s.key_dpapi)) {
                    if let Ok(key_der) = dpapi(&enc, false) {
                        return Ok(Identity { fingerprint: fingerprint_of(&cert_der), cert_der, key_der });
                    }
                }
            }
        }
        let id = Identity::generate()?;
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let stored = Stored { cert: hex::encode(&id.cert_der), key_dpapi: hex::encode(dpapi(&id.key_der, true)?) };
        let tmp = file.with_extension("tmp");
        std::fs::write(&tmp, serde_json::to_vec(&stored).map_err(|e| SendError::Identity(e.to_string()))?)?;
        std::fs::rename(&tmp, file)?;
        Ok(id)
    }

    pub fn fingerprint(&self) -> &str {
        &self.fingerprint
    }

    pub fn cert_der(&self) -> &[u8] {
        &self.cert_der
    }

    pub fn key_der(&self) -> &[u8] {
        &self.key_der
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fingerprint_is_stable_between_starts() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("send").join("identity.json");
        let a = Identity::load_or_create(&f).unwrap();
        let b = Identity::load_or_create(&f).unwrap();
        assert_eq!(a.fingerprint(), b.fingerprint());
        assert_eq!(a.fingerprint().len(), 64);
        assert_eq!(a.fingerprint(), fingerprint_of(a.cert_der()));
    }

    #[test]
    fn private_key_is_not_stored_in_clear() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("identity.json");
        let id = Identity::load_or_create(&f).unwrap();
        let text = std::fs::read_to_string(&f).unwrap();
        assert!(!text.contains(&hex::encode(id.key_der())));
        assert!(!text.contains("PRIVATE KEY"));
    }

    #[test]
    fn corrupt_file_gets_a_new_identity() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("identity.json");
        std::fs::write(&f, "basura").unwrap();
        let id = Identity::load_or_create(&f).unwrap();
        assert_eq!(Identity::load_or_create(&f).unwrap().fingerprint(), id.fingerprint());
    }
}
