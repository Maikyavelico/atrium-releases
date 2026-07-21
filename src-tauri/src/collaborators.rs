use crate::auth::SessionStore;
use crate::db::DbState;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

/// Matriz de Acesso por Setor — mesma fonte da verdade do Electron
/// (SETOR_MODULOS_MATRIX em main.cjs). Nunca confia em módulos vindos do
/// front; o backend recalcula a partir do Setor escolhido no cadastro.
fn compute_modulos_acesso(department: &str) -> Vec<String> {
    let modulos: &[&str] = match department {
        "Diretor/Admin" => &["ACESSO_TOTAL"],
        "Financeiro" => &["INICIO", "FINANCEIRO", "RH", "ARQUIVO_PERMANENTE"],
        "Administrativo" => &["INICIO", "ADMINISTRATIVO", "MATRICIAMENTO", "ARQUIVO_PERMANENTE"],
        "Médico" => &["INICIO", "MEDICO", "ENFERMAGEM", "MATRICIAMENTO", "PTS", "ARQUIVO_PERMANENTE"],
        "Enfermagem" => &["INICIO", "ENFERMAGEM", "MATRICIAMENTO", "PTS", "ARQUIVO_PERMANENTE"],
        "Psicologia" => &["INICIO", "PSICOLOGIA", "MATRICIAMENTO", "PTS", "ARQUIVO_PERMANENTE"],
        "Serviço Social" => &["INICIO", "SERVICO_SOCIAL", "MATRICIAMENTO", "PTS", "ARQUIVO_PERMANENTE"],
        "Farmácia" => &["INICIO", "FARMACIA", "MATRICIAMENTO", "PTS", "ARQUIVO_PERMANENTE"],
        "Nutrição" => &["INICIO", "NUTRICAO", "MATRICIAMENTO", "PTS", "ARQUIVO_PERMANENTE"],
        "Monitoria" => &["INICIO", "MONITORIA", "MATRICIAMENTO", "PTS", "ARQUIVO_PERMANENTE"],
        _ => &["INICIO"],
    };
    modulos.iter().map(|s| s.to_string()).collect()
}

/// Gate de RBAC no backend, equivalente a checkModuleAccess do Electron:
/// Diretor sempre passa; senão exige ACESSO_TOTAL ou o módulo pedido na
/// lista de módulos da sessão. Token inválido/expirado é tratado como
/// "sessão expirada" (mesma mensagem do Electron).
fn check_module_access(sessions: &SessionStore, token: &str, modulo: &str) -> Result<(), String> {
    let session = sessions
        .get(token)
        .ok_or_else(|| "Sessão expirada. Faça login novamente.".to_string())?;
    if session.role == "Diretor" {
        return Ok(());
    }
    if session
        .modulos_acesso
        .iter()
        .any(|m| m == "ACESSO_TOTAL" || m == modulo)
    {
        return Ok(());
    }
    Err(format!(
        "Acesso negado: seu perfil não tem permissão para o módulo {modulo}."
    ))
}

/// Converte valor monetário BR ("R$ 1.234,56", "1234,56", 1234.56) → f64.
/// Aceita tanto string quanto número, pois o front pode mandar qualquer um
/// dos dois dependendo do campo de origem (equivalente a parseMoney do Electron).
fn parse_money(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(0.0),
        Value::String(s) => {
            let cleaned: String = s
                .chars()
                .filter(|c| c.is_ascii_digit() || *c == ',' || *c == '.' || *c == '-')
                .collect();
            let normalized = cleaned.replace('.', "").replace(',', ".");
            normalized.parse::<f64>().unwrap_or(0.0)
        }
        _ => 0.0,
    }
}

fn opt_str(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::String(_) => None,
        Value::Null => None,
        other => Some(other.to_string()),
    }
}

