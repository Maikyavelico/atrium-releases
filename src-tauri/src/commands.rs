use crate::auth::{hash_password, verify_password, Session, SessionStore};
use crate::db::DbState;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;
use uuid::Uuid;

#[derive(Serialize)]
pub struct SessionInfo {
    pub token: String,
    pub id: i64,
    pub name: String,
    pub role: String,
    pub department: Option<String>,
    pub gender: String,
    pub council: String,
    pub photo_base64: Option<String>,
}

impl From<&Session> for SessionInfo {
    fn from(s: &Session) -> Self {
        Self {
            token: s.token.clone(),
            id: s.id,
            name: s.name.clone(),
            role: s.role.clone(),
            department: s.department.clone(),
            gender: s.gender.clone(),
            council: s.council.clone(),
            photo_base64: s.photo_base64.clone(),
        }
    }
}

struct CollaboratorRow {
    id: i64,
    name: String,
    role: String,
    department: Option<String>,
    password_hash: Option<String>,
    form_data: Option<String>,
    modulos_acesso: Option<String>,
    photo_base64: Option<String>,
}

/// Equivalente a ipcMain.handle('login-user', ...). O filtro `json_extract` do SQL
/// original era só um fast-path; a checagem real de systemLogin já acontecia em
/// JS (tryMatch) — aqui filtramos igual, em Rust, sem depender da extensão JSON1.
/// Extraída de login_user (comando Tauri) para poder ser testada com uma conexão
/// SQLite em memória, sem precisar de um app_handle/State reais.
fn authenticate(
    conn: &rusqlite::Connection,
    login: &str,
    password: &str,
) -> Option<Session> {
    if login.is_empty() || password.is_empty() {
        return None;
    }

    let mut stmt = conn
        .prepare(
            "SELECT id, name, role, department, password_hash, form_data, modulos_acesso, photo_base64
             FROM collaborators WHERE status = 'Ativo'",
        )
        .ok()?;
    let rows: Vec<CollaboratorRow> = stmt
        .query_map([], |row| {
            Ok(CollaboratorRow {
                id: row.get(0)?,
                name: row.get(1)?,
                role: row.get(2)?,
                department: row.get(3)?,
                password_hash: row.get(4)?,
                form_data: row.get(5)?,
                modulos_acesso: row.get(6)?,
                photo_base64: row.get(7)?,
            })
        })
        .ok()?
        .filter_map(|r| r.ok())
        .collect();
    drop(stmt);

    for r in rows {
        let fd: Value = r
            .form_data
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or(Value::Null);
        let system_login = fd.get("systemLogin").and_then(|v| v.as_str()).unwrap_or("");
        if system_login != login {
            continue;
        }

        let authenticated = if let Some(hash) = &r.password_hash {
            verify_password(&password, hash)
        } else if let Some(legacy) = fd.get("systemPassword").and_then(|v| v.as_str()) {
            if legacy == password {
                let hashed = hash_password(&password);
                let _ = conn.execute(
                    "UPDATE collaborators SET password_hash = ? WHERE id = ?",
                    rusqlite::params![hashed, r.id],
                );
                true
            } else {
                false
            }
        } else {
            false
        };
        if !authenticated {
            continue;
        }

        let council = match (
            fd.get("registroConselho").and_then(|v| v.as_str()),
            fd.get("ufConselho").and_then(|v| v.as_str()),
        ) {
            (Some(reg), Some(uf)) if !reg.is_empty() => format!("{}/{}", reg, uf),
            (Some(reg), _) if !reg.is_empty() => reg.to_string(),
            _ => String::new(),
        };
        let gender = fd
            .get("genero")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("Não Informado")
            .to_string();
        let modulos_acesso: Vec<String> = r
            .modulos_acesso
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default();

        return Some(Session {
            token: Uuid::new_v4().to_string(),
            id: r.id,
            name: r.name,
            role: r.role,
            department: r.department,
            gender,
            council,
            modulos_acesso,
            photo_base64: r.photo_base64,
            expires_at: 0,
        });
    }

    None
}

