# Migração Electron → Tauri v2 — Progresso

Migração incremental, lote a lote, sempre com o Electron continuando 100%
funcional em paralelo até o último lote ser concluído. Cada lote porta um
grupo de canais IPC de `electron/main.cjs` para comandos Rust nativos em
`src-tauri/src/`, com o `src/utils/tauriClient.ts` mapeando canal → comando.

Convenção de nomes: canal Electron (`kebab-case`) → comando Rust
(`snake_case`) → argumento JS que o Tauri espera (`camelCase`, conversão
automática do `#[tauri::command]`, confirmada em
`tauri-macros-2.6.3/src/command/wrapper.rs`).

## Lote 0 — Scaffold (concluído)

- `src-tauri/` inicializado (`tauri init`), ícones reais do ATRIUM,
  `tauri.conf.json` configurado (productName, identifier, frontendDist,
  devUrl).
- Scripts `tauri`/`tauri:dev`/`tauri:build` adicionados ao `package.json`
  sem alterar os scripts do Electron.
- Validado: `cargo check`, `tsc -b`, `vite build`, `tauri build --debug --no-bundle`.

## Lote 1 — Autenticação, Sessão e Configurações (concluído)

**Rust** (`src-tauri/src/auth.rs`, `db.rs`, `commands.rs`):
- `login_user`, `logout_user`, `get_current_session`, `verify_my_password`
- `get_clinica_dados`, `save_clinica_dados`
- Hash de senha scrypt compatível byte a byte com `crypto.scryptSync` do
  Electron (mesmo formato `scrypt$N$r$p$salt$hash`, incluindo o detalhe de
  que o salt usado no scrypt é a *string* hex, não os bytes decodificados —
  bug pego por teste cruzado contra hash gerado pelo Node antes de ir para
  produção).
- Sessões token-based (`uuid` v4) em `HashMap` com TTL de 8h, mesma política
  do `sessions` Map do Electron.
- `clinica.db` aberto do mesmo caminho do Electron
  (`%APPDATA%\ClinicaAlpha\clinica.db`) — os dois backends convivem.

**Pendência conhecida:** a criptografia em repouso (AES-256-GCM + DPAPI via
`safeStorage`, que cifra `clinica.db` → `clinica.db.enc` no fechamento
limpo do Electron) ainda não foi portada para Rust. Guard explícito em
`db.rs::open_connection` evita abrir um banco vazio silenciosamente se só
existir o `.enc` sem o `.db` em texto plano.

**Frontend** (`src/utils/tauriClient.ts`, `ipc.ts`):
- `getIpc()` detecta Tauri (`isTauri()`) → Electron (`window.api`) → rede LAN
  (`apiClient`), nessa ordem.
- Canal ainda não portado lança erro explícito em vez de falhar silencioso.

**Validado:** `cargo test` (hash cross-checado com Node), `cargo check`,
`tsc -b`, `tauri dev` rodando de verdade (log confirmou init do banco +
seed do admin em ambiente real).

## Lote 2 — Módulo de Pacientes (concluído)

**Rust** (`src-tauri/src/patients.rs`):
- `get_patients` (ativos, exclui `status = 'Alta'` — equivalente a
  `ipcMain.handle('get-patients', ...)`)
- `get_all_patients` (todos, incluindo Alta — equivalente a
  `get-all-patients`)
- `add_patient` (replica o efeito colateral do Electron: cria
  automaticamente o contato social "Responsável" quando `resp_name` +
  `resp_phone` vêm preenchidos)
- `edit_patient` (replica o upsert do contato "Responsável" ao editar)
- `update_patient_status` (com `alta_type` opcional)
- **Novos** (não existiam como canal dedicado no Electron, adicionados por
  utilidade): `get_patient_by_id`, `find_patients_by_cpf`

Todos fazem `LEFT JOIN medical_profiles` para trazer `treatment_type` e
`comorbidities`, igual ao SQL original.

**Schema** (`src-tauri/src/db.rs`): tabelas `patients` (32 colunas),
`medical_profiles`, `social_contacts` adicionadas ao `init_schema`.

**Frontend** (`src/utils/tauriClient.ts`): canais `get-patients`,
`get-all-patients`, `get-patient-by-id`, `find-patients-by-cpf`,
`add-patient`, `edit-patient`, `update-patient-status` mapeados.

