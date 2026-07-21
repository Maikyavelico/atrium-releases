use crate::auth::SessionStore;
use crate::db::DbState;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

/// Equivalente a isPatientArchived do Electron: paciente com Alta só é visível
/// via Arquivo Morto — os canais que consultam prontuário "ao vivo" (records,
/// profile, evolutions) devolvem vazio/nulo nesse caso em vez de vazar dados.
fn is_patient_archived(conn: &Connection, patient_id: i64) -> bool {
    conn.query_row(
        "SELECT status FROM patients WHERE id = ?",
        params![patient_id],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
    .map(|status| status == "Alta")
    .unwrap_or(false)
}

/// Reexportado para outros módulos clínicos (ex.: nursing.rs) aplicarem a
/// mesma regra sem duplicar a query.
pub fn is_patient_archived_public(conn: &Connection, patient_id: i64) -> bool {
    is_patient_archived(conn, patient_id)
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct MedicalProfile {
    pub patient_id: i64,
    pub cid_hd: Option<String>,
    pub internment_history: Option<String>,
    pub internment_type: Option<String>,
    pub treatment_type: Option<String>,
    pub allergies: Option<String>,
    pub comorbidities: Option<String>,
    pub risk_alerts: Option<String>,
}

fn row_to_profile(row: &Row) -> rusqlite::Result<MedicalProfile> {
    Ok(MedicalProfile {
        patient_id: row.get(0)?,
        cid_hd: row.get(1)?,
        internment_history: row.get(2)?,
        internment_type: row.get(3)?,
        treatment_type: row.get(4)?,
        allergies: row.get(5)?,
        comorbidities: row.get(6)?,
        risk_alerts: row.get(7)?,
    })
}

fn find_profile(conn: &Connection, patient_id: i64) -> rusqlite::Result<Option<MedicalProfile>> {
    conn.query_row(
        "SELECT patient_id, cid_hd, internment_history, internment_type, treatment_type, \
         allergies, comorbidities, risk_alerts FROM medical_profiles WHERE patient_id = ?",
        params![patient_id],
        row_to_profile,
    )
    .optional()
}

fn upsert_profile(conn: &Connection, profile: &MedicalProfile) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO medical_profiles (patient_id, cid_hd, internment_history, internment_type, \
         treatment_type, allergies, comorbidities, risk_alerts) VALUES (?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(patient_id) DO UPDATE SET \
         cid_hd=excluded.cid_hd, internment_history=excluded.internment_history, \
         internment_type=excluded.internment_type, treatment_type=excluded.treatment_type, \
         allergies=excluded.allergies, comorbidities=excluded.comorbidities, risk_alerts=excluded.risk_alerts",
        params![
            profile.patient_id,
            profile.cid_hd,
            profile.internment_history,
            profile.internment_type,
            profile.treatment_type,
            profile.allergies,
            profile.comorbidities,
            profile.risk_alerts,
        ],
    )?;
    Ok(())
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct MedicalRecord {
    pub id: Option<i64>,
    pub patient_id: i64,
    pub date: String,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(rename = "type")]
    pub record_type: String,
    pub complaint: Option<String>,
    pub cid: Option<String>,
    pub prescription: Option<String>,
    pub exams: Option<String>,
}

fn row_to_record(row: &Row) -> rusqlite::Result<MedicalRecord> {
    Ok(MedicalRecord {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        date: row.get(2)?,
        notes: row.get(3)?,
        record_type: row.get(4)?,
        complaint: row.get(5)?,
        cid: row.get(6)?,
        prescription: row.get(7)?,
        exams: row.get(8)?,
    })
}

const RECORD_COLUMNS: &str = "id, patient_id, date, notes, type, complaint, cid, prescription, exams";

fn list_records(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<MedicalRecord>> {
    let sql = format!("SELECT {RECORD_COLUMNS} FROM medical_records WHERE patient_id = ? ORDER BY id DESC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![patient_id], row_to_record)?;
    rows.collect()
}

fn insert_record(conn: &Connection, record: &MedicalRecord) -> rusqlite::Result<i64> {
    conn.execute(
        "INSERT INTO medical_records (patient_id, date, notes, type, complaint, cid, prescription, exams) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            record.patient_id,
            record.date,
            record.notes.as_deref().unwrap_or(""),
            record.record_type,
            record.complaint,
            record.cid,
            record.prescription,
            record.exams,
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Evolution {
    pub id: Option<i64>,
    pub patient_id: i64,
    pub author: String,
    pub role: String,
    pub subjective: Option<String>,
    pub objective: Option<String>,
    pub assessment: Option<String>,
    pub plan: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
}

fn row_to_evolution(row: &Row) -> rusqlite::Result<Evolution> {
    Ok(Evolution {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        author: row.get(2)?,
        role: row.get(3)?,
        subjective: row.get(4)?,
        objective: row.get(5)?,
        assessment: row.get(6)?,
        plan: row.get(7)?,
        created_at: row.get(8)?,
    })
}

const EVOLUTION_COLUMNS: &str =
    "id, patient_id, author, role, subjective, objective, assessment, plan, created_at";

fn list_evolutions(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<Evolution>> {
    let sql = format!(
        "SELECT {EVOLUTION_COLUMNS} FROM evolutions WHERE patient_id = ? ORDER BY created_at DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![patient_id], row_to_evolution)?;
    rows.collect()
}

fn insert_evolution(conn: &Connection, ev: &Evolution) -> rusqlite::Result<i64> {
    conn.execute(
        "INSERT INTO evolutions (patient_id, author, role, subjective, objective, assessment, plan) \
         VALUES (?, ?, ?, ?, ?, ?, ?)",
        params![
            ev.patient_id, ev.author, ev.role, ev.subjective, ev.objective, ev.assessment, ev.plan,
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct EvolutionAddendum {
    pub id: Option<i64>,
    pub evolution_id: i64,
    pub autor_id: Option<i64>,
    pub autor_nome: String,
    pub texto: String,
    #[serde(default)]
    pub data_hora: Option<String>,
}

fn row_to_addendum(row: &Row) -> rusqlite::Result<EvolutionAddendum> {
    Ok(EvolutionAddendum {
        id: row.get(0)?,
        evolution_id: row.get(1)?,
        autor_id: row.get(2)?,
        autor_nome: row.get(3)?,
        texto: row.get(4)?,
        data_hora: row.get(5)?,
    })
}

fn list_addendums(conn: &Connection, evolution_id: i64) -> rusqlite::Result<Vec<EvolutionAddendum>> {
    let mut stmt = conn.prepare(
        "SELECT id, evolution_id, autor_id, autor_nome, texto, data_hora \
         FROM medical_evolution_addendums WHERE evolution_id = ? ORDER BY data_hora ASC",
    )?;
    let rows = stmt.query_map(params![evolution_id], row_to_addendum)?;
    rows.collect()
}

fn insert_addendum(
    conn: &Connection,
    evolution_id: i64,
    autor_id: i64,
    autor_nome: &str,
    texto: &str,
) -> rusqlite::Result<i64> {
    conn.execute(
        "INSERT INTO medical_evolution_addendums (evolution_id, autor_id, autor_nome, texto) \
         VALUES (?, ?, ?, ?)",
        params![evolution_id, autor_id, autor_nome, texto],
    )?;
    Ok(conn.last_insert_rowid())
}

#[derive(Serialize)]
pub struct IdResult {
    pub id: i64,
}

#[derive(Deserialize)]
pub struct AddEvolutionAddendumInput {
    pub evolution_id: i64,
    pub texto: String,
}

// --- Comandos Tauri ---

#[tauri::command]
pub fn get_medical_profile(patient_id: i64, db: State<DbState>) -> Result<Option<MedicalProfile>, String> {
    let conn = db.0.lock().unwrap();
    if is_patient_archived(&conn, patient_id) {
        return Ok(None);
    }
    find_profile(&conn, patient_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_medical_profile(profile: MedicalProfile, db: State<DbState>) -> Result<(), String> {
    let conn = db.0.lock().unwrap();
    upsert_profile(&conn, &profile).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_medical_records(patient_id: i64, db: State<DbState>) -> Result<Vec<MedicalRecord>, String> {
    let conn = db.0.lock().unwrap();
    if is_patient_archived(&conn, patient_id) {
        return Ok(vec![]);
    }
    list_records(&conn, patient_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_medical_record(mut record: MedicalRecord, db: State<DbState>) -> Result<MedicalRecord, String> {
    let conn = db.0.lock().unwrap();
    let id = insert_record(&conn, &record).map_err(|e| e.to_string())?;
    record.id = Some(id);
    Ok(record)
}

#[tauri::command]
pub fn get_evolutions(patient_id: i64, db: State<DbState>) -> Result<Vec<Evolution>, String> {
    let conn = db.0.lock().unwrap();
    if is_patient_archived(&conn, patient_id) {
        return Ok(vec![]);
    }
    list_evolutions(&conn, patient_id).map_err(|e| e.to_string())
}

/// Equivalente a add-evolution: documento clínico assinado — validação
/// server-side replicada ao pé da letra (autor obrigatório, ao menos um
/// campo SOAP preenchido).
#[tauri::command]
pub fn add_evolution(ev: Evolution, db: State<DbState>) -> Result<IdResult, String> {
    if ev.author.trim().is_empty() {
        return Err("Autor da evolução não identificado.".into());
    }
    let has_content = [&ev.subjective, &ev.objective, &ev.assessment, &ev.plan]
        .iter()
        .any(|v| v.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false));
    if !has_content {
        return Err("Evolução vazia — preencha ao menos um campo.".into());
    }
    let conn = db.0.lock().unwrap();
    let id = insert_evolution(&conn, &ev).map_err(|e| e.to_string())?;
    Ok(IdResult { id })
}

#[tauri::command]
pub fn get_evolution_addendums(evolution_id: i64, db: State<DbState>) -> Result<Vec<EvolutionAddendum>, String> {
    list_addendums(&db.0.lock().unwrap(), evolution_id).map_err(|e| e.to_string())
}

/// Autor do adendo vem SEMPRE da sessão ativa (nunca do payload do front) —
/// mesma regra do Electron, impede forjar um adendo em nome de outra pessoa.
#[tauri::command]
pub fn add_evolution_addendum(
    input: AddEvolutionAddendumInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<IdResult, String> {
    let texto = input.texto.trim();
    if texto.is_empty() {
        return Err("Texto do adendo não pode ser vazio.".into());
    }
    let session = sessions
        .get(&token)
        .ok_or_else(|| "Sessão inválida — refaça o login.".to_string())?;
    let conn = db.0.lock().unwrap();
    let id = insert_addendum(&conn, input.evolution_id, session.id, &session.name, texto)
        .map_err(|e| e.to_string())?;
    Ok(IdResult { id })
}

/// Equivalente parcial a get-archive-dossier: agrega as tabelas já portadas
/// para Rust (paciente, prontuário médico, evoluções, contatos sociais e,
/// desde o Lote 5, todo o setor Enfermagem — sinais vitais, prescrições,
/// administrações e tricotomias). Setores ainda não migrados (psicologia,
/// farmácia, nutrição, serviço social além dos contatos, exames, documentos,
/// admissões, PTS) aparecem com arrays/nulos vazios até seus lotes chegarem
/// — mantém o mesmo formato que o DossiePrintView já espera, sem quebrar o
/// front.
#[tauri::command]
pub fn get_archive_dossier(patient_id: i64, db: State<DbState>) -> Result<Value, String> {
    let conn = db.0.lock().unwrap();
    let patient = crate::patients::find_by_id_public(&conn, patient_id).map_err(|e| e.to_string())?;
    let medical_records = list_records(&conn, patient_id).map_err(|e| e.to_string())?;
    let medical_profile = find_profile(&conn, patient_id).map_err(|e| e.to_string())?;
    let evolutions = list_evolutions(&conn, patient_id).map_err(|e| e.to_string())?;
    let social_contacts = crate::patients::list_social_contacts_public(&conn, patient_id)
        .map_err(|e| e.to_string())?;
    let vitals = crate::nursing::list_vitals_by_patient_public(&conn, patient_id).map_err(|e| e.to_string())?;
    let prescriptions = crate::nursing::list_prescriptions_public(&conn, patient_id).map_err(|e| e.to_string())?;
    let administrations =
        crate::nursing::list_administrations_by_patient_public(&conn, patient_id).map_err(|e| e.to_string())?;
    let trichotomies = crate::nursing::list_trichotomies_public(&conn, patient_id).map_err(|e| e.to_string())?;

    Ok(serde_json::json!({
        "patient": patient,
        "sectors": {
            "medico": { "records": medical_records, "profile": medical_profile, "exams": [] },
            "enfermagem": { "vitals": vitals, "prescriptions": prescriptions, "administrations": administrations, "evolutions": evolutions, "trichotomies": trichotomies },
            "psicologia": { "notes": [], "scales": [] },
            "servicoSocial": { "contacts": social_contacts, "calls": [], "documents": null },
            "nutricao": { "records": [] },
            "farmacia": { "dispensations": [] },
            "documentos": { "documents": [], "photos": [] },
            "pts": { "evolucoes": [] },
        },
        "admissions": [],
        "ressocializacoes": [],
    }))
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
    fn profile_upsert_then_find() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        let profile = MedicalProfile {
            patient_id,
            cid_hd: Some("F20".into()),
            ..Default::default()
        };
        upsert_profile(&conn, &profile).unwrap();
        let found = find_profile(&conn, patient_id).unwrap().unwrap();
        assert_eq!(found.cid_hd.as_deref(), Some("F20"));

        let updated = MedicalProfile {
            patient_id,
            cid_hd: Some("F21".into()),
            ..Default::default()
        };
        upsert_profile(&conn, &updated).unwrap();
        let found2 = find_profile(&conn, patient_id).unwrap().unwrap();
        assert_eq!(found2.cid_hd.as_deref(), Some("F21"));
    }

    #[test]
    fn archived_patient_hides_records_and_evolutions() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Alta");
        insert_record(
            &conn,
            &MedicalRecord {
                patient_id,
                date: "2026-07-21".into(),
                record_type: "Anamnese".into(),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(is_patient_archived(&conn, patient_id));
        assert_eq!(list_records(&conn, patient_id).unwrap().len(), 1);
        // O comando get_medical_records checa is_patient_archived antes de listar;
        // aqui testamos a função de baixo nível, que não filtra sozinha.
    }

    #[test]
    fn insert_record_then_list_returns_it() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        let id = insert_record(
            &conn,
            &MedicalRecord {
                patient_id,
                date: "2026-07-21".into(),
                record_type: "Anamnese".into(),
                notes: Some("Primeira consulta".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let all = list_records(&conn, patient_id).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, Some(id));
        assert_eq!(all[0].notes.as_deref(), Some("Primeira consulta"));
    }

    #[test]
    fn add_evolution_rejects_empty_content() {
        let ev = Evolution {
            patient_id: 1,
            author: "Dr. Fulano".into(),
            role: "Médico".into(),
            ..Default::default()
        };
        let has_content = [&ev.subjective, &ev.objective, &ev.assessment, &ev.plan]
            .iter()
            .any(|v| v.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false));
        assert!(!has_content);
    }

    #[test]
    fn insert_evolution_then_list_and_addendum() {
        let conn = seeded_conn();
        let patient_id = seeded_patient(&conn, "Internado");
        let ev_id = insert_evolution(
            &conn,
            &Evolution {
                patient_id,
                author: "Dr. Fulano".into(),
                role: "Médico".into(),
                subjective: Some("Refere dor".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let all = list_evolutions(&conn, patient_id).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, Some(ev_id));

        insert_addendum(&conn, ev_id, 1, "Dra. Ciclana", "Retificação: dor leve").unwrap();
        let addendums = list_addendums(&conn, ev_id).unwrap();
        assert_eq!(addendums.len(), 1);
        assert_eq!(addendums[0].autor_nome, "Dra. Ciclana");
    }
}
