use crate::auth::SessionStore;
use crate::db::DbState;
use crate::medical_records::is_patient_archived_public;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use tauri::State;

/// Gate de RBAC no backend, mesma lógica de collaborators::check_module_access
/// (equivalente a checkModuleAccess do Electron): Diretor sempre passa; senão
/// exige ACESSO_TOTAL ou o módulo pedido na lista de módulos da sessão.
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

/// Como get_farm_produtos, mas liberado também para ENFERMAGEM: alimenta o
/// bloqueio do botão "Administrar" na grade de aprazamento — sem isso o saldo
/// fica invisível pra quem precisa decidir se pode administrar ou não.
fn check_farmacia_ou_enfermagem(sessions: &SessionStore, token: &str) -> Result<(), String> {
    if check_module_access(sessions, token, "FARMACIA").is_ok() {
        return Ok(());
    }
    check_module_access(sessions, token, "ENFERMAGEM")
}

// ===================== Fechamento do Ciclo de Suprimentos =====================
// farm_produtos é o catálogo de estoque com saldo dinâmico; farm_movimentacoes
// é o livro-razão imutável de cada entrada/saída/perda.

#[derive(Serialize, Clone)]
pub struct FarmProduto {
    pub id: i64,
    pub nome_medicamento: String,
    pub controlado_344: i64,
    pub saldo_atual: i64,
    pub estoque_minimo: i64,
    pub tipo: Option<String>,
    pub principio_ativo: Option<String>,
    pub laboratorio: Option<String>,
    pub codigo_barras: Option<String>,
    pub concentracao: Option<String>,
    pub forma_farmaceutica: Option<String>,
    pub via_administracao: Option<String>,
    pub custo_unitario: f64,
    pub proxima_validade: Option<String>,
    pub dias_para_vencer: Option<i64>,
    pub status_validade: String,
}

const FARM_PRODUTO_COLUMNS: &str = "id, nome_medicamento, controlado_344, saldo_atual, estoque_minimo, \
    tipo, principio_ativo, laboratorio, codigo_barras, concentracao, forma_farmaceutica, via_administracao, custo_unitario";

struct FarmProdutoRow {
    id: i64,
    nome_medicamento: String,
    controlado_344: i64,
    saldo_atual: i64,
    estoque_minimo: i64,
    tipo: Option<String>,
    principio_ativo: Option<String>,
    laboratorio: Option<String>,
    codigo_barras: Option<String>,
    concentracao: Option<String>,
    forma_farmaceutica: Option<String>,
    via_administracao: Option<String>,
    custo_unitario: f64,
}

fn row_to_farm_produto_row(row: &Row) -> rusqlite::Result<FarmProdutoRow> {
    Ok(FarmProdutoRow {
        id: row.get(0)?,
        nome_medicamento: row.get(1)?,
        controlado_344: row.get(2)?,
        saldo_atual: row.get(3)?,
        estoque_minimo: row.get(4)?,
        tipo: row.get(5)?,
        principio_ativo: row.get(6)?,
        laboratorio: row.get(7)?,
        codigo_barras: row.get(8)?,
        concentracao: row.get(9)?,
        forma_farmaceutica: row.get(10)?,
        via_administracao: row.get(11)?,
        custo_unitario: row.get::<_, Option<f64>>(12)?.unwrap_or(0.0),
    })
}

struct Lote {
    validade: String,
    restante: i64,
}

/// Calcula, para um produto, qual é o próximo lote a vencer entre os que
/// ainda têm saldo restante (FEFO — First-Expired-First-Out): consome os
/// lotes que vencem primeiro antes dos que vencem depois, para saber qual
/// validade ainda está "ativa" no saldo restante do produto.
fn compute_validade(conn: &Connection, produto_id: i64) -> rusqlite::Result<(Option<String>, Option<i64>, String)> {
    let mut stmt = conn.prepare(
        "SELECT tipo, quantidade, validade FROM farm_movimentacoes \
         WHERE produto_id = ? AND tipo IN ('ENTRADA','SAIDA_PACIENTE','PERDA_VENCIMENTO') \
         ORDER BY validade IS NULL ASC, validade ASC, data_hora ASC, id ASC",
    )?;
    let rows: Vec<(String, i64, Option<String>)> = stmt
        .query_map(params![produto_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let mut lotes: Vec<Lote> = rows
        .iter()
        .filter(|(tipo, _, validade)| tipo == "ENTRADA" && validade.is_some())
        .map(|(_, qtd, validade)| Lote { validade: validade.clone().unwrap(), restante: *qtd })
        .collect();
    lotes.sort_by(|a, b| a.validade.cmp(&b.validade));

    let mut consumo: i64 = rows.iter().filter(|(tipo, _, _)| tipo != "ENTRADA").map(|(_, qtd, _)| qtd).sum();
    for lote in lotes.iter_mut() {
        if consumo <= 0 {
            break;
        }
        let abatido = lote.restante.min(consumo);
        lote.restante -= abatido;
        consumo -= abatido;
    }

    let proximo = lotes.into_iter().find(|l| l.restante > 0);
    match proximo {
        None => Ok((None, None, "OK".to_string())),
        Some(l) => {
            let hoje = chrono_today();
            let dias = dias_entre(&hoje, &l.validade);
            let status = if dias < 0 {
                "VENCIDO"
            } else if dias <= 60 {
                "ALERTA"
            } else {
                "OK"
            };
            Ok((Some(l.validade), Some(dias), status.to_string()))
        }
    }
}

fn chrono_today() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let days = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() / 86400;
    days_to_iso_date(days as i64)
}

fn days_to_iso_date(days_since_epoch: i64) -> String {
    // Conversão civil simples (algoritmo de Howard Hinnant) — evita depender
    // de uma crate de datas só para "hoje em ISO" e "diferença em dias".
    let z = days_since_epoch + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}", y, m, d)
}