**Fora de escopo deste lote (decisão consciente):** `get-archive-dossier`
não foi portado — agrega dados de ~20 tabelas de outros módulos clínicos
(evoluções, prescrições, exames, psicologia, serviço social, farmácia...)
que ainda não existem no schema Rust. Fica para quando esses módulos forem
migrados.

**Validado:**
- `cargo test --lib`: 10/10 (5 do Lote 1 + 5 novos: insert/list ativo,
  exclusão de paciente com Alta da lista ativa, busca por CPF exata,
  criação automática do contato Responsável, edição com sincronização do
  contato).
- `cargo check`: limpo.
- `tsc -b`: limpo.
- Convenção camelCase dos argumentos de `invoke()` confirmada lendo o
  código-fonte do `tauri-macros` (não presumida).

## Lote 3 — RH / Colaboradores (concluído)

**Rust** (`src-tauri/src/collaborators.rs`):
- `get_collaborators` (equivalente a `get-collaborators`, sem RBAC — mesma
  regra do Electron, que também não bloqueava a leitura).
- `create_collaborator` / `update_collaborator` (equivalentes a
  `create-collaborator`/`update-collaborator`), incluindo:
  - RBAC de módulo (`check_module_access`, equivalente a `checkModuleAccess`):
    Diretor sempre passa; senão exige `ACESSO_TOTAL` ou `RH` nos módulos da
    sessão. Token resolvido via `SessionStore` (mesmo estado do Lote 1).
  - Matriz de Acesso por Setor (`compute_modulos_acesso`) recalculada no
    backend a partir do Departamento — nunca confia em módulos vindos do
    front, réplica de `SETOR_MODULOS_MATRIX`.
  - Hash de senha via `auth::hash_password` (mesmo scrypt do Lote 1) quando
    `plain_password` vem preenchido.
  - PIN de 4 dígitos do Arquivo Permanente (`generate_unique_pin`): gerado só
    ao conceder acesso pela primeira vez; `update_collaborator` preserva o PIN
    existente em vez de gerar de novo.
  - Checagem de login duplicado (`json_extract(form_data, '$.systemLogin')`).
  - `parse_money`: aceita string BR formatada ("R$ 1.234,56") ou número, para
    os campos de remuneração vindos como `Value` livre.

**Schema** (`src-tauri/src/db.rs`): colunas de remuneração/dados bancários
adicionadas a `collaborators` via `ALTER TABLE ADD COLUMN` idempotente
(`contract_type`, `base_salary`, `admission_date`, `transport_allowance`,
`unhealthiness_bonus`, `night_shift_bonus`, `fixed_bonus`, `bank_code`,
`agency`, `account_number`, `account_type`, `pix_key`) — as demais
(`password_hash`, `modulos_acesso`, `photo_base64`, `pin_arquivo`) já
existiam desde o Lote 1.

**Frontend** (`src/utils/tauriClient.ts`): canais `get-collaborators`,
`create-collaborator`, `update-collaborator` mapeados; os dois últimos
exigem token de sessão (`CHANNELS_REQUIRING_TOKEN`) e reempacotam o payload
plano do Electron num objeto `input` com chaves camelCase.

**Fora de escopo deste lote (decisão consciente):**
- Auditoria (`sys_auditoria`/`audit_log`, `recordAudit`) — motor de auditoria
  global ainda não existe no lado Rust; nenhum módulo migrado até aqui grava
  auditoria. Fica para um lote transversal dedicado.
- Ponto/escalas (`get-time-records`, `save-time-records-bulk`,
  `close-month-ponto`, `finalize-month-ponto`, justificativas, atestados,
  `work_schedules`) e `validate-arquivo-pin` — mesmo domínio de RH, mas
  volume grande o suficiente para merecer lote próprio.
- Sincronização de sessões ativas ao editar o próprio colaborador
  (`syncActiveSessionsForCollaborator`) — precisa de um jeito de notificar o
  frontend (evento nativo do Tauri) que ainda não existe; a sessão em memória
  só reflete os dados novos no próximo login enquanto isso não for feito.

**Validado:**
- `cargo test --lib`: 16/16 (10 anteriores + 6 novos: insert/list, PIN +
  módulos gerados só com login, PIN preservado em update, detecção de login
  duplicado, RBAC nega sem permissão, RBAC libera Diretor).
