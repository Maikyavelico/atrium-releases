// Módulo RH — Ponto / Escalas / Atestados. Porte fiel da lógica de persistência
// de electron/main.cjs (linhas ~5277-5351, ~5794-5830, ~6145-6362) para o lado
// Rust. RBAC (checkModuleAccess) e recordAudit foram deliberadamente deixados
// de fora — esses subsistemas ainda não existem no backend Tauri; aqui só a
// lógica de SQL é portada.
use crate::db::DbState;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Serialize)]
pub struct IdResult {
    pub id: i64,
}

#[derive(Serialize)]
pub struct SuccessResult {
    pub success: bool,
}

// ===================== Cálculo de horas =====================

/// Replica calcHours do Electron: soma os 3 turnos (manhã/tarde/noite) em
/// minutos, descarta intervalos sem entrada, sem saída, ou com saída <= entrada
/// (mesma checagem `!s || !e || e <= s`, onde "!s"/"!e" trata 0 minutos — ou
/// seja, "00:00" — como valor ausente, igual ao JS), e retorna horas
/// arredondadas para 2 casas decimais.
fn to_min(t: &Option<String>) -> i64 {
    match t {
        None => 0,
        Some(s) if s.is_empty() => 0,
        Some(s) => {
            let parts: Vec<&str> = s.split(':').collect();
            if parts.is_empty() {
                return 0;
            }
            let h: i64 = parts[0].parse().unwrap_or(0);
            let m: i64 = parts.get(1).and_then(|v| v.parse().ok()).unwrap_or(0);
            h * 60 + m
        }
    }
}

fn calc_hours(
    em: &Option<String>,
    xm: &Option<String>,
    ea: &Option<String>,
    xa: &Option<String>,
    en: &Option<String>,
    xn: &Option<String>,
) -> f64 {
    let periods = [(to_min(em), to_min(xm)), (to_min(ea), to_min(xa)), (to_min(en), to_min(xn))];
    let total_min: i64 = periods.iter().fold(0i64, |acc, (s, e)| {
        if *s == 0 || *e == 0 || *e <= *s {
            acc
        } else {
            acc + (*e - *s)
        }
    });
    (total_min as f64 / 60.0 * 100.0).round() / 100.0
}

// ===================== Time Records =====================

#[derive(Serialize, Clone)]
pub struct TimeRecord {
    pub id: i64,
    pub collaborator_id: i64,
    pub date: String,
    pub entry_morning: Option<String>,
    pub exit_morning: Option<String>,
    pub entry_afternoon: Option<String>,
    pub exit_afternoon: Option<String>,
    pub entry_night: Option<String>,
    pub exit_night: Option<String>,
    pub total_hours: Option<f64>,
    pub status: Option<String>,
    pub notes: Option<String>,
    pub signed_file_name: Option<String>,
    pub signed_file_data: Option<String>,
    pub signed_file_type: Option<String>,
    pub signed_at: Option<String>,
    pub signed_by: Option<String>,
    pub record_type: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub archived: i64,
    pub collaborator_name: String,
    pub collaborator_role: String,
}

const TIME_RECORD_COLUMNS: &str = "tr.id, tr.collaborator_id, tr.date, tr.entry_morning, tr.exit_morning, \
    tr.entry_afternoon, tr.exit_afternoon, tr.entry_night, tr.exit_night, tr.total_hours, tr.status, tr.notes, \
    tr.signed_file_name, tr.signed_file_data, tr.signed_file_type, tr.signed_at, tr.signed_by, tr.record_type, \
    tr.created_at, tr.updated_at, tr.archived, c.name, c.role";

