//! Lectura de la salida de yt-dlp.

#[derive(Debug, PartialEq)]
pub enum Line {
    Progress(f32),
    Final(String),
    Other,
}

pub fn parse(line: &str) -> Line {
    if let Some(path) = line.strip_prefix("LTF ") {
        return Line::Final(path.trim().to_string());
    }
    if let Some(rest) = line.strip_prefix("LTP ") {
        let n: Vec<Option<f64>> = rest.split_whitespace().map(|x| x.parse().ok()).collect();
        if let (Some(Some(done)), Some(total)) = (n.first(), n.get(1).copied().flatten().or(n.get(2).copied().flatten())) {
            if total > 0.0 {
                return Line::Progress((done / total).clamp(0.0, 1.0) as f32);
            }
        }
    }
    Line::Other
}

/// Mensaje claro para los fallos más habituales. No se intenta eludir ninguna protección.
pub fn explain(tail: &str) -> String {
    let t = tail.to_ascii_lowercase();
    if t.contains("drm") {
        "Este contenido está protegido con DRM y no se puede descargar.".into()
    } else if t.contains("private") || t.contains("sign in") || t.contains("login") || t.contains("log in") || t.contains("members-only") {
        "Este contenido es privado o pide iniciar sesión. Local Toolbox no usa tus cookies ni tu cuenta.".into()
    } else if t.contains("unsupported url") {
        "Este sitio o este enlace no está admitido.".into()
    } else if t.contains("unavailable") || t.contains("removed") || t.contains("404") {
        "El contenido no está disponible.".into()
    } else if t.contains("getaddrinfo") || t.contains("timed out") || t.contains("unable to connect") || t.contains("connection") {
        "No se ha podido conectar. Revisa la conexión a internet.".into()
    } else if t.contains("geo") && t.contains("restrict") {
        "Este contenido no está disponible en tu país.".into()
    } else {
        let last = tail.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("error desconocido");
        format!("No se ha podido descargar: {}", last.trim_start_matches("ERROR: ").trim())
    }
}

/// Nombre de archivo seguro en Windows a partir del título.
pub fn safe_stem(title: &str) -> String {
    let mut s: String = title
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    s = s.chars().take(120).collect();
    let s = s.trim_matches(|c: char| c == '.' || c == ' ').to_string();
    let upper = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&upper.as_str())
        || ((upper.starts_with("COM") || upper.starts_with("LPT")) && upper.len() == 4 && upper.as_bytes()[3].is_ascii_digit());
    if s.is_empty() || reserved {
        format!("descarga {s}").trim().to_string()
    } else {
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_line_parses() {
        assert_eq!(parse("LTP 50 200 NA"), Line::Progress(0.25));
        assert_eq!(parse("LTP 50 NA 100"), Line::Progress(0.5));
        assert_eq!(parse("LTP 50 NA NA"), Line::Other);
        assert_eq!(parse(r"LTF C:\w\media.mp4"), Line::Final(r"C:\w\media.mp4".into()));
        assert_eq!(parse("[download] algo"), Line::Other);
    }

    #[test]
    fn errors_are_explained_without_workarounds() {
        assert!(explain("ERROR: [x] This video is DRM protected").contains("DRM"));
        assert!(explain("ERROR: Private video. Sign in if you've been granted access").contains("no usa tus cookies"));
        assert_eq!(explain("ERROR: rara cosa"), "No se ha podido descargar: rara cosa");
    }

    #[test]
    fn titles_become_safe_names() {
        assert_eq!(safe_stem("¿Qué? A/B: \"c\" | d*"), "¿Qué A B c d");
        assert_eq!(safe_stem("CON"), "descarga CON");
        assert_eq!(safe_stem("..."), "descarga");
        assert_eq!(safe_stem(&"x".repeat(300)).len(), 120);
    }
}