- `cargo check`: limpo.
- `tsc -b`: limpo.

## Lote 4 — Prontuário Médico + dossiê parcial (concluído)

**Rust** (`src-tauri/src/medical_records.rs`):
- `get_medical_profile` / `update_medical_profile` (upsert em `medical_profiles`,
  mesma tabela já usada pelo LEFT JOIN do Lote 2).
- `get_medical_records` / `add_medical_record` (tabela `medical_records`).
- `get_evolutions` / `add_evolution` (tabela `evolutions`), com a mesma
  validação server-side do Electron: autor obrigatório, ao menos um campo
  SOAP (subjective/objective/assessment/plan) preenchido.
- `get_evolution_addendums` / `add_evolution_addendum` (tabela
  `medical_evolution_addendums`) — autor do adendo vem sempre da sessão
  ativa (`SessionStore`), nunca do payload, igual ao Electron.
- `is_patient_archived`: paciente com `status = 'Alta'` devolve
  vazio/nulo nos três canais de leitura "ao vivo" (records, profile,
  evolutions) — só acessível depois via Arquivo Morto, mesma regra do
  `isPatientArchived` do Electron.
- `get_archive_dossier`: equivalente **parcial** a `get-archive-dossier`.
  Agrega paciente + prontuário médico + evoluções + contatos sociais (as
  únicas tabelas do dossiê original já portadas para Rust). Os demais
  setores (`enfermagem.vitals/prescriptions/administrations/trichotomies`,
  `psicologia`, `servicoSocial.calls/documents`, `nutricao`, `farmacia`,
  `documentos`, `pts`, `admissions`, `ressocializacoes`) vêm com
  array/nulo vazio no mesmo formato que o `DossiePrintView` já espera —
  não quebra o front, só mostra essas seções em branco até os lotes
  correspondentes chegarem.

**Schema** (`src-tauri/src/db.rs`): tabelas `medical_records`, `evolutions`,
`medical_evolution_addendums` adicionadas ao `init_schema` (idênticas ao
`CREATE TABLE` do Electron).

**`src-tauri/src/patients.rs`**: `find_by_id_public` e
`list_social_contacts_public` (+ struct `SocialContact`) expostos para o
dossiê reusar sem duplicar query.

**Frontend** (`src/utils/tauriClient.ts`): os 9 canais mapeados;
`add-evolution-addendum` exige token de sessão.

**Fora de escopo deste lote (decisão consciente, documentado no próprio
`get_archive_dossier`):** exames (`medical_exams`), sinais vitais
(`vitals_daily`), prescrições de enfermagem (`prescriptions`,
`administrations_log`), tricotomias, psicologia (`psychology_notes`,
`psychology_scales`), serviço social além dos contatos (`social_calls`,
`social_documents`), nutrição (`nutrition_records`), farmácia
(`pharmacy_dispensations`), documentos/fotos do Arquivo Permanente
(`patient_documents`, `patient_photos`), admissões
(`patient_admissions`), ressocializações, PTS (`clin_pts_evolucoes`) e
Receituário de Controle Especial (`special_prescriptions`,
`create-special-prescription`) — cada um pertence ao módulo clínico
correspondente (Enfermagem, Psicologia, Serviço Social, Nutrição,
Farmácia, PTS) e será portado quando esse lote chegar; o dossiê já
agrega automaticamente assim que as funções de leitura existirem.

**Validado:**
- `cargo test --lib`: 21/21 (16 anteriores + 5 novos: upsert de perfil,
  paciente com Alta oculta registros/evoluções, inserção/listagem de
  registro médico, validação de evolução vazia, evolução + adendo).
- `cargo check`: limpo.
- `tsc -b`: limpo.

## Lote 5 — Enfermagem (concluído)

**Rust** (`src-tauri/src/nursing.rs`):
- `get_vitals` / `save_vitals` / `finalize_vitals` (tabela `vitals_daily`,
  3 turnos × 5 medidas). `save_vitals` replica o upsert por
  `(patient_id, date)` do Electron: turno validado contra whitelist
  estrita (`manha`/`tarde`/`noite`) antes de interpolar o nome das colunas
  na query — mesma trava contra SQL injection que o Electron já tinha.
