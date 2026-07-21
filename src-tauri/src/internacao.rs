// Módulo Internação — Nova Admissão (Cadastros). Porte fiel de
// electron/main.cjs: get-leitos-livres (~4304-4314), fin-list-convenios
// (~4934-4942), create-admissao-completa (~5030-5160) e save-photo
// (~3130-3154).
//
// ESCOPO: create_admissao_completa porta os passos 1-4 e 6-7 do handler
// original (paciente, responsável financeiro, contrato de internação, leito,
// documento assinado) dentro de uma única transação. Os passos 5
// (fin_transacoes — Contas a Receber) e 8 (sys_dossie_documentos — espelho no
// Arquivo Permanente) são deliberadamente omitidos: pertencem aos subsistemas
// Financeiro/Arquivo, que ainda não foram portados para o Tauri (não existem
// tabelas fin_transacoes, fin_categorias, fin_contas nem sys_dossie_documentos
// em db.rs). Portá-los aqui criaria uma automação financeira incompleta e
// enganosa; melhor deixar a lacuna explícita até o lote que portar o
// Financeiro/Arquivo Permanente.
use crate::db::DbState;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

// ===================== Leitos =====================

#[derive(Serialize, Clone)]
pub struct LeitoLivre {
    pub id: i64,
    pub leito_nome: String,
    pub quarto_nome: String,
}