#[tauri::command]
pub fn login_user(
    login: String,
    password: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Option<SessionInfo> {
    let conn = db.0.lock().unwrap();
    let session = authenticate(&conn, &login, &password)?;
    let info = SessionInfo::from(&session);
    sessions.insert(session);
    Some(info)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn seeded_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&conn);
        crate::db::seed_admin(&conn);
        conn
    }

    #[test]
    fn login_with_seeded_admin_succeeds() {
        let conn = seeded_conn();
        let session = authenticate(&conn, "admin", "Admin@2026").expect("login deveria funcionar");
        assert_eq!(session.name, "Administrador");
        assert_eq!(session.role, "Diretor");
    }

    #[test]
    fn login_with_wrong_password_fails() {
        let conn = seeded_conn();
        assert!(authenticate(&conn, "admin", "senha-errada").is_none());
    }

    #[test]
    fn login_with_unknown_user_fails() {
        let conn = seeded_conn();
        assert!(authenticate(&conn, "ninguem", "qualquer").is_none());
    }
}

#[tauri::command]
pub fn logout_user(token: String, sessions: State<SessionStore>) -> bool {
    sessions.remove(&token).is_some()
}

#[tauri::command]
pub fn get_current_session(token: String, sessions: State<SessionStore>) -> Option<SessionInfo> {
    sessions.get(&token).as_ref().map(SessionInfo::from)
}

#[derive(Serialize)]
pub struct VerifyPasswordResult {
    pub ok: bool,
    pub reason: Option<String>,
}

#[tauri::command]
pub fn verify_my_password(
    token: String,
    password: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> VerifyPasswordResult {
    let session = match sessions.get(&token) {
        Some(s) => s,
        None => {
            return VerifyPasswordResult {
                ok: false,
                reason: Some("no_session".into()),
            }
        }
    };
    let conn = db.0.lock().unwrap();
    let hash: Option<String> = conn
        .query_row(
            "SELECT password_hash FROM collaborators WHERE id = ?",
            [session.id],
            |row| row.get(0),
        )
        .ok()
        .flatten();
    match hash {
        Some(h) if verify_password(&password, &h) => VerifyPasswordResult {
            ok: true,
            reason: None,
        },
        Some(_) => VerifyPasswordResult {
            ok: false,
            reason: Some("invalid_password".into()),
        },
        None => VerifyPasswordResult {
            ok: false,
            reason: Some("no_hash".into()),
        },
    }
}

#[derive(Serialize, Deserialize, Default)]
pub struct ClinicaDados {
    pub id: Option<i64>,
    pub nome: Option<String>,
    pub cnpj: Option<String>,
    pub razao_social: Option<String>,
    pub endereco: Option<String>,
    pub telefone: Option<String>,
    pub responsavel_admin: Option<String>,
    pub crm_responsavel: Option<String>,
}

#[tauri::command]
pub fn get_clinica_dados(db: State<DbState>) -> Option<ClinicaDados> {
    let conn = db.0.lock().unwrap();
    conn.query_row(
        "SELECT id, nome, cnpj, razao_social, endereco, telefone, responsavel_admin, crm_responsavel
         FROM clinica_dados ORDER BY id DESC LIMIT 1",
        [],
        |row| {
            Ok(ClinicaDados {
                id: row.get(0)?,
                nome: row.get(1)?,
                cnpj: row.get(2)?,
                razao_social: row.get(3)?,
                endereco: row.get(4)?,
                telefone: row.get(5)?,
                responsavel_admin: row.get(6)?,
                crm_responsavel: row.get(7)?,
            })
        },
    )
    .ok()
}

#[tauri::command]
pub fn save_clinica_dados(dados: ClinicaDados, db: State<DbState>) -> Result<(), String> {
    let conn = db.0.lock().unwrap();
    let existing_id: Option<i64> = conn
        .query_row("SELECT id FROM clinica_dados LIMIT 1", [], |row| row.get(0))
        .ok();

    let result = if let Some(id) = existing_id {
        conn.execute(
            "UPDATE clinica_dados SET nome=?, cnpj=?, razao_social=?, endereco=?, telefone=?, responsavel_admin=?, crm_responsavel=? WHERE id=?",
            rusqlite::params![
                dados.nome, dados.cnpj, dados.razao_social, dados.endereco,
                dados.telefone, dados.responsavel_admin, dados.crm_responsavel, id
            ],
        )
    } else {
        conn.execute(
            "INSERT INTO clinica_dados (nome, cnpj, razao_social, endereco, telefone, responsavel_admin, crm_responsavel) VALUES (?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                dados.nome, dados.cnpj, dados.razao_social, dados.endereco,
                dados.telefone, dados.responsavel_admin, dados.crm_responsavel
            ],
        )
    };
    result.map(|_| ()).map_err(|e| e.to_string())
}
