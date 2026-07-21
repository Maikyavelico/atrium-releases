use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub struct DbState(pub Mutex<Connection>);

const APP_DATA_DIR_NAME: &str = "ClinicaAlpha";
const DB_SUBDIR_NAME: &str = "ServidorClinica";

/// Mesmo diretório usado pelo Electron: userData = path.join(app.getPath('appData'), 'ClinicaAlpha'),
/// e o banco fica em path.join(userData, 'ServidorClinica', 'clinica.db') (ver electron/main.cjs).
/// app.path().app_data_dir() do Tauri resolve para %APPDATA%\<identifier> (com.atrium.gestaoclinica),
/// que NÃO é o caminho do Electron — por isso usamos só o pai desse diretório (o roaming %APPDATA%
/// em si) como base e montamos "ClinicaAlpha/ServidorClinica" manualmente, preservando o caminho
/// exato para não perder acesso ao banco já gravado pelos usuários.
pub(crate) fn user_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let identifier_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("não foi possível resolver o diretório de dados do Tauri: {e}"))?;
    let roaming_base = identifier_dir
        .parent()
        .ok_or_else(|| "app_data_dir do Tauri sem diretório pai".to_string())?
        .to_path_buf();
    Ok(roaming_base.join(APP_DATA_DIR_NAME))
}

pub(crate) fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(user_data_dir(app)?.join(DB_SUBDIR_NAME))
}

/// Abre (ou cria) o clinica.db. Se só existir o clinica.db.enc (checkpoint cifrado
/// deixado pelo Electron num fechamento limpo) e não houver clinica.db em texto
/// plano, é um erro explícito — abrir aqui criaria um banco novo vazio e mascararia
/// a perda de acesso aos dados reais. A rotina de decifragem (AES-256-GCM + DPAPI)
/// ainda não foi portada para o lado Rust; até lá, feche o Electron normalmente
/// (checkpoint limpo) e abra-o pelo menos uma vez antes de rodar via Tauri, ou
/// decifre manualmente o .enc antes de usar esta build.
pub fn open_connection(app: &AppHandle) -> Result<Connection, String> {
    let dir = app_data_dir(app)?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("não foi possível criar o diretório de dados em {dir:?}: {e}"))?;

    let db_path = dir.join("clinica.db");
    let enc_path = dir.join("clinica.db.enc");

    if !db_path.exists() && enc_path.exists() {
        return Err(format!(
            "clinica.db não encontrado, mas existe um checkpoint cifrado em {:?}. \
             A decifragem AES-256-GCM/DPAPI ainda não foi portada para Rust — abra o \
             Electron normalmente uma vez para restaurar o clinica.db em texto plano \
             antes de rodar via Tauri.",
            enc_path
        ));
    }

    let conn = Connection::open(&db_path)
        .map_err(|e| format!("falha ao abrir clinica.db em {db_path:?}: {e}"))?;
    init_schema(&conn)?;
    seed_admin(&conn);
    Ok(conn)
}

/// Equivalente ao seed do admin inicial em main.cjs: cria login "admin" /
/// senha "Admin@2026" na primeira execução, se nenhum colaborador com
/// systemLogin ainda existir.
pub(crate) fn seed_admin(conn: &Connection) {
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM collaborators WHERE form_data LIKE '%systemLogin%'",
            [],
            |row| row.get(0),
        )
        .unwrap_or(1); // em caso de erro, não tenta semear (evita duplicar admin)
    if count != 0 {
        return;
    }

    let default_password = "Admin@2026";
    let hashed = crate::auth::hash_password(default_password);
    let form_data = serde_json::json!({
        "nome": "Administrador", "cpf": "", "rg": "", "dataNascimento": "", "genero": "", "estadoCivil": "", "nomeMae": "",
        "telefone": "", "email": "", "emailCorp": "",
        "cep": "", "logradouro": "", "numero": "", "complemento": "", "bairro": "", "cidade": "", "uf": "",
        "cargo": "Diretor", "departamento": "Diretoria", "responsavelSetor": true, "tipoContrato": "", "cargaHoraria": "", "salario": "", "dataAdmissao": "",
        "banco": "", "agencia": "", "conta": "", "tipoConta": "", "chavePix": "",
        "registroConselho": "", "ufConselho": "", "especialidade": "",
        "hasSystemAccess": true, "systemLogin": "admin", "systemPassword": "", "confirmPassword": ""
    })
    .to_string();

    let result = conn.execute(
        "INSERT INTO collaborators (name, role, department, status, phone, email, form_data, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params!["Administrador", "Diretor", "Diretoria", "Ativo", "", "", form_data, hashed],
    );
    if result.is_ok() {
        log::info!("[SISTEMA] Administrador inicial criado. Login: admin | Senha: Admin@2026 — Troque após o primeiro acesso.");
    }
}