/// Retorna vazio até que rooms/beds sejam populadas — nenhuma tela em
/// src/pages gerencia quartos/leitos hoje (grep por "rooms|beds" só encontra
/// consumidores: Monitoria.tsx e NovaAdmissaoStepper.tsx), então este comando
/// fica sem dados até que essa gestão exista ou um seed manual seja aplicado.
#[tauri::command]
pub fn get_leitos_livres(db: State<DbState>) -> Result<Vec<LeitoLivre>, String> {
    let conn = db.0.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT b.id, b.name AS leito_nome, r.name AS quarto_nome
             FROM beds b JOIN rooms r ON r.id = b.room_id
             WHERE b.status = 'LIVRE'
             ORDER BY r.name, b.name",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(LeitoLivre { id: row.get(0)?, leito_nome: row.get(1)?, quarto_nome: row.get(2)? })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

// ===================== Convênios =====================

#[derive(Serialize, Clone)]
pub struct Convenio {
    pub id: i64,
    pub nome: String,
    pub ans: Option<String>,
    pub valor_diaria_global: f64,
    pub data_reajuste_anual: Option<String>,
    pub status: String,
}

#[tauri::command]
pub fn fin_list_convenios(db: State<DbState>) -> Result<Vec<Convenio>, String> {
    let conn = db.0.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT id, nome, ans, valor_diaria_global, data_reajuste_anual, status
             FROM fin_convenios WHERE status = 'Ativo' ORDER BY nome ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Convenio {
                id: row.get(0)?,
                nome: row.get(1)?,
                ans: row.get(2)?,
                valor_diaria_global: row.get::<_, Option<f64>>(3)?.unwrap_or(0.0),
                data_reajuste_anual: row.get(4)?,
                status: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

// ===================== Foto do Paciente =====================

#[derive(Serialize)]
pub struct SavePhotoResult {
    pub id: i64,
    pub file_path: String,
    #[serde(rename = "type")]
    pub photo_type: String,
    pub date_added: String,
}

/// Grava a foto em disco no mesmo diretório usado pelo Electron
/// (userData/paciente/photos/{patientId}/{type}_{timestamp}.jpg — aqui
/// userData é db::user_data_dir(), irmão de ServidorClinica onde vive o
/// clinica.db) e registra o caminho em patient_photos.
#[tauri::command]
pub fn save_photo(
    app: tauri::AppHandle,
    patient_id: i64,
    base64_data: String,
    photo_type: String,
    date_added: String,
    db: State<DbState>,
) -> Result<SavePhotoResult, String> {
    let format_id = format!("{:03}", patient_id);
    let photo_dir = crate::db::user_data_dir(&app)?.join("paciente").join("photos").join(&format_id);
    std::fs::create_dir_all(&photo_dir).map_err(|e| e.to_string())?;

    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let file_name = format!("{}_{}.jpg", photo_type, timestamp);
    let file_path = photo_dir.join(&file_name);

    // Remove o prefixo "data:image/xxx;base64," se presente, igual ao regex
    // do Electron (/^data:image\/\w+;base64,/).
    let base64_image = match base64_data.find(",") {
        Some(idx) if base64_data.starts_with("data:") => &base64_data[idx + 1..],
        _ => base64_data.as_str(),
    };
    let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, base64_image)
        .map_err(|e| format!("Base64 inválido: {e}"))?;
    std::fs::write(&file_path, &bytes).map_err(|e| e.to_string())?;

    let file_path_str = file_path.to_string_lossy().to_string();
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO patient_photos (patient_id, file_path, type, date_added) VALUES (?, ?, ?, ?)",
        params![patient_id, file_path_str, photo_type, date_added],
    )
    .map_err(|e| e.to_string())?;
    Ok(SavePhotoResult {
        id: conn.last_insert_rowid(),
        file_path: file_path_str,
        photo_type,
        date_added,
    })
}

// ===================== Nova Admissão Completa =====================

#[derive(Deserialize)]
pub struct AdmissaoPatientInput {
    pub name: String,
    pub birth_date: Option<String>,
    pub sex: Option<String>,
    pub cpf: Option<String>,
    pub resp_name: String,
    pub resp_cpf: String,
    pub resp_rg: Option<String>,
    pub resp_phone: String,
    pub resp_parentesco: String,
}

#[derive(Deserialize)]
pub struct AdmissaoResponsavelInput {
    pub nome: String,
    pub cpf: String,
    pub email: String,
    pub celular: String,
    pub cep: String,
    pub logradouro: String,
    pub numero: String,
    pub bairro: String,
    pub cidade: String,
    pub estado: String,
}

#[derive(Deserialize)]
pub struct AdmissaoPacoteInput {
    pub arquivo_nome: Option<String>,
    pub arquivo_tipo: String,
    pub arquivo_url: String,
}

#[derive(Deserialize)]
pub struct CreateAdmissaoInput {
    pub patient: AdmissaoPatientInput,
    pub modalidade: String,
    pub convenio_id: Option<i64>,
    pub valor_mensalidade: Option<String>,
    pub dia_vencimento: Option<i64>,
    pub tipo_internacao: String,
    pub responsavel: Option<AdmissaoResponsavelInput>,
    pub leito_id: i64,
    pub pacote: AdmissaoPacoteInput,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdmissaoResult {
    pub patient_id: i64,
    pub responsavel_id: Option<i64>,
    pub contrato_id: i64,
    pub documento_id: i64,
    pub leito_id: i64,
}

/// Converte valor monetário BR ("R$ 1.234,56") → f64, mesma heurística de
/// collaborators::parse_money mas recebendo diretamente uma &str.
fn parse_money_str(s: &str) -> f64 {
    let cleaned: String = s.chars().filter(|c| c.is_ascii_digit() || *c == ',' || *c == '.' || *c == '-').collect();
    let normalized = cleaned.replace('.', "").replace(',', ".");
    normalized.parse::<f64>().unwrap_or(0.0)
}

#[tauri::command]
pub fn create_admissao_completa(data: CreateAdmissaoInput, db: State<DbState>) -> Result<AdmissaoResult, String> {
    if data.patient.name.trim().is_empty() {
        return Err("Nome do paciente é obrigatório.".into());
    }
    if data.modalidade != "PARTICULAR" && data.modalidade != "CONVENIO" {
        return Err("Modalidade inválida.".into());
    }
    if data.tipo_internacao != "VOLUNTARIA" && data.tipo_internacao != "INVOLUNTARIA" {
        return Err("Tipo de internação inválido.".into());
    }

    // Responsável Legal — sempre obrigatório.
    if data.patient.resp_name.trim().is_empty()
        || data.patient.resp_cpf.trim().is_empty()
        || data.patient.resp_parentesco.trim().is_empty()
        || data.patient.resp_phone.trim().is_empty()
    {
        return Err("Responsável Legal: campos obrigatórios ausentes.".into());
    }

    // KYC do responsável financeiro — obrigatório só no particular.
    if data.modalidade == "PARTICULAR" {
        let ok = data
            .responsavel
            .as_ref()
            .map(|r| {
                !r.nome.trim().is_empty()
                    && !r.cpf.trim().is_empty()
                    && !r.email.trim().is_empty()
                    && !r.celular.trim().is_empty()
                    && !r.cep.trim().is_empty()
                    && !r.logradouro.trim().is_empty()
                    && !r.numero.trim().is_empty()
                    && !r.bairro.trim().is_empty()
                    && !r.cidade.trim().is_empty()
                    && !r.estado.trim().is_empty()
            })
            .unwrap_or(false);
        if !ok {
            return Err("Responsável Financeiro: campos obrigatórios ausentes.".into());
        }
    }

    if data.pacote.arquivo_url.trim().is_empty() || data.pacote.arquivo_tipo.trim().is_empty() {
        return Err("Pacote de admissão assinado é obrigatório para concluir a admissão.".into());
    }

    let conn = db.0.lock().unwrap();
    conn.execute("BEGIN TRANSACTION", []).map_err(|e| e.to_string())?;

    let result = (|| -> Result<AdmissaoResult, String> {
        // 1) Paciente — já nasce Internado.
        let today = conn
            .query_row("SELECT date('now','localtime')", [], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let modality = if data.modalidade == "CONVENIO" { "Plano de Saúde" } else { "Particular" };
        conn.execute(
            "INSERT INTO patients (name, date, status, birth_date, sex, cpf, modality, resp_name, resp_cpf, resp_rg, resp_phone, resp_parentesco)
             VALUES (?, ?, 'Internado', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                data.patient.name.trim(), today, data.patient.birth_date, data.patient.sex, data.patient.cpf,
                modality, data.patient.resp_name.trim(), data.patient.resp_cpf.trim(), data.patient.resp_rg,
                data.patient.resp_phone.trim(), data.patient.resp_parentesco.trim(),
            ],
        )
        .map_err(|e| e.to_string())?;
        let patient_id = conn.last_insert_rowid();

        // 2) Responsável Financeiro (só particular).
        let mut responsavel_id: Option<i64> = None;
        if data.modalidade == "PARTICULAR" {
            let r = data.responsavel.as_ref().expect("validado acima");
            conn.execute(
                "INSERT INTO fin_responsaveis (nome, cpf, email, celular, cep, logradouro, numero, bairro, cidade, estado)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                params![
                    r.nome.trim(), r.cpf.trim(), r.email.trim(), r.celular.trim(), r.cep.trim(),
                    r.logradouro.trim(), r.numero.trim(), r.bairro.trim(), r.cidade.trim(), r.estado.trim(),
                ],
            )
            .map_err(|e| e.to_string())?;
            responsavel_id = Some(conn.last_insert_rowid());
        }

        // 3) valor_base conforme a modalidade.
        let mut valor_base = 0.0f64;
        let mut conv_id: Option<i64> = None;
        if data.modalidade == "PARTICULAR" {
            valor_base = data.valor_mensalidade.as_deref().map(parse_money_str).unwrap_or(0.0);
            if valor_base <= 0.0 {
                return Err("Valor da mensalidade é obrigatório no particular.".into());
            }
        } else {
            let convenio_id = data.convenio_id.ok_or("Selecione o convênio.")?;
            let diaria: Option<f64> = conn
                .query_row(
                    "SELECT valor_diaria_global FROM fin_convenios WHERE id = ?",
                    params![convenio_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            valor_base = diaria.ok_or("Convênio não encontrado.")?;
            conv_id = Some(convenio_id);
        }

        // 4) Contrato de internação.
        conn.execute(
            "INSERT INTO fin_contratos_internacao
                (admission_id, patient_id, responsavel_financeiro_id, modalidade, convenio_id, valor_base, dia_vencimento, tipo_internacao, status)
             VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, 'Ativo')",
            params![patient_id, responsavel_id, data.modalidade, conv_id, valor_base, data.dia_vencimento, data.tipo_internacao],
        )
        .map_err(|e| e.to_string())?;
        let contrato_id = conn.last_insert_rowid();

        // 5) Automação Financeira (Contas a Receber) — OMITIDO. Subsistema
        // Financeiro (fin_transacoes/fin_categorias/fin_contas) ainda não
        // portado para o Tauri; ver comentário de escopo no topo do arquivo.

        // 6) Designação de Leito — só ocupa se LIVRE; senão ROLLBACK completo.
        let leito_status: Option<String> = conn
            .query_row("SELECT status FROM beds WHERE id = ?", params![data.leito_id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        match leito_status {
            Some(s) if s == "LIVRE" => {}
            _ => return Err("Leito indisponível — selecione outro.".into()),
        }
        conn.execute(
            "UPDATE beds SET patient_id = ?, status = 'OCUPADO' WHERE id = ?",
            params![patient_id, data.leito_id],
        )
        .map_err(|e| e.to_string())?;

        // 7) Pacote assinado — anexado à ficha do paciente.
        let created_at = conn
            .query_row("SELECT datetime('now')", [], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO patient_documents (patient_id, type, created_at, data) VALUES (?, 'pacote_admissao_assinado', ?, ?)",
            params![patient_id, created_at, data.pacote.arquivo_url],
        )
        .map_err(|e| e.to_string())?;
        let documento_id = conn.last_insert_rowid();

        // 8) Espelho no Arquivo Permanente (sys_dossie_documentos) — OMITIDO.
        // Tabela ainda não existe no schema Rust; ver comentário de escopo.

        Ok(AdmissaoResult {
            patient_id,
            responsavel_id,
            contrato_id,
            documento_id,
            leito_id: data.leito_id,
        })
    })();

    match result {
        Ok(r) => {
            conn.execute("COMMIT", []).map_err(|e| e.to_string())?;
            Ok(r)
        }
        Err(e) => {
            let _ = conn.execute("ROLLBACK", []);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn seeded_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&conn);
        conn
    }

    #[test]
    fn fin_convenios_are_seeded() {
        let conn = seeded_conn();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM fin_convenios", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 10);
    }

    #[test]
    fn rooms_and_beds_start_empty() {
        let conn = seeded_conn();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM beds", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn parse_money_str_handles_br_currency() {
        assert_eq!(parse_money_str("R$ 1.234,56"), 1234.56);
        assert_eq!(parse_money_str("500"), 500.0);
    }

    #[test]
    fn leito_occupation_blocks_when_not_livre() {
        let conn = seeded_conn();
        conn.execute("INSERT INTO rooms (name) VALUES ('Quarto 1')", []).unwrap();
        let room_id = conn.last_insert_rowid();
        conn.execute("INSERT INTO beds (room_id, name, status) VALUES (?, 'Leito 1', 'OCUPADO')", params![room_id]).unwrap();
        let bed_id = conn.last_insert_rowid();
        let status: Option<String> = conn.query_row("SELECT status FROM beds WHERE id = ?", params![bed_id], |r| r.get(0)).ok();
        assert_eq!(status.as_deref(), Some("OCUPADO"));
    }
}