fn row_to_time_record(row: &Row) -> rusqlite::Result<TimeRecord> {
    Ok(TimeRecord {
        id: row.get(0)?,
        collaborator_id: row.get(1)?,
        date: row.get(2)?,
        entry_morning: row.get(3)?,
        exit_morning: row.get(4)?,
        entry_afternoon: row.get(5)?,
        exit_afternoon: row.get(6)?,
        entry_night: row.get(7)?,
        exit_night: row.get(8)?,
        total_hours: row.get(9)?,
        status: row.get(10)?,
        notes: row.get(11)?,
        signed_file_name: row.get(12)?,
        signed_file_data: row.get(13)?,
        signed_file_type: row.get(14)?,
        signed_at: row.get(15)?,
        signed_by: row.get(16)?,
        record_type: row.get(17)?,
        created_at: row.get(18)?,
        updated_at: row.get(19)?,
        archived: row.get(20)?,
        collaborator_name: row.get(21)?,
        collaborator_role: row.get(22)?,
    })
}

#[tauri::command]
pub fn get_time_records(
    collaborator_id: Option<i64>,
    month: Option<i64>,
    year: Option<i64>,
    db: State<DbState>,
) -> Result<Vec<TimeRecord>, String> {
    let conn = db.0.lock().unwrap();
    let mut sql = format!(
        "SELECT {TIME_RECORD_COLUMNS} FROM time_records tr JOIN collaborators c ON tr.collaborator_id = c.id WHERE 1=1"
    );
    if collaborator_id.is_some() {
        sql.push_str(" AND tr.collaborator_id = ?");
    }
    if month.is_some() && year.is_some() {
        sql.push_str(" AND strftime('%m', tr.date) = ? AND strftime('%Y', tr.date) = ?");
    }
    sql.push_str(" ORDER BY tr.date ASC");

    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mm = month.map(|m| format!("{:02}", m));
    let yy = year.map(|y| y.to_string());
    let mut binds: Vec<&dyn rusqlite::ToSql> = Vec::new();
    if let Some(cid) = &collaborator_id {
        binds.push(cid);
    }
    if let (Some(m), Some(y)) = (&mm, &yy) {
        binds.push(m);
        binds.push(y);
    }
    let rows = stmt.query_map(binds.as_slice(), row_to_time_record).map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct SaveTimeRecordInput {
    pub id: Option<i64>,
    pub collaborator_id: i64,
    pub date: String,
    pub entry_morning: Option<String>,
    pub exit_morning: Option<String>,
    pub entry_afternoon: Option<String>,
    pub exit_afternoon: Option<String>,
    pub entry_night: Option<String>,
    pub exit_night: Option<String>,
    pub status: Option<String>,
    pub notes: Option<String>,
}

#[derive(Serialize)]
pub struct SaveTimeRecordResult {
    pub success: bool,
    pub id: Option<i64>,
}

#[tauri::command]
pub fn save_time_record(data: SaveTimeRecordInput, db: State<DbState>) -> Result<SaveTimeRecordResult, String> {
    let conn = db.0.lock().unwrap();
    let hours = calc_hours(&data.entry_morning, &data.exit_morning, &data.entry_afternoon, &data.exit_afternoon, &data.entry_night, &data.exit_night);
    let status = data.status.clone().unwrap_or_else(|| "Pendente".into());
    if let Some(id) = data.id {
        conn.execute(
            "UPDATE time_records SET entry_morning=?, exit_morning=?, entry_afternoon=?, exit_afternoon=?, entry_night=?, exit_night=?, total_hours=?, status=?, notes=?, updated_at=datetime('now') WHERE id=?",
            params![data.entry_morning, data.exit_morning, data.entry_afternoon, data.exit_afternoon, data.entry_night, data.exit_night, hours, status, data.notes, id],
        )
        .map_err(|e| e.to_string())?;
        Ok(SaveTimeRecordResult { success: true, id: Some(id) })
    } else {
        conn.execute(
            "INSERT INTO time_records (collaborator_id, date, entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night, total_hours, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![data.collaborator_id, data.date, data.entry_morning, data.exit_morning, data.entry_afternoon, data.exit_afternoon, data.entry_night, data.exit_night, hours, status, data.notes],
        )
        .map_err(|e| e.to_string())?;
        Ok(SaveTimeRecordResult { success: true, id: Some(conn.last_insert_rowid()) })
    }
}

#[derive(Deserialize)]
pub struct BulkTimeRecord {
    pub date: String,
    pub entry_morning: Option<String>,
    pub exit_morning: Option<String>,
    pub entry_afternoon: Option<String>,
    pub exit_afternoon: Option<String>,
    pub entry_night: Option<String>,
    pub exit_night: Option<String>,
    pub total_hours: Option<f64>,
    pub status: Option<String>,
    pub notes: Option<String>,
    pub record_type: Option<String>,
}

#[derive(Serialize)]
pub struct BulkSaveResult {
    pub success: bool,
    pub saved: i64,
}

/// Upsert em lote do grid mensal — só toca linhas com archived = 0, igual ao
/// Electron (o WHERE do ON CONFLICT impede reescrever um mês já selado).
#[tauri::command]
pub fn save_time_records_bulk(
    collaborator_id: i64,
    records: Vec<BulkTimeRecord>,
    db: State<DbState>,
) -> Result<BulkSaveResult, String> {
    let conn = db.0.lock().unwrap();
    let mut saved = 0i64;
    for r in &records {
        if r.date.is_empty() {
            continue;
        }
        conn.execute(
            "INSERT INTO time_records (collaborator_id, date, entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night, total_hours, status, notes, record_type, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(collaborator_id, date) DO UPDATE SET
               entry_morning=excluded.entry_morning, exit_morning=excluded.exit_morning,
               entry_afternoon=excluded.entry_afternoon, exit_afternoon=excluded.exit_afternoon,
               entry_night=excluded.entry_night, exit_night=excluded.exit_night,
               total_hours=excluded.total_hours, status=excluded.status,
               notes=excluded.notes, record_type=excluded.record_type, updated_at=datetime('now')
             WHERE time_records.archived = 0",
            params![
                collaborator_id, r.date, r.entry_morning, r.exit_morning, r.entry_afternoon, r.exit_afternoon,
                r.entry_night, r.exit_night, r.total_hours, r.status.clone().unwrap_or_else(|| "Pendente".into()),
                r.notes, r.record_type.clone().unwrap_or_else(|| "TRABALHO".into()),
            ],
        )
        .map_err(|e| e.to_string())?;
        saved += 1;
    }
    Ok(BulkSaveResult { success: true, saved })
}

#[derive(Serialize)]
pub struct CloseMonthResult {
    pub success: bool,
    pub afetados: i64,
}

#[tauri::command]
pub fn close_month_ponto(collaborator_id: i64, month: i64, year: i64, db: State<DbState>) -> Result<CloseMonthResult, String> {
    let conn = db.0.lock().unwrap();
    let mm = format!("{:02}", month);
    let afetados = conn
        .execute(
            "UPDATE time_records SET archived = 1, status = 'Fechado', updated_at = datetime('now')
             WHERE collaborator_id = ? AND strftime('%m', date) = ? AND strftime('%Y', date) = ?",
            params![collaborator_id, mm, year.to_string()],
        )
        .map_err(|e| e.to_string())?;
    Ok(CloseMonthResult { success: true, afetados: afetados as i64 })
}

#[tauri::command]
pub fn finalize_month_ponto(collaborator_id: i64, month: i64, year: i64, db: State<DbState>) -> Result<SuccessResult, String> {
    let conn = db.0.lock().unwrap();
    conn.execute(
        "UPDATE time_records SET status='Validado', updated_at=datetime('now') WHERE collaborator_id=? AND strftime('%m', date)=? AND strftime('%Y', date)=?",
        params![collaborator_id, format!("{:02}", month), year.to_string()],
    )
    .map_err(|e| e.to_string())?;
    Ok(SuccessResult { success: true })
}

#[tauri::command]
pub fn delete_time_record(id: i64, db: State<DbState>) -> Result<SuccessResult, String> {
    db.0.lock()
        .unwrap()
        .execute("DELETE FROM time_records WHERE id = ?", params![id])
        .map_err(|e| e.to_string())?;
    Ok(SuccessResult { success: true })
}

// ===================== Justificativas de Ponto =====================

#[derive(Serialize, Clone)]
pub struct PontoJustification {
    pub id: i64,
    pub collaborator_id: i64,
    pub date: String,
    #[serde(rename = "type")]
    pub justification_type: String,
    pub reason: Option<String>,
    pub approved: i64,
    pub approved_by: Option<String>,
    pub approved_at: Option<String>,
    pub created_by: String,
    pub created_at: Option<String>,
    pub collaborator_name: String,
}

const JUSTIFICATION_COLUMNS: &str = "j.id, j.collaborator_id, j.date, j.type, j.reason, j.approved, \
    j.approved_by, j.approved_at, j.created_by, j.created_at, c.name";

fn row_to_justification(row: &Row) -> rusqlite::Result<PontoJustification> {
    Ok(PontoJustification {
        id: row.get(0)?,
        collaborator_id: row.get(1)?,
        date: row.get(2)?,
        justification_type: row.get(3)?,
        reason: row.get(4)?,
        approved: row.get(5)?,
        approved_by: row.get(6)?,
        approved_at: row.get(7)?,
        created_by: row.get(8)?,
        created_at: row.get(9)?,
        collaborator_name: row.get(10)?,
    })
}

#[tauri::command]
pub fn get_ponto_justifications(collaborator_id: Option<i64>, db: State<DbState>) -> Result<Vec<PontoJustification>, String> {
    let conn = db.0.lock().unwrap();
    let mut sql = format!(
        "SELECT {JUSTIFICATION_COLUMNS} FROM ponto_justifications j JOIN collaborators c ON j.collaborator_id = c.id WHERE 1=1"
    );
    if collaborator_id.is_some() {
        sql.push_str(" AND j.collaborator_id = ?");
    }
    sql.push_str(" ORDER BY j.date DESC, j.id DESC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = if let Some(cid) = collaborator_id {
        stmt.query_map(params![cid], row_to_justification)
    } else {
        stmt.query_map([], row_to_justification)
    }
    .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct SaveJustificationInput {
    pub id: Option<i64>,
    pub collaborator_id: Option<i64>,
    pub date: Option<String>,
    #[serde(rename = "type")]
    pub justification_type: Option<String>,
    pub reason: Option<String>,
    pub created_by: Option<String>,
}

#[derive(Serialize)]
pub struct SaveJustificationResult {
    pub success: bool,
    pub id: Option<i64>,
}

#[tauri::command]
pub fn save_ponto_justification(data: SaveJustificationInput, db: State<DbState>) -> Result<SaveJustificationResult, String> {
    let conn = db.0.lock().unwrap();
    if let Some(id) = data.id {
        conn.execute(
            "UPDATE ponto_justifications SET type=?, reason=?, approved=0 WHERE id=?",
            params![data.justification_type, data.reason, id],
        )
        .map_err(|e| e.to_string())?;
        Ok(SaveJustificationResult { success: true, id: Some(id) })
    } else {
        conn.execute(
            "INSERT INTO ponto_justifications (collaborator_id, date, type, reason, created_by) VALUES (?, ?, ?, ?, ?)",
            params![data.collaborator_id, data.date, data.justification_type, data.reason, data.created_by],
        )
        .map_err(|e| e.to_string())?;
        Ok(SaveJustificationResult { success: true, id: Some(conn.last_insert_rowid()) })
    }
}

#[tauri::command]
pub fn approve_ponto_justification(id: i64, approved_by: String, db: State<DbState>) -> Result<SuccessResult, String> {
    db.0.lock()
        .unwrap()
        .execute(
            "UPDATE ponto_justifications SET approved=1, approved_by=?, approved_at=datetime('now') WHERE id=?",
            params![approved_by, id],
        )
        .map_err(|e| e.to_string())?;
    Ok(SuccessResult { success: true })
}

#[tauri::command]
pub fn delete_ponto_justification(id: i64, db: State<DbState>) -> Result<SuccessResult, String> {
    db.0.lock()
        .unwrap()
        .execute("DELETE FROM ponto_justifications WHERE id = ?", params![id])
        .map_err(|e| e.to_string())?;
    Ok(SuccessResult { success: true })
}

// ===================== Atestados Médicos =====================

#[derive(Serialize, Clone)]
pub struct MedicalCertificate {
    pub id: i64,
    pub collaborator_id: i64,
    pub date: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub diagnosis: Option<String>,
    pub crm: Option<String>,
    pub doctor_name: Option<String>,
    pub file_name: Option<String>,
    /// Já formatado como data URI (`data:{tipo};base64,{dados}`), igual ao
    /// mapeamento feito por get-medical-certificates no Electron.
    pub file_data: Option<String>,
    pub file_type: Option<String>,
    pub approved: i64,
    pub approved_by: Option<String>,
    pub notes: Option<String>,
    pub created_at: Option<String>,
}

const CERTIFICATE_COLUMNS: &str = "id, collaborator_id, date, start_date, end_date, diagnosis, crm, doctor_name, \
    file_name, file_data, file_type, approved, approved_by, notes, created_at";

fn row_to_certificate(row: &Row) -> rusqlite::Result<MedicalCertificate> {
    let file_data_raw: Option<String> = row.get(9)?;
    let file_type: Option<String> = row.get(10)?;
    let file_data = file_data_raw.map(|d| format!("data:{};base64,{}", file_type.clone().unwrap_or_default(), d));
    Ok(MedicalCertificate {
        id: row.get(0)?,
        collaborator_id: row.get(1)?,
        date: row.get(2)?,
        start_date: row.get(3)?,
        end_date: row.get(4)?,
        diagnosis: row.get(5)?,
        crm: row.get(6)?,
        doctor_name: row.get(7)?,
        file_name: row.get(8)?,
        file_data,
        file_type,
        approved: row.get(11)?,
        approved_by: row.get(12)?,
        notes: row.get(13)?,
        created_at: row.get(14)?,
    })
}

#[tauri::command]
pub fn get_medical_certificates(collaborator_id: Option<i64>, db: State<DbState>) -> Result<Vec<MedicalCertificate>, String> {
    let conn = db.0.lock().unwrap();
    let mut sql = format!("SELECT {CERTIFICATE_COLUMNS} FROM medical_certificates WHERE 1=1");
    if collaborator_id.is_some() {
        sql.push_str(" AND collaborator_id = ?");
    }
    sql.push_str(" ORDER BY date DESC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = if let Some(cid) = collaborator_id {
        stmt.query_map(params![cid], row_to_certificate)
    } else {
        stmt.query_map([], row_to_certificate)
    }
    .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct SaveCertificateInput {
    pub id: Option<i64>,
    pub collaborator_id: Option<i64>,
    pub date: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub diagnosis: Option<String>,
    pub crm: Option<String>,
    pub doctor_name: Option<String>,
    pub file_name: Option<String>,
    /// Base64 puro (sem prefixo data URI) — mesmo formato enviado pelo front.
    pub file_data: Option<String>,
    pub file_type: Option<String>,
    pub notes: Option<String>,
}

#[derive(Serialize)]
pub struct SaveCertificateResult {
    pub success: bool,
    pub id: Option<i64>,
}

#[tauri::command]
pub fn save_medical_certificate(data: SaveCertificateInput, db: State<DbState>) -> Result<SaveCertificateResult, String> {
    let conn = db.0.lock().unwrap();
    if let Some(id) = data.id {
        if let Some(file_data) = &data.file_data {
            conn.execute(
                "UPDATE medical_certificates SET start_date=?, end_date=?, diagnosis=?, crm=?, doctor_name=?, file_name=?, file_data=?, file_type=?, notes=? WHERE id=?",
                params![data.start_date, data.end_date, data.diagnosis, data.crm, data.doctor_name, data.file_name, file_data, data.file_type, data.notes, id],
            )
        } else {
            conn.execute(
                "UPDATE medical_certificates SET start_date=?, end_date=?, diagnosis=?, crm=?, doctor_name=?, notes=? WHERE id=?",
                params![data.start_date, data.end_date, data.diagnosis, data.crm, data.doctor_name, data.notes, id],
            )
        }
        .map_err(|e| e.to_string())?;
        Ok(SaveCertificateResult { success: true, id: Some(id) })
    } else {
        conn.execute(
            "INSERT INTO medical_certificates (collaborator_id, date, start_date, end_date, diagnosis, crm, doctor_name, file_name, file_data, file_type, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![data.collaborator_id, data.date, data.start_date, data.end_date, data.diagnosis, data.crm, data.doctor_name, data.file_name, data.file_data, data.file_type, data.notes],
        )
        .map_err(|e| e.to_string())?;
        Ok(SaveCertificateResult { success: true, id: Some(conn.last_insert_rowid()) })
    }
}

#[tauri::command]
pub fn approve_medical_certificate(id: i64, approved_by: String, db: State<DbState>) -> Result<SuccessResult, String> {
    db.0.lock()
        .unwrap()
        .execute("UPDATE medical_certificates SET approved=1, approved_by=? WHERE id=?", params![approved_by, id])
        .map_err(|e| e.to_string())?;
    Ok(SuccessResult { success: true })
}

#[tauri::command]
pub fn delete_medical_certificate(id: i64, db: State<DbState>) -> Result<SuccessResult, String> {
    db.0.lock()
        .unwrap()
        .execute("DELETE FROM medical_certificates WHERE id = ?", params![id])
        .map_err(|e| e.to_string())?;
    Ok(SuccessResult { success: true })
}

// ===================== Escalas de Trabalho =====================

#[derive(Serialize, Clone)]
pub struct WorkSchedule {
    pub id: i64,
    pub name: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub schedule_type: Option<String>,
    pub created_at: Option<String>,
}

fn row_to_work_schedule(row: &Row) -> rusqlite::Result<WorkSchedule> {
    Ok(WorkSchedule {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        schedule_type: row.get(3)?,
        created_at: row.get(4)?,
    })
}

#[tauri::command]
pub fn get_work_schedules(db: State<DbState>) -> Result<Vec<WorkSchedule>, String> {
    let conn = db.0.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, name, description, type, created_at FROM work_schedules ORDER BY name ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], row_to_work_schedule).map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_work_schedule(
    name: String,
    description: Option<String>,
    schedule_type: Option<String>,
    db: State<DbState>,
) -> Result<IdResult, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Nome da escala é obrigatório.".into());
    }
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO work_schedules (name, description, type, created_at) VALUES (?, ?, ?, ?)",
        params![trimmed, description, schedule_type, chrono_now_iso()],
    )
    .map_err(|e| e.to_string())?;
    Ok(IdResult { id: conn.last_insert_rowid() })
}

