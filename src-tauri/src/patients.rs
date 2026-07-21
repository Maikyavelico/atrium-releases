use crate::db::DbState;
use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};
use tauri::State;

/// Espelha a tabela `patients` + as duas colunas de `medical_profiles` que os
/// handlers get-patients/get-all-patients do Electron já traziam via LEFT JOIN
/// (treatment_type, comorbidities). Nomes de campo idênticos às colunas —
/// mesmo formato que o frontend já envia/recebe do Electron.
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Patient {
    pub id: Option<i64>,
    pub name: String,
    pub date: String,
    pub status: String,
    pub cpf: Option<String>,
    pub rg: Option<String>,
    pub patient_cep: Option<String>,
    pub patient_street: Option<String>,
    pub patient_number: Option<String>,
    pub patient_neighborhood: Option<String>,
    pub patient_city: Option<String>,
    pub patient_state: Option<String>,
    pub resp_name: Option<String>,
    pub resp_cpf: Option<String>,
    pub resp_rg: Option<String>,
    pub resp_phone: Option<String>,
    pub resp_phone_fixed: Option<String>,
    pub resp_cep: Option<String>,
    pub resp_street: Option<String>,
    pub resp_number: Option<String>,
    pub resp_neighborhood: Option<String>,
    pub resp_city: Option<String>,
    pub resp_state: Option<String>,
    pub resp_parentesco: Option<String>,
    pub alta_type: Option<String>,
    pub modality: Option<String>,
    pub health_plan: Option<String>,
    pub health_plan_card: Option<String>,
    pub health_plan_validity: Option<String>,
    pub birth_date: Option<String>,
    pub father_name: Option<String>,
    pub mother_name: Option<String>,
    #[serde(default)]
    pub treatment_type: Option<String>,
    #[serde(default)]
    pub comorbidities: Option<String>,
}

const SELECT_COLUMNS: &str = "p.id, p.name, p.date, p.status, p.cpf, p.rg, p.patient_cep, p.patient_street, \
    p.patient_number, p.patient_neighborhood, p.patient_city, p.patient_state, p.resp_name, p.resp_cpf, \
    p.resp_rg, p.resp_phone, p.resp_phone_fixed, p.resp_cep, p.resp_street, p.resp_number, \
    p.resp_neighborhood, p.resp_city, p.resp_state, p.resp_parentesco, p.alta_type, p.modality, \
    p.health_plan, p.health_plan_card, p.health_plan_validity, p.birth_date, p.father_name, p.mother_name, \
    m.treatment_type, m.comorbidities";

fn row_to_patient(row: &Row) -> rusqlite::Result<Patient> {
    Ok(Patient {
        id: row.get(0)?,
        name: row.get(1)?,
        date: row.get(2)?,
        status: row.get(3)?,
        cpf: row.get(4)?,
        rg: row.get(5)?,
        patient_cep: row.get(6)?,
        patient_street: row.get(7)?,
        patient_number: row.get(8)?,
        patient_neighborhood: row.get(9)?,
        patient_city: row.get(10)?,
        patient_state: row.get(11)?,
        resp_name: row.get(12)?,
        resp_cpf: row.get(13)?,
        resp_rg: row.get(14)?,
        resp_phone: row.get(15)?,
        resp_phone_fixed: row.get(16)?,
        resp_cep: row.get(17)?,
        resp_street: row.get(18)?,
        resp_number: row.get(19)?,
        resp_neighborhood: row.get(20)?,
        resp_city: row.get(21)?,
        resp_state: row.get(22)?,
        resp_parentesco: row.get(23)?,
        alta_type: row.get(24)?,
        modality: row.get(25)?,
        health_plan: row.get(26)?,
        health_plan_card: row.get(27)?,
        health_plan_validity: row.get(28)?,
        birth_date: row.get(29)?,
        father_name: row.get(30)?,
        mother_name: row.get(31)?,
        treatment_type: row.get(32)?,
        comorbidities: row.get(33)?,
    })
}

