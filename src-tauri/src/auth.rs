use rand::RngCore;
use scrypt::{scrypt, Params};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// Mesmos parâmetros de electron/main.cjs (SCRYPT_PARAMS): N=16384, r=8, p=1, keylen=64.
/// N=16384 == 2^14, Params::new usa log2(N).
const SCRYPT_LOG_N: u8 = 14;
const SCRYPT_R: u32 = 8;
const SCRYPT_P: u32 = 1;
const SCRYPT_KEYLEN: usize = 64;

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}

/// Formato idêntico ao hashPassword do Electron: scrypt$N$r$p$salt_hex$hash_hex
pub fn hash_password(password: &str) -> String {
    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let salt_hex = hex::encode(salt);

    // JS faz crypto.randomBytes(16).toString('hex') e usa essa STRING hex (32
    // bytes ASCII) diretamente como salt do scryptSync — nunca decodifica de
    // volta para os 16 bytes originais. Replicamos isso ao pé da letra para
    // os hashes serem intercambiáveis entre os dois backends.
    let params = Params::new(SCRYPT_LOG_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEYLEN).unwrap();
    let mut out = vec![0u8; SCRYPT_KEYLEN];
    scrypt(password.as_bytes(), salt_hex.as_bytes(), &params, &mut out).unwrap();
    let hash_hex = hex::encode(out);

    format!(
        "scrypt${}${}${}${}${}",
        1u32 << SCRYPT_LOG_N,
        SCRYPT_R,
        SCRYPT_P,
        salt_hex,
        hash_hex
    )
}

/// Equivalente a verifyPassword do Electron, incluindo comparação constant-time.
pub fn verify_password(password: &str, stored: &str) -> bool {
    if !stored.starts_with("scrypt$") {
        return false;
    }
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 6 {
        return false;
    }
    let (n, r, p, salt_hex, hash_hex) = (parts[1], parts[2], parts[3], parts[4], parts[5]);
    let (n, r, p): (u32, u32, u32) = match (n.parse(), r.parse(), p.parse()) {
        (Ok(n), Ok(r), Ok(p)) => (n, r, p),
        _ => return false,
    };
    let log_n = (n as f64).log2().round() as u8;
    // Ver comentário em hash_password: o salt real do scrypt é a STRING hex,
    // não os bytes que ela representa.
    let expected = match hex::decode(hash_hex) {
        Ok(v) => v,
        Err(_) => return false,
    };
    let params = match Params::new(log_n, r, p, expected.len()) {
        Ok(v) => v,
        Err(_) => return false,
    };
    let mut candidate = vec![0u8; expected.len()];
    if scrypt(password.as_bytes(), salt_hex.as_bytes(), &params, &mut candidate).is_err() {
        return false;
    }
    constant_time_eq(&candidate, &expected)
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

const SESSION_TTL_MS: u64 = 8 * 60 * 60 * 1000; // 8h — igual ao Electron

#[derive(Clone, serde::Serialize)]
pub struct Session {
    pub token: String,
    pub id: i64,
    pub name: String,
    pub role: String,
    pub department: Option<String>,
    pub gender: String,
    pub council: String,
    pub modulos_acesso: Vec<String>,
    pub photo_base64: Option<String>,
    #[serde(skip_serializing)]
    pub expires_at: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_matches_node_scrypt_output() {
        // Gerado com crypto.scryptSync no Node, mesmos SCRYPT_PARAMS do main.cjs,
        // para confirmar compatibilidade de formato/algoritmo entre os backends.
        let stored = "scrypt$16384$8$1$a1b2c3d4e5f60718293a4b5c6d7e8f90$ea6db4e04eba06d49542ce31c121d45bae9fae69e05c0a76348857ab185bc6bde58ceaf93f5b58f6d8cdb577c645f6d3603a3384af61208be7ada23c6826606b";
        assert!(verify_password("test123", stored));
        assert!(!verify_password("wrong", stored));
    }

    #[test]
    fn hash_then_verify_roundtrip() {
        let hashed = hash_password("outraSenha!42");
        assert!(verify_password("outraSenha!42", &hashed));
        assert!(!verify_password("errada", &hashed));
    }
}

pub struct SessionStore(pub Mutex<HashMap<String, Session>>);

impl SessionStore {
    pub fn new() -> Self {
        Self(Mutex::new(HashMap::new()))
    }

    pub fn insert(&self, mut session: Session) -> String {
        session.expires_at = now_ms() + SESSION_TTL_MS;
        let token = session.token.clone();
        self.0.lock().unwrap().insert(token.clone(), session);
        token
    }

    /// Retorna a sessão se o token existir e não tiver expirado; remove se expirado.
    pub fn get(&self, token: &str) -> Option<Session> {
        let mut map = self.0.lock().unwrap();
        match map.get(token) {
            Some(s) if now_ms() > s.expires_at => {
                map.remove(token);
                None
            }
            Some(s) => Some(s.clone()),
            None => None,
        }
    }

    pub fn remove(&self, token: &str) -> Option<Session> {
        self.0.lock().unwrap().remove(token)
    }
}