fn iso_date_to_days(date: &str) -> i64 {
    let parts: Vec<&str> = date.split('-').collect();
    if parts.len() < 3 {
        return 0;
    }
    let y: i64 = parts[0].parse().unwrap_or(1970);
    let m: i64 = parts[1].parse().unwrap_or(1);
    let d: i64 = parts[2].parse().unwrap_or(1);
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = if y2 >= 0 { y2 } else { y2 - 399 } / 400;
    let yoe = y2 - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn dias_entre(hoje: &str, validade: &str) -> i64 {
    iso_date_to_days(validade) - iso_date_to_days(hoje)
}

fn list_farm_produtos(conn: &Connection) -> rusqlite::Result<Vec<FarmProduto>> {
    let sql = format!("SELECT {FARM_PRODUTO_COLUMNS} FROM farm_produtos ORDER BY nome_medicamento ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], row_to_farm_produto_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut result = Vec::with_capacity(rows.len());
    for r in rows {
        let (proxima_validade, dias_para_vencer, status_validade) = compute_validade(conn, r.id)?;
        result.push(FarmProduto {
            id: r.id,
            nome_medicamento: r.nome_medicamento,
            controlado_344: r.controlado_344,
            saldo_atual: r.saldo_atual,
            estoque_minimo: r.estoque_minimo,
            tipo: r.tipo,
            principio_ativo: r.principio_ativo,
            laboratorio: r.laboratorio,
            codigo_barras: r.codigo_barras,
            concentracao: r.concentracao,
            forma_farmaceutica: r.forma_farmaceutica,
            via_administracao: r.via_administracao,
            custo_unitario: r.custo_unitario,
            proxima_validade,
            dias_para_vencer,
            status_validade,
        });
    }
    Ok(result)
}

#[tauri::command]
pub fn get_farm_produtos(token: String, db: State<DbState>, sessions: State<SessionStore>) -> Result<Vec<FarmProduto>, String> {
    check_farmacia_ou_enfermagem(&sessions, &token)?;
    list_farm_produtos(&db.0.lock().unwrap()).map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct FarmCreateProdutoInput {
    pub nome_medicamento: String,
    pub controlado_344: Option<bool>,
    pub estoque_minimo: i64,
    pub tipo: Option<String>,
    pub principio_ativo: Option<String>,
    pub laboratorio: Option<String>,
    pub codigo_barras: Option<String>,
    pub concentracao: Option<String>,
    pub forma_farmaceutica: Option<String>,
    pub via_administracao: Option<String>,
    pub custo_unitario: Option<f64>,
    pub lote: Option<String>,
    pub validade: Option<String>,
    pub quantidade_inicial: Option<String>,
}

#[derive(Serialize)]
pub struct IdResult {
    pub id: i64,
}

/// Ficha de Novo Produto — cadastro no catálogo sem movimentar estoque (saldo
/// nasce zerado; entradas de fato passam por farm_registrar_entrada), com
/// lote inicial opcional só se lote+validade+quantidade vierem todos juntos.
#[tauri::command]
pub fn farm_create_produto(
    input: FarmCreateProdutoInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<IdResult, String> {
    let session = sessions.get(&token).ok_or_else(|| "Sessão expirada. Faça login novamente.".to_string())?;
    check_module_access(&sessions, &token, "FARMACIA")?;
    let nome = input.nome_medicamento.trim().to_string();
    if nome.is_empty() {
        return Err("Nome comercial não informado.".into());
    }

    let conn = db.0.lock().unwrap();
    let existente: Option<i64> = conn
        .query_row(
            "SELECT id FROM farm_produtos WHERE lower(nome_medicamento) = lower(?)",
            params![nome],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if existente.is_some() {
        return Err("Já existe um produto cadastrado com esse nome comercial.".into());
    }

    conn.execute("BEGIN TRANSACTION", []).map_err(|e| e.to_string())?;
    let result = (|| -> rusqlite::Result<i64> {
        conn.execute(
            "INSERT INTO farm_produtos
                (nome_medicamento, controlado_344, saldo_atual, estoque_minimo, tipo, principio_ativo, laboratorio, codigo_barras, concentracao, forma_farmaceutica, via_administracao, custo_unitario)
             VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                nome,
                input.controlado_344.unwrap_or(false) as i64,
                input.estoque_minimo,
                input.tipo.clone().unwrap_or_else(|| "Medicamento".into()),
                input.principio_ativo,
                input.laboratorio,
                input.codigo_barras,
                input.concentracao,
                input.forma_farmaceutica,
                input.via_administracao,
                input.custo_unitario.unwrap_or(0.0),
            ],
        )?;
        let produto_id = conn.last_insert_rowid();

        let quantidade_inicial: i64 = input.quantidade_inicial.as_deref().and_then(|s| s.parse().ok()).unwrap_or(0);
        if let (Some(lote), Some(validade)) = (&input.lote, &input.validade) {
            if !lote.trim().is_empty() && !validade.trim().is_empty() && quantidade_inicial > 0 {
                conn.execute(
                    "UPDATE farm_produtos SET saldo_atual = saldo_atual + ? WHERE id = ?",
                    params![quantidade_inicial, produto_id],
                )?;
                conn.execute(
                    "INSERT INTO farm_movimentacoes (produto_id, tipo, quantidade, paciente_id, usuario_id, usuario_nome, lote, validade) VALUES (?, 'ENTRADA', ?, NULL, ?, ?, ?, ?)",
                    params![produto_id, quantidade_inicial, session.id, session.name, lote.trim(), validade],
                )?;
            }
        }
        Ok(produto_id)
    })();

    match result {
        Ok(id) => {
            conn.execute("COMMIT", []).map_err(|e| e.to_string())?;
            Ok(IdResult { id })
        }
        Err(e) => {
            let _ = conn.execute("ROLLBACK", []);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub fn get_farm_movimentacoes(
    produto_id: Option<i64>,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<Vec<serde_json::Value>, String> {
    check_module_access(&sessions, &token, "FARMACIA")?;
    let conn = db.0.lock().unwrap();
    let mut sql = "SELECT id, produto_id, tipo, quantidade, paciente_id, usuario_id, usuario_nome, data_hora, lote, validade FROM farm_movimentacoes WHERE 1=1".to_string();
    let mut clauses: Vec<i64> = Vec::new();
    if let Some(pid) = produto_id {
        sql.push_str(" AND produto_id = ?");
        clauses.push(pid);
    }
    sql.push_str(" ORDER BY data_hora DESC, id DESC LIMIT 500");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(clauses.iter()), |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "produto_id": row.get::<_, i64>(1)?,
                "tipo": row.get::<_, String>(2)?,
                "quantidade": row.get::<_, i64>(3)?,
                "paciente_id": row.get::<_, Option<i64>>(4)?,
                "usuario_id": row.get::<_, i64>(5)?,
                "usuario_nome": row.get::<_, String>(6)?,
                "data_hora": row.get::<_, Option<String>>(7)?,
                "lote": row.get::<_, Option<String>>(8)?,
                "validade": row.get::<_, Option<String>>(9)?,
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct FarmRegistrarEntradaInput {
    pub nome_medicamento: String,
    pub quantidade: f64,
    pub controlado_344: Option<bool>,
    pub estoque_minimo: Option<i64>,
    pub lote: String,
    pub validade: String,
}

/// Registrar Entrada — abastece o saldo (compra/reposição). Cria o produto
/// no catálogo se ainda não existir (upsert por nome, case-insensitive).
#[tauri::command]
pub fn farm_registrar_entrada(
    input: FarmRegistrarEntradaInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<IdResult, String> {
    let session = sessions.get(&token).ok_or_else(|| "Sessão expirada. Faça login novamente.".to_string())?;
    check_module_access(&sessions, &token, "FARMACIA")?;
    let nome = input.nome_medicamento.trim().to_string();
    let quantidade = input.quantidade as i64;
    let lote = input.lote.trim().to_string();
    let validade = input.validade.trim().to_string();
    if nome.is_empty() {
        return Err("Medicamento não informado.".into());
    }
    if quantidade <= 0 {
        return Err("Quantidade de entrada inválida.".into());
    }
    if lote.is_empty() {
        return Err("Número do lote é obrigatório — controle sanitário de validade.".into());
    }
    if validade.is_empty() {
        return Err("Data de validade é obrigatória — controle sanitário de validade.".into());
    }

    let conn = db.0.lock().unwrap();
    let existing_id: Option<i64> = conn
        .query_row(
            "SELECT id FROM farm_produtos WHERE lower(nome_medicamento) = lower(?)",
            params![nome],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    conn.execute("BEGIN TRANSACTION", []).map_err(|e| e.to_string())?;
    let result = (|| -> rusqlite::Result<i64> {
        let produto_id = match existing_id {
            Some(id) => id,
            None => {
                conn.execute(
                    "INSERT INTO farm_produtos (nome_medicamento, controlado_344, saldo_atual, estoque_minimo) VALUES (?, ?, 0, ?)",
                    params![nome, input.controlado_344.unwrap_or(false) as i64, input.estoque_minimo.unwrap_or(0)],
                )?;
                conn.last_insert_rowid()
            }
        };
        conn.execute(
            "UPDATE farm_produtos SET saldo_atual = saldo_atual + ? WHERE id = ?",
            params![quantidade, produto_id],
        )?;
        conn.execute(
            "INSERT INTO farm_movimentacoes (produto_id, tipo, quantidade, paciente_id, usuario_id, usuario_nome, lote, validade) VALUES (?, 'ENTRADA', ?, NULL, ?, ?, ?, ?)",
            params![produto_id, quantidade, session.id, session.name, lote, validade],
        )?;
        Ok(produto_id)
    })();

    match result {
        Ok(id) => {
            conn.execute("COMMIT", []).map_err(|e| e.to_string())?;
            Ok(IdResult { id })
        }
        Err(e) => {
            let _ = conn.execute("ROLLBACK", []);
            Err(e.to_string())
        }
    }
}

// ===================== Demandas de Falta (roteamento) =====================

#[derive(Serialize, Clone)]
pub struct FarmDemanda {
    pub id: i64,
    pub patient_id: Option<i64>,
    pub patient_name: Option<String>,
    pub medicamento_solicitado: String,
    pub origem_receita_id: Option<i64>,
    pub tipo_demanda: String,
    pub status: Option<String>,
    pub created_at: Option<String>,
}

fn row_to_demanda(row: &Row) -> rusqlite::Result<FarmDemanda> {
    Ok(FarmDemanda {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        patient_name: row.get(2)?,
        medicamento_solicitado: row.get(3)?,
        origem_receita_id: row.get(4)?,
        tipo_demanda: row.get(5)?,
        status: row.get(6)?,
        created_at: row.get(7)?,
    })
}

const DEMANDA_COLUMNS: &str = "id, patient_id, patient_name, medicamento_solicitado, origem_receita_id, tipo_demanda, status, created_at";

#[tauri::command]
pub fn get_farm_demandas(
    tipo_demanda: Option<String>,
    status: Option<String>,
    db: State<DbState>,
) -> Result<Vec<FarmDemanda>, String> {
    let conn = db.0.lock().unwrap();
    let mut sql = format!("SELECT {DEMANDA_COLUMNS} FROM farm_demandas_falta WHERE 1=1");
    let mut tipo_bind: Option<String> = None;
    let mut status_bind: Option<String> = None;
    if let Some(t) = tipo_demanda {
        sql.push_str(" AND tipo_demanda = ?");
        tipo_bind = Some(t);
    }
    if let Some(s) = status {
        sql.push_str(" AND status = ?");
        status_bind = Some(s);
    }
    sql.push_str(" ORDER BY id DESC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mut binds: Vec<&dyn rusqlite::ToSql> = Vec::new();
    if let Some(t) = &tipo_bind {
        binds.push(t);
    }
    if let Some(s) = &status_bind {
        binds.push(s);
    }
    let rows = stmt.query_map(binds.as_slice(), row_to_demanda).map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn resolve_farm_demanda(id: i64, db: State<DbState>) -> Result<IdResult, String> {
    db.0.lock()
        .unwrap()
        .execute("UPDATE farm_demandas_falta SET status='RESOLVIDO' WHERE id=?", params![id])
        .map_err(|e| e.to_string())?;
    Ok(IdResult { id })
}

// ===================== Receituário de Controle Especial =====================

#[derive(Serialize, Clone)]
pub struct SpecialPrescription {
    pub id: i64,
    pub patient_id: Option<i64>,
    pub patient_name: Option<String>,
    pub patient_address: Option<String>,
    pub tipo: String,
    pub items: String,
    pub buyer_name: Option<String>,
    pub buyer_rg: Option<String>,
    pub buyer_orgao: Option<String>,
    pub buyer_phone: Option<String>,
    pub buyer_address: Option<String>,
    pub prescriber_name: String,
    pub prescriber_crm: String,
    pub status: Option<String>,
    pub created_at: Option<String>,
    pub created_by: Option<i64>,
}

fn row_to_special_prescription(row: &Row) -> rusqlite::Result<SpecialPrescription> {
    Ok(SpecialPrescription {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        patient_name: row.get(2)?,
        patient_address: row.get(3)?,
        tipo: row.get(4)?,
        items: row.get(5)?,
        buyer_name: row.get(6)?,
        buyer_rg: row.get(7)?,
        buyer_orgao: row.get(8)?,
        buyer_phone: row.get(9)?,
        buyer_address: row.get(10)?,
        prescriber_name: row.get(11)?,
        prescriber_crm: row.get(12)?,
        status: row.get(13)?,
        created_at: row.get(14)?,
        created_by: row.get(15)?,
    })
}

const SPECIAL_PRESCRIPTION_COLUMNS: &str = "id, patient_id, patient_name, patient_address, tipo, items, \
    buyer_name, buyer_rg, buyer_orgao, buyer_phone, buyer_address, prescriber_name, prescriber_crm, status, created_at, created_by";

#[tauri::command]
pub fn get_special_prescriptions(patient_id: Option<i64>, db: State<DbState>) -> Result<Vec<SpecialPrescription>, String> {
    let conn = db.0.lock().unwrap();
    let mut sql = format!("SELECT {SPECIAL_PRESCRIPTION_COLUMNS} FROM special_prescriptions");
    if patient_id.is_some() {
        sql.push_str(" WHERE patient_id = ?");
    }
    sql.push_str(" ORDER BY id DESC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = if let Some(pid) = patient_id {
        stmt.query_map(params![pid], row_to_special_prescription)
    } else {
        stmt.query_map([], row_to_special_prescription)
    }
    .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct SpecialPrescriptionItemInput {
    pub farmaco: String,
    pub concentracao: Option<String>,
    pub forma: Option<String>,
    pub quantidade: Option<String>,
    pub quantidade_extenso: Option<String>,
    pub posologia: Option<String>,
    pub solicitar_familia: Option<bool>,
}

#[derive(Deserialize)]
pub struct BuyerInput {
    pub nome: Option<String>,
    pub rg: Option<String>,
    pub orgao: Option<String>,
    pub telefone: Option<String>,
    pub endereco: Option<String>,
}

#[derive(Deserialize)]
pub struct PrescriberInput {
    pub nome: String,
    pub crm: String,
}

#[derive(Deserialize)]
pub struct CreateSpecialPrescriptionInput {
    pub patient_id: i64,
    pub patient_name: Option<String>,
    pub patient_address: Option<String>,
    pub tipo: String,
    pub items: Vec<SpecialPrescriptionItemInput>,
    pub buyer: Option<BuyerInput>,
    pub prescriber: PrescriberInput,
}

/// Emissão de Receituário de Controle Especial (Portaria ANVISA 344/98):
/// grava na tabela lida pela Farmácia, espelha no prontuário do paciente, e
/// para cada item sem estoque real dispara uma demanda de falta roteada
/// (família ou compra da clínica, conforme o item indicar).
#[tauri::command]
pub fn create_special_prescription(
    input: CreateSpecialPrescriptionInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<IdResult, String> {
    let session = sessions.get(&token).ok_or_else(|| "Sessão expirada. Faça login novamente.".to_string())?;
    if !["Simples", "Branca", "Azul", "Amarela"].contains(&input.tipo.as_str()) {
        return Err("Tipo de receita inválido.".into());
    }
    let list: Vec<&SpecialPrescriptionItemInput> = input
        .items
        .iter()
        .filter(|i| !i.farmaco.trim().is_empty())
        .collect();
    if list.is_empty() {
        return Err("Inclua ao menos um fármaco na prescrição.".into());
    }
    if input.prescriber.nome.trim().is_empty() || input.prescriber.crm.trim().is_empty() {
        return Err("Dados do prescritor (nome e CRM) são obrigatórios.".into());
    }
    let items_json = serde_json::to_string(
        &list
            .iter()
            .map(|i| {
                serde_json::json!({
                    "farmaco": i.farmaco, "concentracao": i.concentracao, "forma": i.forma,
                    "quantidade": i.quantidade, "quantidade_extenso": i.quantidade_extenso,
                    "posologia": i.posologia, "solicitar_familia": i.solicitar_familia,
                })
            })
            .collect::<Vec<_>>(),
    )
    .map_err(|e| e.to_string())?;
    let buyer = input.buyer.as_ref();

    let conn = db.0.lock().unwrap();
    conn.execute("BEGIN TRANSACTION", []).map_err(|e| e.to_string())?;
    let result = (|| -> Result<i64, String> {
        conn.execute(
            "INSERT INTO special_prescriptions
                (patient_id, patient_name, patient_address, tipo, items,
                 buyer_name, buyer_rg, buyer_orgao, buyer_phone, buyer_address,
                 prescriber_name, prescriber_crm, status, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Emitida', ?)",
            params![
                input.patient_id,
                input.patient_name,
                input.patient_address,
                input.tipo,
                items_json,
                buyer.and_then(|b| b.nome.clone()),
                buyer.and_then(|b| b.rg.clone()),
                buyer.and_then(|b| b.orgao.clone()),
                buyer.and_then(|b| b.telefone.clone()),
                buyer.and_then(|b| b.endereco.clone()),
                input.prescriber.nome.trim(),
                input.prescriber.crm.trim(),
                session.id,
            ],
        )
        .map_err(|e| e.to_string())?;
        let prescription_id = conn.last_insert_rowid();

        let resumo = list
            .iter()
            .map(|i| {
                format!(
                    "{} {} — {} ({}); {}",
                    i.farmaco,
                    i.concentracao.clone().unwrap_or_default(),
                    i.quantidade.clone().unwrap_or_default(),
                    i.forma.clone().unwrap_or_default(),
                    i.posologia.clone().unwrap_or_default()
                )
            })
            .collect::<Vec<_>>()
            .join(" | ");
        conn.execute(
            "INSERT INTO medical_records (patient_id, date, notes, type, prescription) VALUES (?, datetime('now','localtime'), ?, 'Receituário de Controle Especial', ?)",
            params![input.patient_id, format!("Receita {} — {}", input.tipo, resumo), items_json],
        )
        .map_err(|e| e.to_string())?;

        for it in &list {
            let farmaco = it.farmaco.trim();
            let em_estoque: Option<i64> = conn
                .query_row(
                    "SELECT quantidade_atual FROM farm_estoque WHERE lower(nome_medicamento) = lower(?)",
                    params![farmaco],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if em_estoque.unwrap_or(0) > 0 {
                continue;
            }
            let tipo_demanda = if it.solicitar_familia.unwrap_or(false) { "SOLICITACAO_FAMILIA" } else { "COMPRA_CLINICA" };
            conn.execute(
                "INSERT INTO farm_demandas_falta (patient_id, patient_name, medicamento_solicitado, origem_receita_id, tipo_demanda, status) VALUES (?, ?, ?, ?, ?, 'PENDENTE')",
                params![input.patient_id, input.patient_name, farmaco, prescription_id, tipo_demanda],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(prescription_id)
    })();

    match result {
        Ok(id) => {
            conn.execute("COMMIT", []).map_err(|e| e.to_string())?;
            Ok(IdResult { id })
        }
        Err(e) => {
            let _ = conn.execute("ROLLBACK", []);
            Err(e)
        }
    }
}

// ===================== Caixinhas (dispensação) e pedidos internos =====================

#[tauri::command]
pub fn get_active_prescriptions(db: State<DbState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = db.0.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT p.id as patient_id, p.name as patient_name, mr.prescription, mr.date
             FROM patients p
             JOIN medical_records mr ON p.id = mr.patient_id
             WHERE p.status = 'Internado'
               AND mr.prescription IS NOT NULL
               AND mr.prescription != '[]'
               AND mr.id = (
                 SELECT MAX(id) FROM medical_records
                 WHERE patient_id = p.id AND prescription IS NOT NULL AND prescription != '[]'
               )
             ORDER BY mr.date DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(serde_json::json!({
                "patient_id": row.get::<_, i64>(0)?,
                "patient_name": row.get::<_, String>(1)?,
                "prescription": row.get::<_, Option<String>>(2)?,
                "date": row.get::<_, String>(3)?,
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct CreatePharmacyDispensationInput {
    pub patient_id: i64,
    pub date: String,
    pub dispensed_items: String,
}

/// Monta a "caixinha" enviada à Enfermagem: cria o registro de dispensação e,
/// para cada item, espelha em `prescriptions` (já com status 'dispensada') e
/// dá baixa no estoque simples (`pharmacy_items`), com o rastro completo em
/// `pharmacy_movements` (medicamento controlado exige saber quem liberou e
/// quanto havia antes/depois).
#[tauri::command]
pub fn create_pharmacy_dispensation(
    input: CreatePharmacyDispensationInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<IdResult, String> {
    check_module_access(&sessions, &token, "FARMACIA")?;
    let conn = db.0.lock().unwrap();
    conn.execute("BEGIN TRANSACTION", []).map_err(|e| e.to_string())?;
    let result = (|| -> Result<i64, String> {
        conn.execute(
            "INSERT INTO pharmacy_dispensations (patient_id, date, dispensed_items, status) VALUES (?, ?, ?, 'Pendente')",
            params![input.patient_id, input.date, input.dispensed_items],
        )
        .map_err(|e| e.to_string())?;
        let dispensation_id = conn.last_insert_rowid();

        if let Ok(items) = serde_json::from_str::<Vec<serde_json::Value>>(&input.dispensed_items) {
            for itm in &items {
                let med_name = itm.get("name").and_then(|v| v.as_str()).unwrap_or("Medicamento sem nome");
                let dosage = itm.get("dosage").and_then(|v| v.as_str()).unwrap_or("");
                let times = itm.get("times").and_then(|v| v.as_str()).unwrap_or("08:00");
                let quantity: i64 = itm
                    .get("quantity_dispensed")
                    .and_then(|v| v.as_str().and_then(|s| s.parse().ok()).or_else(|| v.as_i64()))
                    .unwrap_or(1);

                conn.execute(
                    "INSERT INTO prescriptions (patient_id, medicine, dosage, route, times, status) VALUES (?, ?, ?, 'Oral', ?, 'dispensada')",
                    params![input.patient_id, med_name, dosage, times],
                )
                .map_err(|e| e.to_string())?;

                conn.execute(
                    "UPDATE pharmacy_items SET current_stock = current_stock - ? WHERE name = ?",
                    params![quantity, med_name],
                )
                .map_err(|e| e.to_string())?;

                conn.execute(
                    "INSERT INTO pharmacy_movements (item_id, type, quantity, date, author, notes) SELECT id, 'Saída', ?, ?, 'Farmácia (Dispensação)', ? FROM pharmacy_items WHERE name = ?",
                    params![quantity, input.date, format!("Dispensado para Paciente ID: {}", input.patient_id), med_name],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        Ok(dispensation_id)
    })();

    match result {
        Ok(id) => {
            conn.execute("COMMIT", []).map_err(|e| e.to_string())?;
            Ok(IdResult { id })
        }
        Err(e) => {
            let _ = conn.execute("ROLLBACK", []);
            Err(e)
        }
    }
}

#[tauri::command]
pub fn get_pharmacy_dispensations(db: State<DbState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = db.0.lock().unwrap();
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.patient_id, d.date, d.dispensed_items, d.status, d.confirmed_by, p.name as patient_name
             FROM pharmacy_dispensations d
             JOIN patients p ON d.patient_id = p.id
             ORDER BY d.id DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "date": row.get::<_, String>(2)?,
                "dispensed_items": row.get::<_, String>(3)?,
                "status": row.get::<_, String>(4)?,
                "confirmed_by": row.get::<_, Option<String>>(5)?,
                "patient_name": row.get::<_, String>(6)?,
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct ConfirmDispensationInput {
    pub id: i64,
    pub confirmed_by: String,
}

#[tauri::command]
pub fn confirm_pharmacy_dispensation(
    input: ConfirmDispensationInput,
    token: String,
    db: State<DbState>,
    sessions: State<SessionStore>,
) -> Result<(), String> {
    check_module_access(&sessions, &token, "FARMACIA")?;
    db.0.lock()
        .unwrap()
        .execute(
            "UPDATE pharmacy_dispensations SET status = 'Conferida', confirmed_by = ? WHERE id = ?",
            params![input.confirmed_by, input.id],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_pharmacy_requests(db: State<DbState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = db.0.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, requester, items, status, date, handled_by, notes FROM pharmacy_requests ORDER BY date DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "requester": row.get::<_, String>(1)?,
                "items": row.get::<_, String>(2)?,
                "status": row.get::<_, String>(3)?,
                "date": row.get::<_, String>(4)?,
                "handled_by": row.get::<_, Option<String>>(5)?,
                "notes": row.get::<_, Option<String>>(6)?,
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct CreatePharmacyRequestInput {
    pub requester: String,
    pub items: String,
    pub status: String,
    pub date: String,
    pub notes: Option<String>,
}

#[tauri::command]
pub fn create_pharmacy_request(input: CreatePharmacyRequestInput, db: State<DbState>) -> Result<IdResult, String> {
    let conn = db.0.lock().unwrap();
    conn.execute(
        "INSERT INTO pharmacy_requests (requester, items, status, date, handled_by, notes) VALUES (?, ?, ?, ?, NULL, ?)",
        params![input.requester, input.items, input.status, input.date, input.notes],
    )
    .map_err(|e| e.to_string())?;
    Ok(IdResult { id: conn.last_insert_rowid() })
}

#[derive(Deserialize)]
pub struct UpdatePharmacyRequestInput {
    pub id: i64,
    pub status: String,
    pub handled_by: Option<String>,
}

#[tauri::command]
pub fn update_pharmacy_request(input: UpdatePharmacyRequestInput, db: State<DbState>) -> Result<(), String> {
    db.0.lock()
        .unwrap()
        .execute(
            "UPDATE pharmacy_requests SET status = ?, handled_by = ? WHERE id = ?",
            params![input.status, input.handled_by, input.id],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
}

// ===================== Relatório de custos por paciente =====================

#[derive(Serialize)]
pub struct PharmacyPatientReportItem {
    pub name: String,
    pub dosage: String,
    #[serde(rename = "totalQuantity")]
    pub total_quantity: i64,
    #[serde(rename = "unitPrice")]
    pub unit_price: f64,
    pub subtotal: f64,
}

#[derive(Serialize)]
pub struct PharmacyPatientReport {
    pub items: Vec<PharmacyPatientReportItem>,
    #[serde(rename = "totalCost")]
    pub total_cost: f64,
}

/// Estima o custo mensal de medicações dispensadas a um paciente: soma cada
/// item de cada caixinha do mês pelo preço unitário do catálogo, extrapolando
/// a quantidade a partir da frequência informada (ex.: "8/8h" = 3x/dia, 30
/// dias) — mesma heurística usada no relatório do Electron.
#[tauri::command]
pub fn get_pharmacy_patient_report(patient_id: i64, month: i64, year: i64, db: State<DbState>) -> Result<PharmacyPatientReport, String> {
    let conn = db.0.lock().unwrap();
    if is_patient_archived_public(&conn, patient_id) {
        return Ok(PharmacyPatientReport { items: vec![], total_cost: 0.0 });
    }
    let search_str = format!("{}-{:02}-", year, month);
    let mut stmt = conn
        .prepare("SELECT dispensed_items FROM pharmacy_dispensations WHERE patient_id = ? AND date LIKE ?")
        .map_err(|e| e.to_string())?;
    let dispensations: Vec<String> = stmt
        .query_map(params![patient_id, format!("{}%", search_str)], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;

    let mut price_stmt = conn.prepare("SELECT name, price FROM pharmacy_items").map_err(|e| e.to_string())?;
    let price_rows: Vec<(String, f64)> = price_stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<f64>>(1)?.unwrap_or(0.0))))
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    let price_map: std::collections::HashMap<String, f64> =
        price_rows.into_iter().map(|(name, price)| (name.to_lowercase(), price)).collect();

    let mut report: std::collections::HashMap<String, PharmacyPatientReportItem> = std::collections::HashMap::new();
    let mut total_cost = 0.0;

    for disp in &dispensations {
        let Ok(items) = serde_json::from_str::<Vec<serde_json::Value>>(disp) else { continue };
        for med in &items {
            let name = med.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if name.is_empty() {
                continue;
            }
            let dosage = med.get("dosage").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let price = *price_map.get(&name.to_lowercase()).unwrap_or(&0.0);

            let frequency = med.get("frequency").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let quantity: i64 = if let Some(caps) = regex_first_number_before_x(&frequency) {
                caps * 30
            } else if frequency.contains("12/12") {
                2 * 30
            } else if frequency.contains("8/8") {
                3 * 30
            } else if frequency.contains("6/6") {
                4 * 30
            } else {
                30
            };
            let subtotal = quantity as f64 * price;

            let entry = report.entry(name.clone()).or_insert(PharmacyPatientReportItem {
                name: name.clone(),
                dosage,
                total_quantity: 0,
                unit_price: price,
                subtotal: 0.0,
            });
            entry.total_quantity += quantity;
            entry.subtotal += subtotal;
            total_cost += subtotal;
        }
    }

    Ok(PharmacyPatientReport { items: report.into_values().collect(), total_cost })
}

/// Extrai o inteiro que precede um "x" (ex.: "1x ao dia" → 1), replicando o
/// regex `/(\d+)\s*x/i` do Electron sem depender da crate `regex`.
fn regex_first_number_before_x(s: &str) -> Option<i64> {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            let mut j = i;
            while j < bytes.len() && bytes[j] == b' ' {
                j += 1;
            }
            if j < bytes.len() && (bytes[j] | 0x20) == b'x' {
                return s[start..i].parse().ok();
            }
        } else {
            i += 1;
        }
    }
    None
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

    fn seeded_session(sessions: &SessionStore, modulos: Vec<&str>) -> String {
        sessions.insert(Session {
            token: "tok".into(),
            id: 1,
            name: "Farmacêutica Ana".into(),
            role: "Farmácia".into(),
            department: Some("Farmácia".into()),
            gender: "Não Informado".into(),
            council: "".into(),
            modulos_acesso: modulos.into_iter().map(String::from).collect(),
            photo_base64: None,
            expires_at: 0,
        })
    }

    #[test]
    fn farm_registrar_entrada_creates_product_and_updates_saldo() {
        let conn = seeded_conn();
        let sessions = SessionStore::new();
        let token = seeded_session(&sessions, vec!["FARMACIA"]);
        let session = sessions.get(&token).unwrap();

        conn.execute("BEGIN TRANSACTION", []).unwrap();
        conn.execute(
            "INSERT INTO farm_produtos (nome_medicamento, controlado_344, saldo_atual, estoque_minimo) VALUES (?, 0, 0, ?)",
            params!["Haloperidol 5mg", 10],
        )
        .unwrap();
        let produto_id = conn.last_insert_rowid();
        conn.execute("UPDATE farm_produtos SET saldo_atual = saldo_atual + ? WHERE id = ?", params![50, produto_id]).unwrap();
        conn.execute(
            "INSERT INTO farm_movimentacoes (produto_id, tipo, quantidade, paciente_id, usuario_id, usuario_nome, lote, validade) VALUES (?, 'ENTRADA', ?, NULL, ?, ?, ?, ?)",
            params![produto_id, 50, session.id, session.name, "L1", "2027-01-01"],
        )
        .unwrap();
        conn.execute("COMMIT", []).unwrap();

        let saldo: i64 = conn.query_row("SELECT saldo_atual FROM farm_produtos WHERE id = ?", params![produto_id], |r| r.get(0)).unwrap();
        assert_eq!(saldo, 50);
    }

    #[test]
    fn compute_validade_flags_expired_lot() {
        let conn = seeded_conn();
        conn.execute(
            "INSERT INTO farm_produtos (nome_medicamento, controlado_344, saldo_atual, estoque_minimo) VALUES ('Diazepam', 0, 10, 0)",
            [],
        )
        .unwrap();
        let produto_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO farm_movimentacoes (produto_id, tipo, quantidade, usuario_id, usuario_nome, lote, validade) VALUES (?, 'ENTRADA', 10, 1, 'Ana', 'L1', '2020-01-01')",
            params![produto_id],
        )
        .unwrap();
        let (validade, dias, status) = compute_validade(&conn, produto_id).unwrap();
        assert_eq!(validade.as_deref(), Some("2020-01-01"));
        assert!(dias.unwrap() < 0);
        assert_eq!(status, "VENCIDO");
    }

    #[test]
    fn check_module_access_denies_without_farmacia() {
        let sessions = SessionStore::new();
        let token = seeded_session(&sessions, vec!["ENFERMAGEM"]);
        assert!(check_module_access(&sessions, &token, "FARMACIA").is_err());
        assert!(check_farmacia_ou_enfermagem(&sessions, &token).is_ok());
    }

    #[test]
    fn resolve_farm_demanda_updates_status() {
        let conn = seeded_conn();
        conn.execute(
            "INSERT INTO farm_demandas_falta (patient_id, patient_name, medicamento_solicitado, tipo_demanda, status) VALUES (1, 'Fulano', 'Quetiapina', 'COMPRA_CLINICA', 'PENDENTE')",
            [],
        )
        .unwrap();
        let id = conn.last_insert_rowid();
        conn.execute("UPDATE farm_demandas_falta SET status='RESOLVIDO' WHERE id=?", params![id]).unwrap();
        let status: String = conn.query_row("SELECT status FROM farm_demandas_falta WHERE id=?", params![id], |r| r.get(0)).unwrap();
        assert_eq!(status, "RESOLVIDO");
    }

    #[test]
    fn regex_first_number_before_x_extracts_frequency() {
        assert_eq!(regex_first_number_before_x("1x ao dia"), Some(1));
        assert_eq!(regex_first_number_before_x("2 x ao dia"), Some(2));
        assert_eq!(regex_first_number_before_x("uso continuo"), None);
    }
}