fn base_query(where_clause: &str) -> String {
    format!(
        "SELECT {SELECT_COLUMNS} FROM patients p LEFT JOIN medical_profiles m ON p.id = m.patient_id {where_clause}"
    )
}

/// Equivalente a ipcMain.handle('get-patients', ...): só pacientes ativos
/// (exclui status = 'Alta' — esses só aparecem no Arquivo Morto).
fn list_active(conn: &Connection) -> rusqlite::Result<Vec<Patient>> {
    let sql = base_query("WHERE p.status != 'Alta' ORDER BY p.id ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], row_to_patient)?;
    rows.collect()
}

/// Equivalente a ipcMain.handle('get-all-patients', ...): todos, incluindo Alta.
fn list_all(conn: &Connection) -> rusqlite::Result<Vec<Patient>> {
    let sql = base_query("ORDER BY p.id ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], row_to_patient)?;
    rows.collect()
}

fn find_by_id(conn: &Connection, id: i64) -> rusqlite::Result<Option<Patient>> {
    let sql = base_query("WHERE p.id = ?");
    conn.query_row(&sql, params![id], row_to_patient).map(Some).or_else(|e| {
        if matches!(e, rusqlite::Error::QueryReturnedNoRows) {
            Ok(None)
        } else {
            Err(e)
        }
    })
}

/// Reexportado para outros módulos (ex.: medical_records::get_archive_dossier)
/// montarem o dossiê sem duplicar a query de paciente.
pub fn find_by_id_public(conn: &Connection, id: i64) -> rusqlite::Result<Option<Patient>> {
    find_by_id(conn, id)
}

#[derive(Serialize, Clone)]
pub struct SocialContact {
    pub id: i64,
    pub patient_id: i64,
    pub name: String,
    pub relationship: String,
    pub phone: String,
    pub created_at: Option<String>,
}

/// Reexportado para o dossiê (setor Serviço Social) — mesma tabela usada pelo
/// efeito colateral de add_patient/edit_patient (contato "Responsável").
pub fn list_social_contacts_public(conn: &Connection, patient_id: i64) -> rusqlite::Result<Vec<SocialContact>> {
    let mut stmt = conn.prepare(
        "SELECT id, patient_id, name, relationship, phone, created_at \
         FROM social_contacts WHERE patient_id = ? ORDER BY id DESC",
    )?;
    let rows = stmt.query_map(params![patient_id], |row| {
        Ok(SocialContact {
            id: row.get(0)?,
            patient_id: row.get(1)?,
            name: row.get(2)?,
            relationship: row.get(3)?,
            phone: row.get(4)?,
            created_at: row.get(5)?,
        })
    })?;
    rows.collect()
}

/// Novo (não existia como canal IPC dedicado no Electron): busca por CPF,
/// exato — usado para checar duplicidade/localizar prontuário na recepção.
fn find_by_cpf(conn: &Connection, cpf: &str) -> rusqlite::Result<Vec<Patient>> {
    let sql = base_query("WHERE p.cpf = ? ORDER BY p.id ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![cpf], row_to_patient)?;
    rows.collect()
}

fn insert(conn: &Connection, patient: &Patient) -> rusqlite::Result<i64> {
    conn.execute(
        "INSERT INTO patients (name, date, status, cpf, rg, patient_cep, patient_street, patient_number, \
         patient_neighborhood, patient_city, patient_state, resp_name, resp_cpf, resp_rg, resp_phone, \
         resp_phone_fixed, resp_cep, resp_street, resp_number, resp_neighborhood, resp_city, resp_state, \
         alta_type, modality, health_plan, health_plan_card, health_plan_validity, birth_date, father_name, mother_name) \
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        params![
            patient.name, patient.date, patient.status, patient.cpf, patient.rg,
            patient.patient_cep, patient.patient_street, patient.patient_number, patient.patient_neighborhood,
            patient.patient_city, patient.patient_state, patient.resp_name, patient.resp_cpf, patient.resp_rg,
            patient.resp_phone, patient.resp_phone_fixed, patient.resp_cep, patient.resp_street, patient.resp_number,
            patient.resp_neighborhood, patient.resp_city, patient.resp_state, patient.alta_type, patient.modality,
            patient.health_plan, patient.health_plan_card, patient.health_plan_validity, patient.birth_date,
            patient.father_name, patient.mother_name,
        ],
    )?;
    let new_id = conn.last_insert_rowid();

    // Mesmo efeito colateral do add-patient original: cria o contato social
    // "Responsável" automaticamente quando nome+telefone do responsável vêm
    // preenchidos no cadastro.
    if let (Some(name), Some(phone)) = (&patient.resp_name, &patient.resp_phone) {
        if !name.trim().is_empty() && !phone.trim().is_empty() {
            let _ = conn.execute(
                "INSERT INTO social_contacts (patient_id, name, relationship, phone) VALUES (?, ?, 'Responsável', ?)",
                params![new_id, name, phone],
            );
        }
    }
    Ok(new_id)
}

fn update(conn: &Connection, patient: &Patient) -> rusqlite::Result<usize> {
    let id = patient.id.ok_or(rusqlite::Error::QueryReturnedNoRows)?;
    let affected = conn.execute(
        "UPDATE patients SET name=?, status=?, cpf=?, rg=?, patient_cep=?, patient_street=?, patient_number=?, \
         patient_neighborhood=?, patient_city=?, patient_state=?, resp_name=?, resp_cpf=?, resp_rg=?, resp_phone=?, \
         resp_phone_fixed=?, resp_cep=?, resp_street=?, resp_number=?, resp_neighborhood=?, resp_city=?, resp_state=?, \
         alta_type=?, modality=?, health_plan=?, health_plan_card=?, health_plan_validity=?, birth_date=?, \
         father_name=?, mother_name=? WHERE id=?",
        params![
            patient.name, patient.status, patient.cpf, patient.rg, patient.patient_cep, patient.patient_street,
            patient.patient_number, patient.patient_neighborhood, patient.patient_city, patient.patient_state,
            patient.resp_name, patient.resp_cpf, patient.resp_rg, patient.resp_phone, patient.resp_phone_fixed,
            patient.resp_cep, patient.resp_street, patient.resp_number, patient.resp_neighborhood, patient.resp_city,
            patient.resp_state, patient.alta_type, patient.modality, patient.health_plan, patient.health_plan_card,
            patient.health_plan_validity, patient.birth_date, patient.father_name, patient.mother_name, id,
        ],
    )?;

    if let (Some(name), Some(phone)) = (&patient.resp_name, &patient.resp_phone) {
        if !name.trim().is_empty() && !phone.trim().is_empty() {
            let existing: Option<i64> = conn
                .query_row(
                    "SELECT id FROM social_contacts WHERE patient_id = ? AND relationship = 'Responsável'",
                    params![id],
                    |r| r.get(0),
                )
                .ok();
            match existing {
                Some(contact_id) => {
                    let _ = conn.execute(
                        "UPDATE social_contacts SET name = ?, phone = ? WHERE id = ?",
                        params![name, phone, contact_id],
                    );
                }
                None => {
                    let _ = conn.execute(
                        "INSERT INTO social_contacts (patient_id, name, relationship, phone) VALUES (?, ?, 'Responsável', ?)",
                        params![id, name, phone],
                    );
                }
            }
        }
    }
    Ok(affected)
}

fn update_status(
    conn: &Connection,
    id: i64,
    status: &str,
    alta_type: Option<&str>,
) -> rusqlite::Result<usize> {
    match alta_type {
        Some(alta) => conn.execute(
            "UPDATE patients SET status = ?, alta_type = ? WHERE id = ?",
            params![status, alta, id],
        ),
        None => conn.execute("UPDATE patients SET status = ? WHERE id = ?", params![status, id]),
    }
}

// --- Comandos Tauri ---

#[tauri::command]
pub fn get_patients(db: State<DbState>) -> Result<Vec<Patient>, String> {
    list_active(&db.0.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_all_patients(db: State<DbState>) -> Result<Vec<Patient>, String> {
    list_all(&db.0.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_patient_by_id(id: i64, db: State<DbState>) -> Result<Option<Patient>, String> {
    find_by_id(&db.0.lock().unwrap(), id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn find_patients_by_cpf(cpf: String, db: State<DbState>) -> Result<Vec<Patient>, String> {
    find_by_cpf(&db.0.lock().unwrap(), &cpf).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_patient(patient: Patient, db: State<DbState>) -> Result<Patient, String> {
    let conn = db.0.lock().unwrap();
    let new_id = insert(&conn, &patient).map_err(|e| e.to_string())?;
    let mut created = patient;
    created.id = Some(new_id);
    Ok(created)
}

#[tauri::command]
pub fn edit_patient(patient: Patient, db: State<DbState>) -> Result<(), String> {
    let conn = db.0.lock().unwrap();
    update(&conn, &patient).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn update_patient_status(
    id: i64,
    status: String,
    alta_type: Option<String>,
    db: State<DbState>,
) -> Result<(), String> {
    let conn = db.0.lock().unwrap();
    update_status(&conn, id, &status, alta_type.as_deref()).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seeded_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&conn);
        conn
    }

    fn sample_patient(name: &str, cpf: &str) -> Patient {
        Patient {
            name: name.into(),
            date: "2026-07-21".into(),
            status: "Internado".into(),
            cpf: Some(cpf.into()),
            resp_name: Some("Fulano Responsável".into()),
            resp_phone: Some("11999990000".into()),
            ..Default::default()
        }
    }

    #[test]
    fn insert_then_list_active_returns_patient() {
        let conn = seeded_conn();
        let id = insert(&conn, &sample_patient("João Teste", "11111111111")).unwrap();
        let all = list_active(&conn).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, Some(id));
        assert_eq!(all[0].name, "João Teste");
    }

    #[test]
    fn discharged_patient_excluded_from_active_list() {
        let conn = seeded_conn();
        let id = insert(&conn, &sample_patient("Maria Teste", "22222222222")).unwrap();
        update_status(&conn, id, "Alta", Some("Administrativa")).unwrap();
        assert_eq!(list_active(&conn).unwrap().len(), 0);
        assert_eq!(list_all(&conn).unwrap().len(), 1);
        let p = find_by_id(&conn, id).unwrap().unwrap();
        assert_eq!(p.status, "Alta");
        assert_eq!(p.alta_type.as_deref(), Some("Administrativa"));
    }

    #[test]
    fn find_by_cpf_matches_exact() {
        let conn = seeded_conn();
        insert(&conn, &sample_patient("Ana Teste", "33333333333")).unwrap();
        let found = find_by_cpf(&conn, "33333333333").unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "Ana Teste");
        assert_eq!(find_by_cpf(&conn, "00000000000").unwrap().len(), 0);
    }

    #[test]
    fn insert_creates_responsavel_social_contact() {
        let conn = seeded_conn();
        let id = insert(&conn, &sample_patient("Pedro Teste", "44444444444")).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM social_contacts WHERE patient_id = ? AND relationship = 'Responsável'",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn edit_updates_fields_and_syncs_social_contact() {
        let conn = seeded_conn();
        let id = insert(&conn, &sample_patient("Carla Teste", "55555555555")).unwrap();
        let mut p = find_by_id(&conn, id).unwrap().unwrap();
        p.name = "Carla Editada".into();
        p.resp_phone = Some("11888887777".into());
        update(&conn, &p).unwrap();

        let updated = find_by_id(&conn, id).unwrap().unwrap();
        assert_eq!(updated.name, "Carla Editada");

        let phone: String = conn
            .query_row(
                "SELECT phone FROM social_contacts WHERE patient_id = ? AND relationship = 'Responsável'",
                params![id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(phone, "11888887777");
    }
}