- `get_prescriptions` (só `status = 'dispensada'`) / `get_administrations`
  / `save_administration` (upsert por `prescription_id+date+time`).
- `get_enfermagem_badges`: contagem de pacientes ativos, sinais pendentes
  (sem aferição finalizada no dia) e alertas ativos — mesmas 3 queries do
  Electron.
- `get_trichotomies` / `get_all_trichotomies` / `add_trichotomy`.
- `get_nursing_alerts` / `add_nursing_alert` / `resolve_nursing_alert`.
- `is_patient_archived` (de `medical_records.rs`) reaplicado nos 3 canais
  de leitura "ao vivo" que também tinham essa regra no Electron
  (`get_prescriptions`, `get_trichotomies`) — mesmo padrão do Lote 4.

**Schema** (`src-tauri/src/db.rs`): tabelas `vitals_daily`, `prescriptions`,
`administrations_log`, `trichotomies`, `nursing_alerts` adicionadas ao
`init_schema`.

**Dossiê** (`medical_records.rs::get_archive_dossier`): setor `enfermagem`
agora agrega de verdade (`vitals`, `prescriptions`, `administrations`,
`trichotomies`), usando queries sem o filtro de arquivamento — o dossiê é
justamente a via de acesso ao histórico de paciente com Alta.

**Frontend** (`src/utils/tauriClient.ts`): os 13 canais mapeados.

**Fora de escopo deste lote (decisão consciente):**
- `clin_prescricoes`/`clin_prescricao_itens`/`clin_enfermagem_checagens`
  (`med-create-prescricao`, `clin-get-prescricoes`,
  `enf-registrar-checagem`) — sistema mais novo de prescrição/checagem que
  desconta estoque em `farm_produtos`/`farm_movimentacoes` na hora da
  administração; fica para o lote de Farmácia, que precisa existir antes
  pra essa integração fazer sentido.
- Quadro de Avisos (`notice_board`: `get-notices`/`add-notice`/
  `delete-notice`) — feature de propósito geral, não específica de
  Enfermagem.
- `seed-nursing-alerts` — utilitário de seed de dados fake para
  demonstração, sem uso em produção.
- `emit-emergencia-social`/`emit-sos-alert` — dependem do broadcast
  WebSocket da sincronização em tempo real (Express/WS), que só será
  substituído por eventos nativos do Tauri num lote transversal futuro.

**Validado:**
- `cargo test --lib`: 29/29 (21 anteriores + 8 novos: turno inválido
  rejeitado, upsert de sinais vitais mesmo turno e turnos diferentes na
  mesma linha, paciente com Alta oculta prescrições/tricotomias, upsert de
  administração, tricotomia insert+list, resolução de alerta, contagem dos
  badges de Enfermagem).
- `cargo check`: limpo.
- `tsc -b`: limpo.

## Lote 6 — Farmácia (concluído)

**Rust** (`src-tauri/src/pharmacy.rs`):
- Fechamento do Ciclo de Suprimentos: `get_farm_produtos` (com cálculo FEFO
  de `proxima_validade`/`dias_para_vencer`/`status_validade` — acesso
  liberado tanto para `FARMACIA` quanto `ENFERMAGEM`, igual ao Electron, já
  que alimenta o bloqueio do botão "Administrar" na grade de aprazamento),
  `farm_create_produto` (Ficha de Novo Produto, transacional, com lote
  inicial opcional), `farm_registrar_entrada` (upsert por nome +
  movimentação `ENTRADA`, lote/validade obrigatórios), `get_farm_movimentacoes`.
- Roteamento de demanda: `get_farm_demandas` / `resolve_farm_demanda`
  (`farm_demandas_falta`, tipos `COMPRA_CLINICA`/`SOLICITACAO_FAMILIA`).
- Receituário de Controle Especial (Portaria ANVISA 344/98):
  `create_special_prescription` (transacional: grava em
  `special_prescriptions`, espelha no prontuário via `medical_records`, e
  dispara `farm_demandas_falta` para cada item sem estoque em
  `farm_estoque`) / `get_special_prescriptions`.