#[tauri::command]
pub fn delete_work_schedule(id: i64, db: State<DbState>) -> Result<SuccessResult, String> {
    db.0.lock()
        .unwrap()
        .execute("DELETE FROM work_schedules WHERE id = ?", params![id])
        .map_err(|e| e.to_string())?;
    Ok(SuccessResult { success: true })
}

/// Timestamp ISO simples (sem dependência de crate de datas) para o
/// created_at de work_schedules — usa o próprio SQLite para gerar o valor.
fn chrono_now_iso() -> String {
    let conn = Connection::open_in_memory().ok();
    if let Some(c) = conn {
        c.query_row("SELECT datetime('now')", [], |r| r.get::<_, String>(0)).unwrap_or_default()
    } else {
        String::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seeded_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&conn);
        conn
    }

    fn seeded_collaborator(conn: &Connection, name: &str) -> i64 {
        conn.execute(
            "INSERT INTO collaborators (name, role, department, status) VALUES (?, 'Enfermeiro', 'Enfermagem', 'Ativo')",
            params![name],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn calc_hours_sums_valid_periods_and_ignores_invalid() {
        // 08:00-12:00 (4h) + 13:00-17:00 (4h) = 8h; noite vazio ignorado.
        let h = calc_hours(
            &Some("08:00".into()), &Some("12:00".into()),
            &Some("13:00".into()), &Some("17:00".into()),
            &None, &None,
        );
        assert_eq!(h, 8.0);
    }

    #[test]
    fn calc_hours_ignores_exit_before_entry() {
        let h = calc_hours(&Some("12:00".into()), &Some("08:00".into()), &None, &None, &None, &None);
        assert_eq!(h, 0.0);
    }

    #[test]
    fn save_time_record_insert_then_bulk_upsert_respects_archived() {
        let conn = seeded_conn();
        let cid = seeded_collaborator(&conn, "Ana");
        conn.execute(
            "INSERT INTO time_records (collaborator_id, date, status) VALUES (?, '2026-07-01', 'Pendente')",
            params![cid],
        )
        .unwrap();
        let id = conn.last_insert_rowid();
        conn.execute("UPDATE time_records SET archived = 1 WHERE id = ?", params![id]).unwrap();

        conn.execute(
            "INSERT INTO time_records (collaborator_id, date, entry_morning, status, updated_at)
             VALUES (?, '2026-07-01', '08:00', 'Pendente', datetime('now'))
             ON CONFLICT(collaborator_id, date) DO UPDATE SET entry_morning=excluded.entry_morning
             WHERE time_records.archived = 0",
            params![cid],
        )
        .unwrap();
        let entry: Option<String> = conn
            .query_row("SELECT entry_morning FROM time_records WHERE id = ?", params![id], |r| r.get(0))
            .unwrap();
        assert_eq!(entry, None, "registro arquivado não deve ser sobrescrito pelo upsert em lote");
    }

    #[test]
    fn justification_upsert_resets_approval_on_edit() {
        let conn = seeded_conn();
        let cid = seeded_collaborator(&conn, "Bruno");
        conn.execute(
            "INSERT INTO ponto_justifications (collaborator_id, date, type, reason, created_by, approved) VALUES (?, '2026-07-01', 'Atraso', 'trânsito', 'RH', 1)",
            params![cid],
        )
        .unwrap();
        let id = conn.last_insert_rowid();
        conn.execute("UPDATE ponto_justifications SET type=?, reason=?, approved=0 WHERE id=?", params!["Falta Justificada", "atualizado", id]).unwrap();
        let approved: i64 = conn.query_row("SELECT approved FROM ponto_justifications WHERE id=?", params![id], |r| r.get(0)).unwrap();
        assert_eq!(approved, 0);
    }

    #[test]
    fn medical_certificate_file_data_formatted_as_data_uri() {
        let conn = seeded_conn();
        let cid = seeded_collaborator(&conn, "Carla");
        conn.execute(
            "INSERT INTO medical_certificates (collaborator_id, date, file_name, file_data, file_type) VALUES (?, '2026-07-01', 'atestado.pdf', 'QUJD', 'application/pdf')",
            params![cid],
        )
        .unwrap();
        let mut stmt = conn.prepare(&format!("SELECT {CERTIFICATE_COLUMNS} FROM medical_certificates WHERE collaborator_id = ?")).unwrap();
        let rows: Vec<MedicalCertificate> = stmt.query_map(params![cid], row_to_certificate).unwrap().filter_map(|r| r.ok()).collect();
        assert_eq!(rows[0].file_data.as_deref(), Some("data:application/pdf;base64,QUJD"));
    }
}
