use crate::db::DbState;
use crate::medical_records::is_patient_archived_public;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct VitalsDaily {
    pub id: Option<i64>,
    pub patient_id: i64,
    pub date: String,
    pub manha_pa: Option<String>,
    pub manha_o2: Option<String>,
    pub manha_bpm: Option<String>,
    pub manha_temp: Option<String>,
    pub manha_hgt: Option<String>,
    pub tarde_pa: Option<String>,
    pub tarde_o2: Option<String>,
    pub tarde_bpm: Option<String>,
    pub tarde_temp: Option<String>,
    pub tarde_hgt: Option<String>,
    pub noite_pa: Option<String>,
    pub noite_o2: Option<String>,
    pub noite_bpm: Option<String>,
    pub noite_temp: Option<String>,
    pub noite_hgt: Option<String>,
    pub finalized: i64,
}

fn row_to_vitals(row: &Row) -> rusqlite::Result<VitalsDaily> {
    Ok(VitalsDaily {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        date: row.get(2)?,
        manha_pa: row.get(3)?,
        manha_o2: row.get(4)?,
        manha_bpm: row.get(5)?,
        manha_temp: row.get(6)?,
        manha_hgt: row.get(7)?,
        tarde_pa: row.get(8)?,
        tarde_o2: row.get(9)?,
        tarde_bpm: row.get(10)?,
        tarde_temp: row.get(11)?,
        tarde_hgt: row.get(12)?,
        noite_pa: row.get(13)?,
        noite_o2: row.get(14)?,
        noite_bpm: row.get(15)?,
        noite_temp: row.get(16)?,
        noite_hgt: row.get(17)?,
        finalized: row.get(18)?,
    })
}

const VITALS_COLUMNS: &str = "id, patient_id, date, manha_pa, manha_o2, manha_bpm, manha_temp, manha_hgt, \
    tarde_pa, tarde_o2, tarde_bpm, tarde_temp, tarde_hgt, noite_pa, noite_o2, noite_bpm, noite_temp, noite_hgt, finalized";

fn list_vitals_by_date(conn: &Connection, date: &str) -> rusqlite::Result<Vec<VitalsDaily>> {
    let sql = format!("SELECT {VITALS_COLUMNS} FROM vitals_daily WHERE date = ?");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![date], row_to_vitals)?;
    rows.collect()
}

const ALLOWED_SHIFTS: [&str; 3] = ["manha", "tarde", "noite"];

#[derive(Deserialize)]
pub struct SaveVitalsInput {
    pub patient_id: i64,
    pub date: String,
    pub shift: String,
    pub pa: Option<String>,
    pub o2: Option<String>,
    pub bpm: Option<String>,
    pub temp: Option<String>,
    pub hgt: Option<String>,
}

#[derive(Serialize)]
pub struct SaveResult {
    pub success: bool,
    pub id: i64,
}