pub(crate) fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute(
        "CREATE TABLE IF NOT EXISTS collaborators (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            role TEXT NOT NULL,
            department TEXT,
            status TEXT,
            phone TEXT,
            email TEXT,
            form_data TEXT,
            password_hash TEXT,
            modulos_acesso TEXT,
            photo_base64 TEXT,
            pin_arquivo TEXT
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela collaborators: {e}"))?;

    // Migrações leves — replicam os `ALTER TABLE ... ADD COLUMN` idempotentes do
    // main.cjs; erro (coluna já existe) é ignorado de propósito.
    for stmt in [
        "ALTER TABLE collaborators ADD COLUMN password_hash TEXT",
        "ALTER TABLE collaborators ADD COLUMN modulos_acesso TEXT",
        "ALTER TABLE collaborators ADD COLUMN photo_base64 TEXT",
        "ALTER TABLE collaborators ADD COLUMN pin_arquivo TEXT",
        "ALTER TABLE collaborators ADD COLUMN contract_type TEXT",
        "ALTER TABLE collaborators ADD COLUMN base_salary REAL",
        "ALTER TABLE collaborators ADD COLUMN admission_date TEXT",
        "ALTER TABLE collaborators ADD COLUMN transport_allowance REAL",
        "ALTER TABLE collaborators ADD COLUMN unhealthiness_bonus REAL",
        "ALTER TABLE collaborators ADD COLUMN night_shift_bonus REAL",
        "ALTER TABLE collaborators ADD COLUMN fixed_bonus REAL",
        "ALTER TABLE collaborators ADD COLUMN bank_code TEXT",
        "ALTER TABLE collaborators ADD COLUMN agency TEXT",
        "ALTER TABLE collaborators ADD COLUMN account_number TEXT",
        "ALTER TABLE collaborators ADD COLUMN account_type TEXT",
        "ALTER TABLE collaborators ADD COLUMN pix_key TEXT",
    ] {
        let _ = conn.execute(stmt, []);
    }

    conn.execute(
        "CREATE TABLE IF NOT EXISTS patients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            date TEXT NOT NULL,
            status TEXT NOT NULL,
            cpf TEXT,
            rg TEXT,
            patient_cep TEXT,
            patient_street TEXT,
            patient_number TEXT,
            patient_neighborhood TEXT,
            patient_city TEXT,
            patient_state TEXT,
            resp_name TEXT,
            resp_cpf TEXT,
            resp_rg TEXT,
            resp_phone TEXT,
            resp_phone_fixed TEXT,
            resp_cep TEXT,
            resp_street TEXT,
            resp_number TEXT,
            resp_neighborhood TEXT,
            resp_city TEXT,
            resp_state TEXT,
            resp_parentesco TEXT,
            alta_type TEXT,
            modality TEXT,
            health_plan TEXT,
            health_plan_card TEXT,
            health_plan_validity TEXT,
            birth_date TEXT,
            father_name TEXT,
            mother_name TEXT,
            sex TEXT
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela patients: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS medical_profiles (
            patient_id INTEGER PRIMARY KEY,
            cid_hd TEXT,
            internment_history TEXT,
            internment_type TEXT,
            treatment_type TEXT,
            allergies TEXT,
            comorbidities TEXT,
            risk_alerts TEXT,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela medical_profiles: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS social_contacts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            relationship TEXT NOT NULL,
            phone TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela social_contacts: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS medical_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            date TEXT NOT NULL,
            notes TEXT,
            type TEXT NOT NULL,
            complaint TEXT,
            cid TEXT,
            prescription TEXT,
            exams TEXT,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela medical_records: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS evolutions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER NOT NULL,
            author TEXT NOT NULL,
            role TEXT NOT NULL,
            subjective TEXT,
            objective TEXT,
            assessment TEXT,
            plan TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela evolutions: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS medical_evolution_addendums (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            evolution_id INTEGER NOT NULL,
            autor_id INTEGER,
            autor_nome TEXT NOT NULL,
            texto TEXT NOT NULL,
            data_hora TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(evolution_id) REFERENCES evolutions(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela medical_evolution_addendums: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS vitals_daily (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            date TEXT NOT NULL,
            manha_pa TEXT, manha_o2 TEXT, manha_bpm TEXT, manha_temp TEXT, manha_hgt TEXT,
            tarde_pa TEXT, tarde_o2 TEXT, tarde_bpm TEXT, tarde_temp TEXT, tarde_hgt TEXT,
            noite_pa TEXT, noite_o2 TEXT, noite_bpm TEXT, noite_temp TEXT, noite_hgt TEXT,
            finalized INTEGER DEFAULT 0,
            FOREIGN KEY(patient_id) REFERENCES patients(id),
            UNIQUE(patient_id, date)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela vitals_daily: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS prescriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            medicine TEXT NOT NULL,
            dosage TEXT NOT NULL,
            route TEXT NOT NULL,
            times TEXT NOT NULL,
            status TEXT DEFAULT 'dispensada',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela prescriptions: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS administrations_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            prescription_id INTEGER,
            patient_id INTEGER,
            date TEXT NOT NULL,
            time TEXT NOT NULL,
            status TEXT NOT NULL,
            observation TEXT,
            administered_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(prescription_id) REFERENCES prescriptions(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela administrations_log: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS trichotomies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            author TEXT NOT NULL,
            notes TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela trichotomies: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS nursing_alerts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            message TEXT NOT NULL,
            target_sector TEXT NOT NULL,
            author TEXT NOT NULL,
            status TEXT DEFAULT 'active',
            resolved_by TEXT,
            resolved_at TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela nursing_alerts: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS special_prescriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            patient_name TEXT,
            patient_address TEXT,
            tipo TEXT NOT NULL,
            items TEXT,
            buyer_name TEXT, buyer_rg TEXT, buyer_orgao TEXT, buyer_phone TEXT, buyer_address TEXT,
            prescriber_name TEXT, prescriber_crm TEXT,
            status TEXT DEFAULT 'Emitida',
            created_at TEXT DEFAULT (datetime('now','localtime')),
            created_by INTEGER,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela special_prescriptions: {e}"))?;
    let _ = conn.execute("CREATE INDEX IF NOT EXISTS idx_special_presc_patient ON special_prescriptions(patient_id)", []);

    conn.execute(
        "CREATE TABLE IF NOT EXISTS farm_estoque (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome_medicamento TEXT NOT NULL,
            quantidade_atual INTEGER DEFAULT 0
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela farm_estoque: {e}"))?;
    // Seed de medicamentos psiquiátricos comuns (só se vazio), igual ao Electron.
    let farm_estoque_count: i64 = conn.query_row("SELECT COUNT(*) FROM farm_estoque", [], |r| r.get(0)).unwrap_or(1);
    if farm_estoque_count == 0 {
        for (nome, qtd) in [
            ("Haloperidol 5mg", 120), ("Diazepam 10mg", 80), ("Clonazepam 2mg", 60),
            ("Risperidona 2mg", 40), ("Quetiapina 25mg", 0), ("Clorpromazina 100mg", 30),
            ("Fluoxetina 20mg", 0), ("Carbamazepina 200mg", 25),
        ] {
            let _ = conn.execute(
                "INSERT INTO farm_estoque (nome_medicamento, quantidade_atual) VALUES (?, ?)",
                rusqlite::params![nome, qtd],
            );
        }
    }

    conn.execute(
        "CREATE TABLE IF NOT EXISTS farm_demandas_falta (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            patient_name TEXT,
            medicamento_solicitado TEXT NOT NULL,
            origem_receita_id INTEGER,
            tipo_demanda TEXT NOT NULL CHECK(tipo_demanda IN ('COMPRA_CLINICA','SOLICITACAO_FAMILIA')),
            status TEXT DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','RESOLVIDO')),
            created_at TEXT DEFAULT (datetime('now','localtime'))
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela farm_demandas_falta: {e}"))?;
    let _ = conn.execute("CREATE INDEX IF NOT EXISTS idx_demanda_tipo ON farm_demandas_falta(tipo_demanda, status)", []);

    conn.execute(
        "CREATE TABLE IF NOT EXISTS farm_produtos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome_medicamento TEXT NOT NULL UNIQUE,
            controlado_344 INTEGER NOT NULL DEFAULT 0,
            saldo_atual INTEGER NOT NULL DEFAULT 0,
            estoque_minimo INTEGER NOT NULL DEFAULT 0
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela farm_produtos: {e}"))?;
    for stmt in [
        "ALTER TABLE farm_produtos ADD COLUMN tipo TEXT DEFAULT 'Medicamento'",
        "ALTER TABLE farm_produtos ADD COLUMN principio_ativo TEXT",
        "ALTER TABLE farm_produtos ADD COLUMN laboratorio TEXT",
        "ALTER TABLE farm_produtos ADD COLUMN codigo_barras TEXT",
        "ALTER TABLE farm_produtos ADD COLUMN concentracao TEXT",
        "ALTER TABLE farm_produtos ADD COLUMN forma_farmaceutica TEXT",
        "ALTER TABLE farm_produtos ADD COLUMN via_administracao TEXT",
        "ALTER TABLE farm_produtos ADD COLUMN custo_unitario REAL DEFAULT 0",
    ] {
        let _ = conn.execute(stmt, []);
    }

    conn.execute(
        "CREATE TABLE IF NOT EXISTS farm_movimentacoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            produto_id INTEGER NOT NULL,
            tipo TEXT NOT NULL CHECK(tipo IN ('ENTRADA','SAIDA_PACIENTE','PERDA_VENCIMENTO')),
            quantidade INTEGER NOT NULL,
            paciente_id INTEGER,
            usuario_id INTEGER NOT NULL,
            usuario_nome TEXT NOT NULL,
            data_hora TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(produto_id) REFERENCES farm_produtos(id),
            FOREIGN KEY(paciente_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela farm_movimentacoes: {e}"))?;
    let _ = conn.execute("ALTER TABLE farm_movimentacoes ADD COLUMN lote TEXT", []);
    let _ = conn.execute("ALTER TABLE farm_movimentacoes ADD COLUMN validade TEXT", []);
    let _ = conn.execute("CREATE INDEX IF NOT EXISTS idx_farm_mov_produto ON farm_movimentacoes(produto_id)", []);

    conn.execute(
        "CREATE TABLE IF NOT EXISTS pharmacy_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            type TEXT NOT NULL,
            unit TEXT NOT NULL,
            active_principle TEXT,
            pharmaceutical_form TEXT,
            administration_route TEXT,
            batch TEXT,
            expiration_date TEXT,
            manufacturer TEXT,
            barcode TEXT,
            price REAL DEFAULT 0,
            min_stock INTEGER NOT NULL DEFAULT 0,
            current_stock INTEGER NOT NULL DEFAULT 0
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela pharmacy_items: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS pharmacy_movements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            date TEXT NOT NULL,
            author TEXT NOT NULL,
            notes TEXT,
            FOREIGN KEY(item_id) REFERENCES pharmacy_items(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela pharmacy_movements: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS pharmacy_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            requester TEXT NOT NULL,
            items TEXT NOT NULL,
            status TEXT NOT NULL,
            date TEXT NOT NULL,
            handled_by TEXT,
            notes TEXT
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela pharmacy_requests: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS pharmacy_dispensations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            dispensed_items TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Enviada',
            confirmed_by TEXT,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela pharmacy_dispensations: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS clinica_dados (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT,
            cnpj TEXT,
            razao_social TEXT,
            endereco TEXT,
            telefone TEXT,
            responsavel_admin TEXT,
            crm_responsavel TEXT
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela clinica_dados: {e}"))?;

    // ===================== RH — Ponto / Escalas / Atestados =====================

    conn.execute(
        "CREATE TABLE IF NOT EXISTS work_schedules (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT,
            type TEXT,
            created_at TEXT
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela work_schedules: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS time_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            collaborator_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            entry_morning TEXT,
            exit_morning TEXT,
            entry_afternoon TEXT,
            exit_afternoon TEXT,
            entry_night TEXT,
            exit_night TEXT,
            total_hours REAL,
            status TEXT DEFAULT 'Pendente',
            notes TEXT,
            signed_file_name TEXT,
            signed_file_data TEXT,
            signed_file_type TEXT,
            signed_at TEXT,
            signed_by TEXT,
            record_type TEXT DEFAULT 'TRABALHO',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            archived INTEGER DEFAULT 0,
            UNIQUE(collaborator_id, date)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela time_records: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS ponto_justifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            collaborator_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            type TEXT NOT NULL,
            reason TEXT,
            approved INTEGER DEFAULT 0,
            approved_by TEXT,
            approved_at TEXT,
            created_by TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela ponto_justifications: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS medical_certificates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            collaborator_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            start_date TEXT,
            end_date TEXT,
            diagnosis TEXT,
            crm TEXT,
            doctor_name TEXT,
            file_name TEXT,
            file_data TEXT,
            file_type TEXT,
            approved INTEGER DEFAULT 0,
            approved_by TEXT,
            notes TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela medical_certificates: {e}"))?;

    // ===================== Internação — Nova Admissão =====================

    conn.execute(
        "CREATE TABLE IF NOT EXISTS rooms (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela rooms: {e}"))?;

    // Não semeada (igual ao Electron) — depende de uma tela de gestão de
    // quartos/leitos que ainda não existe em src/pages (nenhum resultado para
    // "rooms|beds" fora de Monitoria.tsx e NovaAdmissaoStepper.tsx, ambos
    // apenas consumidores). get_leitos_livres retorna vazio até essa tela
    // (ou um seed manual) popular rooms/beds.
    conn.execute(
        "CREATE TABLE IF NOT EXISTS beds (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            room_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            status TEXT DEFAULT 'LIVRE',
            patient_id INTEGER
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela beds: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS fin_convenios (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            ans TEXT,
            tabela_taxas TEXT,
            dias_repasse INTEGER DEFAULT 30,
            status TEXT DEFAULT 'Ativo',
            valor_diaria_global NUMERIC DEFAULT 0,
            data_reajuste_anual TEXT
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela fin_convenios: {e}"))?;
    // Seed idempotente das operadoras (igual ao Electron) — sem isso o combo
    // "Convênio" da admissão fica permanentemente vazio.
    let fin_convenios_count: i64 = conn.query_row("SELECT COUNT(*) FROM fin_convenios", [], |r| r.get(0)).unwrap_or(1);
    if fin_convenios_count == 0 {
        for nome in [
            "AMIL", "Bradesco Saúde", "Unimed", "SulAmérica", "Hapvida",
            "NotreDame Intermédica", "Prevent Senior", "Porto Seguro Saúde", "Cassi", "Saúde Caixa",
        ] {
            let _ = conn.execute("INSERT INTO fin_convenios (nome, status) VALUES (?, 'Ativo')", rusqlite::params![nome]);
        }
    }

    conn.execute(
        "CREATE TABLE IF NOT EXISTS fin_responsaveis (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            cpf TEXT NOT NULL,
            email TEXT NOT NULL,
            celular TEXT NOT NULL,
            cep TEXT NOT NULL,
            logradouro TEXT NOT NULL,
            numero TEXT NOT NULL,
            bairro TEXT NOT NULL,
            cidade TEXT NOT NULL,
            estado TEXT NOT NULL,
            created_at TEXT DEFAULT (datetime('now','localtime'))
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela fin_responsaveis: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS fin_contratos_internacao (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            admission_id INTEGER,
            patient_id INTEGER,
            responsavel_financeiro_id INTEGER,
            modalidade TEXT NOT NULL CHECK(modalidade IN ('PARTICULAR','CONVENIO')),
            convenio_id INTEGER REFERENCES fin_convenios(id),
            valor_base NUMERIC NOT NULL DEFAULT 0,
            dia_vencimento INTEGER,
            tipo_internacao TEXT CHECK(tipo_internacao IN ('VOLUNTARIA','INVOLUNTARIA')),
            status TEXT DEFAULT 'Ativo' CHECK(status IN ('Ativo','Encerrado')),
            created_at TEXT DEFAULT (datetime('now','localtime')),
            updated_at TEXT
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela fin_contratos_internacao: {e}"))?;
    let _ = conn.execute("CREATE INDEX IF NOT EXISTS idx_contrato_admission ON fin_contratos_internacao(admission_id)", []);
    let _ = conn.execute("CREATE INDEX IF NOT EXISTS idx_contrato_resp ON fin_contratos_internacao(responsavel_financeiro_id)", []);

    conn.execute(
        "CREATE TABLE IF NOT EXISTS patient_documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            type TEXT NOT NULL,
            created_at TEXT NOT NULL,
            data TEXT NOT NULL,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela patient_documents: {e}"))?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS patient_photos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_id INTEGER,
            file_path TEXT NOT NULL,
            type TEXT NOT NULL,
            date_added TEXT NOT NULL,
            FOREIGN KEY(patient_id) REFERENCES patients(id)
        )",
        [],
    )
    .map_err(|e| format!("falha ao criar tabela patient_photos: {e}"))?;

    Ok(())
}