#[derive(Deserialize, Default)]
pub struct CollaboratorInput {
    pub id: Option<i64>,
    pub name: String,
    pub role: String,
    pub department: String,
    pub status: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    #[serde(default)]
    pub form_data: Value,
    pub plain_password: Option<String>,
    pub photo_base64: Option<String>,
    #[serde(default)]
    pub contract_type: Value,
    #[serde(default)]
    pub base_salary: Value,
    #[serde(default)]
    pub admission_date: Value,
    #[serde(default)]
    pub transport_allowance: Value,
    #[serde(default)]
    pub unhealthiness_bonus: Value,
    #[serde(default)]
    pub night_shift_bonus: Value,
    #[serde(default)]
    pub fixed_bonus: Value,
    #[serde(default)]
    pub bank_code: Value,
    #[serde(default)]
    pub agency: Value,
    #[serde(default)]
    pub account_number: Value,
    #[serde(default)]
    pub account_type: Value,
    #[serde(default)]
    pub pix_key: Value,
}

impl CollaboratorInput {
    fn system_login(&self) -> Option<String> {
        self.form_data
            .get("systemLogin")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    }
}

#[derive(Serialize)]
pub struct Collaborator {
    pub id: i64,
    pub name: String,
    pub role: String,
    pub department: Option<String>,
    pub status: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub contract_type: Option<String>,
    pub base_salary: f64,
    pub admission_date: Option<String>,
    pub transport_allowance: f64,
    pub unhealthiness_bonus: f64,
    pub night_shift_bonus: f64,
    pub fixed_bonus: f64,
    pub bank_code: Option<String>,
    pub agency: Option<String>,
    pub account_number: Option<String>,
    pub account_type: Option<String>,
    pub pix_key: Option<String>,
    pub photo_base64: Option<String>,
    #[serde(rename = "formData")]
    pub form_data: Value,
    #[serde(rename = "hasLogin")]
    pub has_login: bool,
    #[serde(rename = "modulosAcesso")]
    pub modulos_acesso: Vec<String>,
    #[serde(rename = "hasArquivoPin")]
    pub has_arquivo_pin: bool,
}

const SELECT_COLUMNS: &str = "id, name, role, department, status, phone, email, contract_type, \
    base_salary, admission_date, transport_allowance, unhealthiness_bonus, night_shift_bonus, \
    fixed_bonus, bank_code, agency, account_number, account_type, pix_key, photo_base64, \
    form_data, password_hash, modulos_acesso, pin_arquivo";

fn row_to_collaborator(row: &Row) -> rusqlite::Result<Collaborator> {
    let form_data_raw: Option<String> = row.get(20)?;
    let modulos_raw: Option<String> = row.get(22)?;
    let password_hash: Option<String> = row.get(21)?;
    let pin_arquivo: Option<String> = row.get(23)?;
    Ok(Collaborator {
        id: row.get(0)?,
        name: row.get(1)?,
        role: row.get(2)?,
        department: row.get(3)?,
        status: row.get(4)?,
        phone: row.get(5)?,
        email: row.get(6)?,
        contract_type: row.get(7)?,
        base_salary: row.get::<_, Option<f64>>(8)?.unwrap_or(0.0),
        admission_date: row.get(9)?,
        transport_allowance: row.get::<_, Option<f64>>(10)?.unwrap_or(0.0),
        unhealthiness_bonus: row.get::<_, Option<f64>>(11)?.unwrap_or(0.0),
        night_shift_bonus: row.get::<_, Option<f64>>(12)?.unwrap_or(0.0),
        fixed_bonus: row.get::<_, Option<f64>>(13)?.unwrap_or(0.0),
        bank_code: row.get(14)?,
        agency: row.get(15)?,
        account_number: row.get(16)?,
        account_type: row.get(17)?,
        pix_key: row.get(18)?,
        photo_base64: row.get(19)?,
        form_data: form_data_raw
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or(Value::Object(Default::default())),
        has_login: password_hash.is_some(),
        modulos_acesso: modulos_raw
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default(),
        has_arquivo_pin: pin_arquivo.is_some(),
    })
}