- Caixinhas: `get_active_prescriptions` (prescrição mais recente de cada
  paciente Internado), `create_pharmacy_dispensation` (transacional: cria
  a dispensação, espelha em `prescriptions` da Enfermagem já como
  `dispensada`, baixa `pharmacy_items.current_stock` e registra o rastro em
  `pharmacy_movements`), `get_pharmacy_dispensations`,
  `confirm_pharmacy_dispensation`.
- Pedidos internos (Enfermagem → Farmácia): `get_pharmacy_requests` /
  `create_pharmacy_request` / `update_pharmacy_request`.
- `get_pharmacy_patient_report`: custo mensal estimado por paciente a
  partir das caixinhas dispensadas × preço do catálogo × frequência
  posológica (heurística idêntica à do Electron, sem depender da crate
  `regex`).
- RBAC: `check_module_access`/`check_farmacia_ou_enfermagem` replicam o
  gate do Electron (Diretor sempre passa; senão exige `ACESSO_TOTAL` ou o
  módulo `FARMACIA`).

**Schema** (`src-tauri/src/db.rs`): tabelas `special_prescriptions`,
`farm_estoque` (com seed dos medicamentos psiquiátricos padrão),
`farm_demandas_falta`, `farm_produtos`, `farm_movimentacoes`,
`pharmacy_items`, `pharmacy_movements`, `pharmacy_requests`,
`pharmacy_dispensations` adicionadas ao `init_schema`.

**Frontend** (`src/utils/tauriClient.ts`): os 17 canais mapeados
(`get-farm-produtos`, `farm-create-produto`, `get-farm-movimentacoes`,
`farm-registrar-entrada`, `get-farm-demandas`, `resolve-farm-demanda`,
`get-special-prescriptions`, `create-special-prescription`,
`get-active-prescriptions`, `create-pharmacy-dispensation`,
`get-pharmacy-dispensations`, `confirm-pharmacy-dispensation`,
`get-pharmacy-requests`, `create-pharmacy-request`,
`update-pharmacy-request`, `get-pharmacy-patient-report`). As páginas
`src/pages/farmacia/Farmacia.tsx` e `EnfermagemFarmacia.tsx` não precisaram
de nenhuma mudança — já chamavam esses canais.

**Fora de escopo deste lote (decisão consciente):**
- `clin_prescricoes`/`clin_prescricao_itens`/`clin_enfermagem_checagens`
  (`med-create-prescricao`, `clin-get-prescricoes`,
  `enf-registrar-checagem`) e o desconto de `farm_produtos.saldo_atual` na
  hora da administração de enfermagem — sistema de prescrição estruturada
  mais novo, ainda não usado pelas páginas de Farmácia/Enfermagem
  portadas; fica para quando essas telas forem migradas.
- `pharmacy_items`/`add-pharmacy-movement`/`get-pharmacy-movements` (balanço
  de estoque do catálogo legado "simples") — não usado pelas abas atuais
  de `Farmacia.tsx` (que usam `farm_produtos`/`farm_movimentacoes`); a
  tabela e a baixa por nome em `create-pharmacy-dispensation` foram
  portadas porque a dispensação de caixinha já depende delas, mas os canais
  de ajuste manual de balanço ficam para quando a aba correspondente for
  portada.
- Emissão do Receituário Especial pela tela `src/pages/medico/Receituario.tsx`
  continua batendo no Electron (página do Módulo Médico, fora do escopo
  desta lote) — mas o comando Rust e o canal já existem, prontos para
  quando essa página for portada.

**Validado:**
- `cargo test --lib`: 34/34 (29 anteriores + 5 novos: registrar entrada
  cria produto e atualiza saldo, cálculo FEFO sinaliza lote vencido, RBAC
  nega Farmácia sem permissão mas libera Enfermagem, resolução de demanda
  atualiza status, extração de frequência numérica do relatório).
- `cargo build`: limpo.
- `tsc --noEmit`: limpo.

## Próximos lotes (sugestão, não iniciados)

- Psicologia / Serviço Social / Nutrição / PTS (blocos menores que faltam
  no dossiê)
- Ponto/escalas de RH (ver "fora de escopo" do Lote 3)
- Motor de Auditoria Global (`sys_auditoria`/`audit_log`)
- Criptografia em repouso do banco (fechar a pendência do Lote 1)
- Substituir o servidor Express/WebSocket LAN por eventos nativos do Tauri