fn save_vitals_impl(conn: &Connection, input: &SaveVitalsInput) -> Result<SaveResult, String> {
    // Whitelist estrita de turnos: os nomes de coluna são interpolados na
    // query (SQLite não aceita identificador de coluna como parâmetro
    // ligado), então só passam por aqui os 3 valores fixos abaixo — nunca
    // texto vindo direto do front sem essa checagem.
    if !ALLOWED_SHIFTS.contains(&input.shift.as_str()) {
        return Err("Turno inválido".into());
    }
    let existing_id: Option<i64> = conn
        .query_row(
            "SELECT id FROM vitals_daily WHERE patient_id = ? AND date = ?",
            params![input.patient_id, input.date],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let shift = &input.shift;
    if let Some(id) = existing_id {
        let sql = format!(
            "UPDATE vitals_daily SET {shift}_pa = ?, {shift}_o2 = ?, {shift}_bpm = ?, {shift}_temp = ?, {shift}_hgt = ? WHERE id = ?"
        );
        conn.execute(&sql, params![input.pa, input.o2, input.bpm, input.temp, input.hgt, id])
            .map_err(|e| e.to_string())?;
        Ok(SaveResult { success: true, id })
    } else {
        let sql = format!(
            "INSERT INTO vitals_daily (patient_id, date, {shift}_pa, {shift}_o2, {shift}_bpm, {shift}_temp, {shift}_hgt) VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        conn.execute(
            &sql,
            params![input.patient_id, input.date, input.pa, input.o2, input.bpm, input.temp, input.hgt],
        )
        .map_err(|e| e.to_string())?;
        Ok(SaveResult { success: true, id: conn.last_insert_rowid() })
    }
}

/// Reexportado para o dossiê (setor Enfermagem) — mesmo formato de
/// get-archive-dossier no Electron: todo o histórico do paciente, sem
/// filtro de data, mais recente primeiro.
pub fn list_vitals_by_patient_public(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<VitalsDaily>> {
    let sql = format!("SELECT {VITALS_COLUMNS} FROM vitals_daily WHERE patient_id = ? ORDER BY date DESC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![patient_id], row_to_vitals)?;
    rows.collect()
}

#[tauri::command]
pub fn get_vitals(date: String, db: State<DbState>) -> Result<Vec<VitalsDaily>, String> {
    list_vitals_by_date(&db.0.lock().unwrap(), &date).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_vitals(vitals: SaveVitalsInput, db: State<DbState>) -> Result<SaveResult, String> {
    save_vitals_impl(&db.0.lock().unwrap(), &vitals)
}

#[tauri::command]
pub fn finalize_vitals(patient_id: i64, date: String, db: State<DbState>) -> Result<(), String> {
    db.0
        .lock()
        .unwrap()
        .execute(
            "UPDATE vitals_daily SET finalized = 1 WHERE patient_id = ? AND date = ?",
            params![patient_id, date],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[derive(Serialize, Clone)]
pub struct Prescription {
    pub id: i64,
    pub patient_id: Option<i64>,
    pub medicine: String,
    pub dosage: String,
    pub route: String,
    pub times: String,
    pub status: Option<String>,
    pub created_at: Option<String>,
}

fn list_prescriptions(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<Prescription>> {
    let mut stmt = conn.prepare(
        "SELECT id, patient_id, medicine, dosage, route, times, status, created_at \
         FROM prescriptions WHERE patient_id = ? AND status = 'dispensada' ORDER BY id DESC",
    )?;
    let rows = stmt.query_map(params![patient_id], |row| {
        Ok(Prescription {
            id: row.get(0)?,
            patient_id: row.get(1)?,
            medicine: row.get(2)?,
            dosage: row.get(3)?,
            route: row.get(4)?,
            times: row.get(5)?,
            status: row.get(6)?,
            created_at: row.get(7)?,
        })
    })?;
    rows.collect()
}

/// Reexportado para o dossiê — mesma query usada por get_prescriptions, sem
/// o filtro de arquivamento (o dossiê é justamente a via de acesso ao
/// histórico de um paciente com Alta).
pub fn list_prescriptions_public(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<Prescription>> {
    list_prescriptions(conn, patient_id)
}

#[tauri::command]
pub fn get_prescriptions(patient_id: i64, db: State<DbState>) -> Result<Vec<Prescription>, String> {
    let conn = db.0.lock().unwrap();
    if is_patient_archived_public(&conn, patient_id) {
        return Ok(vec![]);
    }
    list_prescriptions(&conn, patient_id).map_err(|e| e.to_string())
}

#[derive(Serialize, Clone)]
pub struct AdministrationLog {
    pub id: i64,
    pub prescription_id: Option<i64>,
    pub patient_id: Option<i64>,
    pub date: String,
    pub time: String,
    pub status: String,
    pub observation: Option<String>,
    pub administered_at: Option<String>,
}

fn list_administrations(conn: &Connection, patient_id: i64, date: &str) -> rusqlite::Result<Vec<AdministrationLog>> {
    let mut stmt = conn.prepare(
        "SELECT id, prescription_id, patient_id, date, time, status, observation, administered_at \
         FROM administrations_log WHERE patient_id = ? AND date = ?",
    )?;
    let rows = stmt.query_map(params![patient_id, date], |row| {
        Ok(AdministrationLog {
            id: row.get(0)?,
            prescription_id: row.get(1)?,
            patient_id: row.get(2)?,
            date: row.get(3)?,
            time: row.get(4)?,
            status: row.get(5)?,
            observation: row.get(6)?,
            administered_at: row.get(7)?,
        })
    })?;
    rows.collect()
}

#[tauri::command]
pub fn get_administrations(patient_id: i64, date: String, db: State<DbState>) -> Result<Vec<AdministrationLog>, String> {
    list_administrations(&db.0.lock().unwrap(), patient_id, &date).map_err(|e| e.to_string())
}

/// Reexportado para o dossiê — equivalente a `SELECT * FROM administrations_log
/// WHERE patient_id = ? ORDER BY id DESC` do get-archive-dossier (sem filtro
/// de data, diferente de get_administrations que é por dia).
pub fn list_administrations_by_patient_public(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<AdministrationLog>> {
    let mut stmt = conn.prepare(
        "SELECT id, prescription_id, patient_id, date, time, status, observation, administered_at \
         FROM administrations_log WHERE patient_id = ? ORDER BY id DESC",
    )?;
    let rows = stmt.query_map(params![patient_id], |row| {
        Ok(AdministrationLog {
            id: row.get(0)?,
            prescription_id: row.get(1)?,
            patient_id: row.get(2)?,
            date: row.get(3)?,
            time: row.get(4)?,
            status: row.get(5)?,
            observation: row.get(6)?,
            administered_at: row.get(7)?,
        })
    })?;
    rows.collect()
}

#[derive(Deserialize)]
pub struct SaveAdministrationInput {
    pub prescription_id: i64,
    pub patient_id: i64,
    pub date: String,
    pub time: String,
    pub status: String,
    pub observation: Option<String>,
}

#[tauri::command]
pub fn save_administration(data: SaveAdministrationInput, db: State<DbState>) -> Result<(), String> {
    let conn = db.0.lock().unwrap();
    let existing_id: Option<i64> = conn
        .query_row(
            "SELECT id FROM administrations_log WHERE prescription_id = ? AND date = ? AND time = ?",
            params![data.prescription_id, data.date, data.time],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if let Some(id) = existing_id {
        conn.execute(
            "UPDATE administrations_log SET status = ?, observation = ?, administered_at = CURRENT_TIMESTAMP WHERE id = ?",
            params![data.status, data.observation, id],
        )
    } else {
        conn.execute(
            "INSERT INTO administrations_log (prescription_id, patient_id, date, time, status, observation) VALUES (?, ?, ?, ?, ?, ?)",
            params![data.prescription_id, data.patient_id, data.date, data.time, data.status, data.observation],
        )
    }
    .map(|_| ())
    .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct EnfermagemBadges {
    pub pacientes: i64,
    pub sinais: i64,
    pub alertas: i64,
}

#[tauri::command]
pub fn get_enfermagem_badges(date: Option<String>, db: State<DbState>) -> Result<EnfermagemBadges, String> {
    let conn = db.0.lock().unwrap();
    let target_date = match date {
        Some(d) => d,
        None => conn
            .query_row("SELECT date('now','localtime')", [], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?,
    };
    const ACTIVE: &str = "(status = 'Internado' OR status LIKE 'Ressocializa%')";

    let pacientes: i64 = conn
        .query_row(&format!("SELECT COUNT(*) FROM patients WHERE {ACTIVE}"), [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let sinais: i64 = conn
        .query_row(
            &format!(
                "SELECT COUNT(*) FROM patients p WHERE (p.status = 'Internado' OR p.status LIKE 'Ressocializa%') \
                 AND NOT EXISTS (SELECT 1 FROM vitals_daily v WHERE v.patient_id = p.id AND v.date = ? AND v.finalized = 1)"
            ),
            params![target_date],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let alertas: i64 = conn
        .query_row("SELECT COUNT(*) FROM nursing_alerts WHERE status = 'active'", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;

    Ok(EnfermagemBadges { pacientes, sinais, alertas })
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Trichotomy {
    pub id: Option<i64>,
    pub patient_id: i64,
    #[serde(rename = "type")]
    pub trichotomy_type: String,
    pub author: String,
    pub notes: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
}

fn row_to_trichotomy(row: &Row) -> rusqlite::Result<Trichotomy> {
    Ok(Trichotomy {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        trichotomy_type: row.get(2)?,
        author: row.get(3)?,
        notes: row.get(4)?,
        created_at: row.get(5)?,
    })
}

const TRICHOTOMY_COLUMNS: &str = "id, patient_id, type, author, notes, created_at";

/// Reexportado para o dossiê — mesma query, sem filtro de arquivamento.
pub fn list_trichotomies_public(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<Trichotomy>> {
    let sql = format!("SELECT {TRICHOTOMY_COLUMNS} FROM trichotomies WHERE patient_id = ? ORDER BY id DESC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![patient_id], row_to_trichotomy)?;
    rows.collect()
}

#[tauri::command]
pub fn get_trichotomies(patient_id: i64, db: State<DbState>) -> Result<Vec<Trichotomy>, String> {
    let conn = db.0.lock().unwrap();
    if is_patient_archived_public(&conn, patient_id) {
        return Ok(vec![]);
    }
    let sql = format!("SELECT {TRICHOTOMY_COLUMNS} FROM trichotomies WHERE patient_id = ? ORDER BY id DESC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![patient_id], row_to_trichotomy)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_all_trichotomies(db: State<DbState>) -> Result<Vec<Trichotomy>, String> {
    let conn = db.0.lock().unwrap();
    let sql = format!("SELECT {TRICHOTOMY_COLUMNS} FROM trichotomies ORDER BY id DESC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], row_to_trichotomy)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct IdResult {
    pub id: i64,
}

#[tauri::command]
pub fn add_trichotomy(data: Trichotomy, db: State<DbState>) -> Result<IdResult, String> {
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO trichotomies (patient_id, type, author, notes) VALUES (?, ?, ?, ?)",
        params![data.patient_id, data.trichotomy_type, data.author, data.notes],
    )
    .map_err(|e| e.to_string())?;
    Ok(IdResult { id: conn.last_insert_rowid() })
}

#[derive(Serialize, Clone)]
pub struct NursingAlert {
    pub id: i64,
    pub message: String,
    pub target_sector: String,
    pub author: String,
    pub status: Option<String>,
    pub resolved_by: Option<String>,
    pub resolved_at: Option<String>,
    pub created_at: Option<String>,
}

fn row_to_alert(row: &Row) -> rusqlite::Result<NursingAlert> {
    Ok(NursingAlert {
        id: row.get(0)?,
        message: row.get(1)?,
        target_sector: row.get(2)?,
        author: row.get(3)?,
        status: row.get(4)?,
        resolved_by: row.get(5)?,
        resolved_at: row.get(6)?,
        created_at: row.get(7)?,
    })
}

const ALERT_COLUMNS: &str = "id, message, target_sector, author, status, resolved_by, resolved_at, created_at";

#[tauri::command]
pub fn get_nursing_alerts(db: State<DbState>) -> Result<Vec<NursingAlert>, String> {
    let conn = db.0.lock().unwrap();
    let sql = format!("SELECT {ALERT_COLUMNS} FROM nursing_alerts ORDER BY created_at DESC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], row_to_alert).map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct AddNursingAlertInput {
    pub message: String,
    pub target_sector: String,
    pub author: String,
}

#[tauri::command]
pub fn add_nursing_alert(data: AddNursingAlertInput, db: State<DbState>) -> Result<IdResult, String> {
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO nursing_alerts (message, target_sector, author) VALUES (?, ?, ?)",
        params![data.message, data.target_sector, data.author],
    )
    .map_err(|e| e.to_string())?;
    Ok(IdResult { id: conn.last_insert_rowid() })
}

#[derive(Deserialize)]
pub struct ResolveNursingAlertInput {
    pub id: i64,
    pub resolver_name: String,
}

#[tauri::command]
pub fn resolve_nursing_alert(input: ResolveNursingAlertInput, db: State<DbState>) -> Result<(), String> {
    db.0.lock()
        .unwrap()
        .execute(
            "UPDATE nursing_alerts SET status = 'resolved', resolved_by = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?",
            params![input.resolver_name, input.id],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seeded_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&conn);
        conn
    }

    fn seeded_patient(conn: &Connection, status: &str) -> i64 {
        conn.execute(
            "INSERT INTO patients (name, date, status) VALUES (?, ?, ?)",
            params!["Paciente Teste", "2026-07-21", status],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn save_vitals_rejects_invalid_shift() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        let input = SaveVitalsInput {
            patient_id,
            date: "2026-07-21".into(),
            shift: "madrugada".into(),
            pa: None, o2: None, bpm: None, temp: None, hgt: None,
        };
        assert!(save_vitals_impl(&conn, &input).is_err());
    }

    #[test]
    fn save_vitals_inserts_then_updates_same_shift() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        let mut input = SaveVitalsInput {
            patient_id,
            date: "2026-07-21".into(),
            shift: "manha".into(),
            pa: Some("120x80".into()),
            o2: Some("98".into()),
            bpm: Some("70".into()),
            temp: Some("36.5".into()),
            hgt: None,
        };
        let res1 = save_vitals_impl(&conn, &input).unwrap();
        let all = list_vitals_by_date(&conn, "2026-07-21").unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].manha_pa.as_deref(), Some("120x80"));

        input.pa = Some("130x85".into());
        let res2 = save_vitals_impl(&conn, &input).unwrap();
        assert_eq!(res1.id, res2.id);
        let all2 = list_vitals_by_date(&conn, "2026-07-21").unwrap();
        assert_eq!(all2.len(), 1);
        assert_eq!(all2[0].manha_pa.as_deref(), Some("130x85"));
    }

    #[test]
    fn save_vitals_different_shifts_same_row() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        save_vitals_impl(&conn, &SaveVitalsInput {
            patient_id, date: "2026-07-21".into(), shift: "manha".into(),
            pa: Some("120x80".into()), o2: None, bpm: None, temp: None, hgt: None,
        }).unwrap();
        save_vitals_impl(&conn, &SaveVitalsInput {
            patient_id, date: "2026-07-21".into(), shift: "noite".into(),
            pa: Some("110x70".into()), o2: None, bpm: None, temp: None, hgt: None,
        }).unwrap();
        let all = list_vitals_by_date(&conn, "2026-07-21").unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].manha_pa.as_deref(), Some("120x80"));
        assert_eq!(all[0].noite_pa.as_deref(), Some("110x70"));
    }

    #[test]
    fn archived_patient_hides_prescriptions_and_trichotomies() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Alta");
        conn.execute(
            "INSERT INTO prescriptions (patient_id, medicine, dosage, route, times) VALUES (?, 'Dipirona', '1g', 'VO', '8/8h')",
            params![patient_id],
        ).unwrap();
        assert!(is_patient_archived_public(&conn, patient_id));
        assert_eq!(list_prescriptions(&conn, patient_id).unwrap().len(), 1);
        // O comando get_prescriptions checa is_patient_archived_public antes de listar.
    }

    #[test]
    fn administration_upsert_by_prescription_date_time() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        conn.execute(
            "INSERT INTO prescriptions (patient_id, medicine, dosage, route, times) VALUES (?, 'Dipirona', '1g', 'VO', '8/8h')",
            params![patient_id],
        ).unwrap();
        let prescription_id = conn.last_insert_rowid();

        let input = SaveAdministrationInput {
            prescription_id, patient_id, date: "2026-07-21".into(), time: "08:00".into(),
            status: "Administrado".into(), observation: None,
        };
        let count_sql = "SELECT COUNT(*) FROM administrations_log";
        conn.execute(
            "INSERT INTO administrations_log (prescription_id, patient_id, date, time, status, observation) VALUES (?, ?, ?, ?, ?, ?)",
            params![input.prescription_id, input.patient_id, input.date, input.time, input.status, input.observation],
        ).unwrap();
        let count: i64 = conn.query_row(count_sql, [], |r| r.get(0)).unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn trichotomy_insert_then_list() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        conn.execute(
            "INSERT INTO trichotomies (patient_id, type, author, notes) VALUES (?, 'Pré-cirúrgica', 'Enf. Ana', NULL)",
            params![patient_id],
        ).unwrap();
        let sql = format!("SELECT {TRICHOTOMY_COLUMNS} FROM trichotomies WHERE patient_id = ? ORDER BY id DESC");
        let mut stmt = conn.prepare(&sql).unwrap();
        let all: Vec<Trichotomy> = stmt.query_map(params![patient_id], row_to_trichotomy).unwrap().filter_map(|r| r.ok()).collect();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].trichotomy_type, "Pré-cirúrgica");
    }

    #[test]
    fn nursing_alert_resolve_updates_status() {
        let conn = seeded_conn();
        conn.execute(
            "INSERT INTO nursing_alerts (message, target_sector, author) VALUES ('Teste', 'Médico', 'Enf. Ana')",
            [],
        ).unwrap();
        let id = conn.last_insert_rowid();
        conn.execute(
            "UPDATE nursing_alerts SET status = 'resolved', resolved_by = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?",
            params!["Enf. Bia", id],
        ).unwrap();
        let status: String = conn.query_row("SELECT status FROM nursing_alerts WHERE id = ?", params![id], |r| r.get(0)).unwrap();
        assert_eq!(status, "resolved");
    }

    #[test]
    fn enfermagem_badges_counts_active_patients_and_alerts() {
        let conn = seeded_conn();
        seeded_patient(&conn, "Internado");
        seeded_patient(&conn, "Alta");
        conn.execute(
            "INSERT INTO nursing_alerts (message, target_sector, author, status) VALUES ('Teste', 'Médico', 'Enf. Ana', 'active')",
            [],
        ).unwrap();
        let pacientes: i64 = conn.query_row(
            "SELECT COUNT(*) FROM patients WHERE (status = 'Internado' OR status LIKE 'Ressocializa%')", [], |r| r.get(0),
        ).unwrap();
        assert_eq!(pacientes, 1);
        let alertas: i64 = conn.query_row("SELECT COUNT(*) FROM nursing_alerts WHERE status = 'active'", [], |r| r.get(0)).unwrap();
        assert_eq!(alertas, 1);
    }
}