fn list(conn: &Connection) -> rusqlite::Result<Vec<Collaborator>> {
    let sql = format!("SELECT {SELECT_COLUMNS} FROM collaborators ORDER BY id ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], row_to_collaborator)?;
    rows.collect()
}

/// PIN de 4 dígitos do Arquivo Permanente, único na tabela — gerado só na
/// criação das credenciais, nunca reexibido depois (equivalente a
/// generateUniqueArchivePin do Electron).
fn generate_unique_pin(conn: &Connection) -> rusqlite::Result<String> {
    loop {
        let candidate = format!("{:04}", rand::random::<u16>() % 10000);
        let exists: Option<i64> = conn
            .query_row(
                "SELECT id FROM collaborators WHERE pin_arquivo = ?",
                params![candidate],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Ok(candidate);
        }
    }
}

fn login_in_use(conn: &Connection, login: &str, exclude_id: Option<i64>) -> rusqlite::Result<bool> {
    let sql = "SELECT id FROM collaborators WHERE json_extract(form_data, '$.systemLogin') = ?";
    let mut stmt = conn.prepare(sql)?;
    let ids: Vec<i64> = stmt
        .query_map(params![login], |r| r.get::<_, i64>(0))?
        .filter_map(|r| r.ok())
        .collect();
    Ok(ids.into_iter().any(|id| Some(id) != exclude_id))
}

pub struct SaveResult {
    pub id: i64,
    pub pin_arquivo: Option<String>,
}

impl Serialize for SaveResult {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        use serde::ser::SerializeStruct;
        let mut s = serializer.serialize_struct("SaveResult", 2)?;
        s.serialize_field("id", &self.id)?;
        s.serialize_field("pin_arquivo", &self.pin_arquivo)?;
        s.end()
    }
}

fn insert(conn: &Connection, input: &CollaboratorInput, hashed_password: Option<String>) -> rusqlite::Result<SaveResult> {
    let login = input.system_login();
    let modulos_json = login
        .as_ref()
        .map(|_| serde_json::to_string(&compute_modulos_acesso(&input.department)).unwrap());
    let pin = if login.is_some() {
        Some(generate_unique_pin(conn)?)
    } else {
        None
    };
    let form_json = serde_json::to_string(&input.form_data).unwrap_or_else(|_| "{}".into());

    conn.execute(
        "INSERT INTO collaborators
            (name, role, department, status, phone, email, form_data, password_hash,
             contract_type, base_salary, admission_date, transport_allowance,
             unhealthiness_bonus, night_shift_bonus, fixed_bonus,
             bank_code, agency, account_number, account_type, pix_key, photo_base64,
             modulos_acesso, pin_arquivo)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        params![
            input.name,
            input.role,
            input.department,
            input.status,
            input.phone,
            input.email,
            form_json,
            hashed_password,
            opt_str(&input.contract_type),
            parse_money(&input.base_salary),
            opt_str(&input.admission_date),
            parse_money(&input.transport_allowance),
            parse_money(&input.unhealthiness_bonus),
            parse_money(&input.night_shift_bonus),
            parse_money(&input.fixed_bonus),
            opt_str(&input.bank_code),
            opt_str(&input.agency),
            opt_str(&input.account_number),
            opt_str(&input.account_type),
            opt_str(&input.pix_key),
            input.photo_base64,
            modulos_json,
            pin,
        ],
    )?;
    Ok(SaveResult {
        id: conn.last_insert_rowid(),
        pin_arquivo: pin,
    })
}

fn update(conn: &Connection, input: &CollaboratorInput, hashed_password: Option<&str>) -> rusqlite::Result<SaveResult> {
    let id = input.id.expect("update_collaborator requer id");
    let login = input.system_login();

    let existing_pin: Option<String> = conn
        .query_row(
            "SELECT pin_arquivo FROM collaborators WHERE id = ?",
            params![id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    // Só gera PIN novo se o colaborador está ganhando acesso agora e ainda não
    // tinha um — nunca gera de novo por cima de um PIN já entregue.
    let pin = if login.is_some() && existing_pin.is_none() {
        Some(generate_unique_pin(conn)?)
    } else {
        existing_pin
    };
    let modulos_json = serde_json::to_string(&if login.is_some() {
        compute_modulos_acesso(&input.department)
    } else {
        Vec::new()
    })
    .unwrap();
    let form_json = serde_json::to_string(&input.form_data).unwrap_or_else(|_| "{}".into());

    let pay_cols = "contract_type=?, base_salary=?, admission_date=?, transport_allowance=?, \
        unhealthiness_bonus=?, night_shift_bonus=?, fixed_bonus=?, bank_code=?, agency=?, \
        account_number=?, account_type=?, pix_key=?, photo_base64=?, modulos_acesso=?, pin_arquivo=?";

    if let Some(hash) = hashed_password {
        conn.execute(
            &format!(
                "UPDATE collaborators SET name=?, role=?, department=?, status=?, phone=?, email=?, \
                 form_data=?, {pay_cols}, password_hash=? WHERE id=?"
            ),
            params![
                input.name, input.role, input.department, input.status, input.phone, input.email,
                form_json, opt_str(&input.contract_type), parse_money(&input.base_salary),
                opt_str(&input.admission_date), parse_money(&input.transport_allowance),
                parse_money(&input.unhealthiness_bonus), parse_money(&input.night_shift_bonus),
                parse_money(&input.fixed_bonus), opt_str(&input.bank_code), opt_str(&input.agency),
                opt_str(&input.account_number), opt_str(&input.account_type), opt_str(&input.pix_key),
                input.photo_base64, modulos_json, pin, hash, id,
            ],
        )?;
    } else {
        conn.execute(
            &format!(
                "UPDATE collaborators SET name=?, role=?, department=?, status=?, phone=?, email=?, \
                 form_data=?, {pay_cols} WHERE id=?"
            ),
            params![
                input.name, input.role, input.department, input.status, input.phone, input.email,
                form_json, opt_str(&input.contract_type), parse_money(&input.base_salary),
                opt_str(&input.admission_date), parse_money(&input.transport_allowance),
                parse_money(&input.unhealthiness_bonus), parse_money(&input.night_shift_bonus),
                parse_money(&input.fixed_bonus), opt_str(&input.bank_code), opt_str(&input.agency),
                opt_str(&input.account_number), opt_str(&input.account_type), opt_str(&input.pix_key),
                input.photo_base64, modulos_json, pin, id,
            ],
        )?;
    }
    Ok(SaveResult { id, pin_arquivo: pin })
}

// --- Comandos Tauri ---

#[tauri::command]
pub fn get_collaborators(db: State<DbState>) -> Result<Vec<Collaborator>, String> {
    list(&db.0.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_collaborator(
    input: CollaboratorInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<SaveResult, String> {
    check_module_access(&sessions, &token, "RH")?;
    let conn = db.0.lock().unwrap();

    if let Some(login) = input.system_login() {
        if login_in_use(&conn, &login, None).map_err(|e| e.to_string())? {
            return Err(format!("Login \"{login}\" já está em uso"));
        }
    }
    let hashed = input.plain_password.as_deref().map(crate::auth::hash_password);
    insert(&conn, &input, hashed).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_collaborator(
    input: CollaboratorInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<SaveResult, String> {
    check_module_access(&sessions, &token, "RH")?;
    if input.id.is_none() {
        return Err("update_collaborator requer id".into());
    }
    let conn = db.0.lock().unwrap();

    if let Some(login) = input.system_login() {
        if login_in_use(&conn, &login, input.id).map_err(|e| e.to_string())? {
            return Err(format!("Login \"{login}\" já está em uso por outro colaborador"));
        }
    }
    let hashed = input.plain_password.as_deref().map(crate::auth::hash_password);
    update(&conn, &input, hashed.as_deref()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::Session;

    fn seeded_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&conn);
        conn
    }

    fn sample_input(name: &str, department: &str) -> CollaboratorInput {
        CollaboratorInput {
            name: name.into(),
            role: "Enfermeiro".into(),
            department: department.into(),
            status: "Ativo".into(),
            phone: Some("11999990000".into()),
            email: Some("teste@example.com".into()),
            form_data: serde_json::json!({}),
            ..Default::default()
        }
    }

    #[test]
    fn insert_then_list_returns_collaborator() {
        let conn = seeded_conn();
        let res = insert(&conn, &sample_input("João", "Enfermagem"), None).unwrap();
        let all = list(&conn).unwrap();
        // seed_admin não roda aqui (só init_schema), então só o novo colaborador existe
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, res.id);
        assert_eq!(all[0].name, "João");
        assert!(!all[0].has_login);
        assert!(!all[0].has_arquivo_pin);
    }

    #[test]
    fn insert_with_login_generates_pin_and_modulos() {
        let conn = seeded_conn();
        let mut input = sample_input("Maria", "Financeiro");
        input.form_data = serde_json::json!({ "systemLogin": "maria" });
        let hashed = crate::auth::hash_password("Senha@123");
        let res = insert(&conn, &input, Some(hashed)).unwrap();
        assert!(res.pin_arquivo.is_some());
        let saved = list(&conn).unwrap().into_iter().find(|c| c.id == res.id).unwrap();
        assert!(saved.has_login);
        assert!(saved.has_arquivo_pin);
        assert_eq!(saved.modulos_acesso, vec!["INICIO", "FINANCEIRO", "RH", "ARQUIVO_PERMANENTE"]);
    }

    #[test]
    fn update_preserves_existing_pin() {
        let conn = seeded_conn();
        let mut input = sample_input("Carlos", "Médico");
        input.form_data = serde_json::json!({ "systemLogin": "carlos" });
        let res = insert(&conn, &input, Some(crate::auth::hash_password("Senha@123"))).unwrap();
        let first_pin = res.pin_arquivo.clone();

        let mut edit = sample_input("Carlos Editado", "Médico");
        edit.id = Some(res.id);
        edit.form_data = serde_json::json!({ "systemLogin": "carlos" });
        let res2 = update(&conn, &edit, None).unwrap();
        assert_eq!(res2.pin_arquivo, first_pin);
        let saved = list(&conn).unwrap().into_iter().find(|c| c.id == res.id).unwrap();
        assert_eq!(saved.name, "Carlos Editado");
    }

    #[test]
    fn login_in_use_detects_duplicate() {
        let conn = seeded_conn();
        let mut a = sample_input("A", "Financeiro");
        a.form_data = serde_json::json!({ "systemLogin": "dup" });
        insert(&conn, &a, None).unwrap();
        assert!(login_in_use(&conn, "dup", None).unwrap());
        assert!(!login_in_use(&conn, "outro", None).unwrap());
    }

    #[test]
    fn check_module_access_denies_without_permission() {
        let sessions = SessionStore::new();
        let token = sessions.insert(Session {
            token: "tok".into(),
            id: 1,
            name: "Fulano".into(),
            role: "Enfermagem".into(),
            department: Some("Enfermagem".into()),
            gender: "Não Informado".into(),
            council: "".into(),
            modulos_acesso: vec!["INICIO".into(), "ENFERMAGEM".into()],
            photo_base64: None,
            expires_at: 0,
        });
        assert!(check_module_access(&sessions, &token, "RH").is_err());
    }

    #[test]
    fn check_module_access_allows_diretor() {
        let sessions = SessionStore::new();
        let token = sessions.insert(Session {
            token: "tok2".into(),
            id: 2,
            name: "Diretora".into(),
            role: "Diretor".into(),
            department: Some("Diretoria".into()),
            gender: "Não Informado".into(),
            council: "".into(),
            modulos_acesso: vec![],
            photo_base64: None,
            expires_at: 0,
        });
        assert!(check_module_access(&sessions, &token, "RH").is_ok());
    }
}
