const { app, BrowserWindow, ipcMain, session, safeStorage } = require('electron');
const { autoUpdater } = require('electron-updater');
const log = require('electron-log');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sqlite3 = require('sqlite3').verbose();
const express = require('express');
const cors = require('cors');
const { WebSocketServer, WebSocket } = require('ws');
const { VALID_INVOKE_CHANNELS } = require('./validChannels.cjs');

const isDev = process.env.NODE_ENV === 'development';

// Fixa a identidade do app no Windows (taskbar/Jump Lists/notificações) —
// sem isso o Windows agrupa a janela sob o AppUserModelID padrão do
// Electron e exibe o ícone de átomo em vez do ícone da ATRIUM.
app.setAppUserModelId('com.clinica.atrium');

// Ponte de Rede (LAN): registro paralelo de todo handler declarado via
// ipcMain.handle(...) — sem tocar em nenhum handler individualmente. O
// servidor Express (startWebServer, mais abaixo) reusa exatamente a mesma
// função que o IPC do Electron chamaria, então channel e comportamento nunca
// divergem entre o app desktop e o acesso via navegador na rede local.
// Multi-sessão: o preload envelopa toda chamada IPC como
// { __authEnvelope: true, token, payload } (ver electron/preload.cjs) para
// carregar o token sem mudar a forma do payload que cada handler já espera.
// Aqui a gente desembrulha e roda o handler dentro do contexto de sessão do
// token (runWithSession, definido mais abaixo) — o handler em si nunca vê o
// envelope, só o payload de sempre.
const ipcHandlerRegistry = {};
const _originalIpcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => {
  ipcHandlerRegistry[channel] = fn;
  const wrapped = (event, rawArg) => {
    let token = null;
    let payload = rawArg;
    if (rawArg && typeof rawArg === 'object' && rawArg.__authEnvelope === true) {
      token = rawArg.token || null;
      payload = rawArg.payload;
    }
    return runWithSession(token, () => fn(event, payload));
  };
  return _originalIpcHandle(channel, wrapped);
};

// Pasta de dados estável (nome corrigido: era "cl-nica" com typo, gerava diretório novo a cada release)
const APP_DATA_DIR_NAME = 'ClinicaAlpha';
app.setPath('userData', path.join(app.getPath('appData'), APP_DATA_DIR_NAME));

// Hash de senha (scrypt nativo do Node, sem dependência externa)
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };
const hashPassword = (password) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_PARAMS.keylen, SCRYPT_PARAMS).toString('hex');
  return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt}$${hash}`;
};
const verifyPassword = (password, stored) => {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, N, r, p, salt, hash] = stored.split('$');
  const params = { N: +N, r: +r, p: +p, keylen: hash.length / 2 };
  const candidate = crypto.scryptSync(password, salt, params.keylen, params).toString('hex');
  // comparação constant-time
  if (candidate.length !== hash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(hash, 'hex'));
};
// Compat: detecta se o valor armazenado ainda é texto plano (legado) e reescreve no primeiro login
const isLegacyPlaintext = (stored) => stored && !stored.startsWith('scrypt$');

// Converte valor monetário BR ("R$ 1.234,56", "1.234,56", 1234.56) → Number.
// Usado ao gravar colunas NUMERIC de remuneração vindas da UI (string formatada).
function parseMoney(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const n = parseFloat(
    String(v).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')
  );
  return isFinite(n) ? n : 0;
}

// Normaliza o payload de colaborador: extrai as colunas de remuneração (aceitando
// tanto os novos campos top-level quanto o legado dentro de formData) e devolve o
// form_data JÁ SEM esses campos — eles não devem mais ser duplicados no JSON.
function sanitizeCollabPay(data) {
  const fd = { ...(data.formData || {}) };
  const pick = (topKey, legacyKey) => data[topKey] != null ? data[topKey] : fd[legacyKey];
  const out = {
    contract_type: pick('contract_type', 'tipoContrato') || '',
    base_salary: parseMoney(pick('base_salary', 'salario')),
    admission_date: pick('admission_date', 'dataAdmissao') || null,
    transport_allowance: parseMoney(pick('transport_allowance', 'valeTransporte')),
    unhealthiness_bonus: parseMoney(pick('unhealthiness_bonus', 'insalubridade')),
    night_shift_bonus: parseMoney(pick('night_shift_bonus', 'adicionalNoturno')),
    fixed_bonus: parseMoney(pick('fixed_bonus', 'gratificacaoFixa')),
    // Dados bancários (texto — mantém zeros à esquerda de agência/conta)
    bank_code: pick('bank_code', 'banco') || null,
    agency: pick('agency', 'agencia') || null,
    account_number: pick('account_number', 'conta') || null,
    account_type: pick('account_type', 'tipoConta') || null,
    pix_key: pick('pix_key', 'chavePix') || null,
  };
  // Remove chaves promovidas do JSON legado p/ evitar fonte-da-verdade duplicada
  ['tipoContrato', 'salario', 'dataAdmissao', 'valeTransporte', 'insalubridade', 'adicionalNoturno', 'gratificacaoFixa',
   'banco', 'agencia', 'conta', 'tipoConta', 'chavePix']
    .forEach(k => delete fd[k]);
  out.formJson = JSON.stringify(fd);
  return out;
}

// --- Multi-sessão real (token-based) ---
// Cada login gera um token (crypto.randomUUID()) mapeado para sua própria
// sessão em `sessions`. A sessão "corrente" de uma chamada específica é
// resolvida via AsyncLocalStorage — não uma variável global compartilhada —
// para que duas requisições concorrentes (Electron local + N navegadores na
// LAN) nunca pisem uma na sessão da outra, mesmo quando ambas estão com
// promises pendentes ao mesmo tempo. `getActiveSession()` substitui toda
// leitura direta da antiga `getActiveSession()`; não existe mais atribuição direta
// fora de login-user (cria) e logout-user/expiração (remove do Map).
const { AsyncLocalStorage, AsyncResource } = require('async_hooks');
const sessionALS = new AsyncLocalStorage();

// O driver `sqlite3` (binding nativo) NÃO propaga o contexto do
// AsyncLocalStorage através dos próprios callbacks — confirmado isoladamente
// (db.get/db.run perdem o "store" do ALS mesmo dentro do MESMO run() em que
// foram chamados). Sem isso, getActiveSession() voltaria null dentro de
// qualquer callback de banco, quebrando RBAC/auditoria em handlers que só
// leem a sessão depois de uma query. AsyncResource.bind restaura manualmente
// o contexto capturado no instante em que db.run/get/all/each foi CHAMADO
// (ainda dentro do runWithSession correto), não quando o callback dispara.
function wrapDbForAsyncContext(dbInstance) {
  const methods = ['run', 'get', 'all', 'each'];
  const wrapObject = (obj) => {
    methods.forEach((m) => {
      if (typeof obj[m] !== 'function') return;
      const original = obj[m].bind(obj);
      obj[m] = function (...args) {
        const lastIdx = args.length - 1;
        if (typeof args[lastIdx] === 'function') {
          const resource = new AsyncResource('sqlite3-callback');
          const originalCb = args[lastIdx];
          args[lastIdx] = function (...cbArgs) {
            return resource.runInAsyncScope(() => originalCb.apply(this, cbArgs));
          };
        }
        return original(...args);
      };
    });
  };
  wrapObject(dbInstance);
  const originalPrepare = dbInstance.prepare.bind(dbInstance);
  dbInstance.prepare = function (...args) {
    const stmt = originalPrepare(...args);
    wrapObject(stmt);
    return stmt;
  };
}
const sessions = new Map(); // token -> sessionObj
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8h

function getActiveSession() {
  return sessionALS.getStore() || null;
}
function getSessionByToken(token) {
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (Date.now() > s.expiresAt) { sessions.delete(token); return null; }
  return s;
}
// Sincroniza nome/foto/cargo em qualquer sessão ativa do colaborador editado —
// evita que a sessão em memória (cacheada no login) fique com a foto antiga
// até o próximo login. Reflete de imediato no Avatar do sidebar e no Chat.
function syncActiveSessionsForCollaborator(collaboratorId, patch) {
  for (const s of sessions.values()) {
    if (s.id === collaboratorId) Object.assign(s, patch);
  }
}
// Executa `fn` com a sessão do `token` como "sessão ativa" só durante essa
// execução (e tudo que ela aguardar/chamar) — é o que faz getActiveSession()
// devolver a sessão certa por chamada, não a última que "ganhou a corrida".
function runWithSession(token, fn) {
  const session = getSessionByToken(token);
  return sessionALS.run(session, fn);
}

// Matriz de Acesso por Setor — fonte da verdade fica no backend (não confia no
// array que o front possa enviar) para que a atribuição de módulos nunca seja
// manipulável pelo cliente, só pelo Setor escolhido no cadastro do RH.
const SETOR_MODULOS_MATRIX = {
  'Diretor/Admin': ['ACESSO_TOTAL'],
  'Financeiro': ['INICIO', 'FINANCEIRO', 'RH', 'ARQUIVO_PERMANENTE'],
  'Administrativo': ['INICIO', 'ADMINISTRATIVO', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Médico': ['INICIO', 'MEDICO', 'ENFERMAGEM', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Enfermagem': ['INICIO', 'ENFERMAGEM', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Psicologia': ['INICIO', 'PSICOLOGIA', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Serviço Social': ['INICIO', 'SERVICO_SOCIAL', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Farmácia': ['INICIO', 'FARMACIA', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Nutrição': ['INICIO', 'NUTRICAO', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Monitoria': ['INICIO', 'MONITORIA', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
};
function computeModulosAcesso(department) {
  return SETOR_MODULOS_MATRIX[department] || ['INICIO'];
}

// Gate de RBAC no BACKEND — antes só a UI (canAccess) impedia o clique; qualquer
// canal IPC podia ser chamado direto (ex.: DevTools do renderer) por qualquer
// sessão autenticada, sem checagem de módulo. Retorna null se autorizado, ou a
// mensagem de erro a devolver ao chamador. Diretor sempre passa (bypass), tanto
// pelo papel histórico quanto porque a Matriz de Acesso por Setor mapeia
// 'Diretor/Admin' → ACESSO_TOTAL; a checagem de role aqui é só defensiva para
// contas antigas/seed cujo modulos_acesso ainda esteja NULL.
function checkModuleAccess(moduloRequerido) {
  const activeSession = getActiveSession();
  if (!activeSession) return 'Sessão expirada. Faça login novamente.';
  if (activeSession.role === 'Diretor') return null;
  const modulos = activeSession.modulosAcesso || [];
  if (modulos.includes('ACESSO_TOTAL') || modulos.includes(moduloRequerido)) return null;
  return `Acesso negado: seu perfil não tem permissão para o módulo ${moduloRequerido}.`;
}

// PIN de 4 dígitos do Arquivo Permanente — gerado só na criação das credenciais,
// nunca reexibido depois (nem sequer devolvido por get-collaborators).
function generateUniqueArchivePin(cb) {
  const attempt = () => {
    const pin = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    db.get('SELECT id FROM collaborators WHERE pin_arquivo = ?', [pin], (err, row) => {
      if (err) return cb(err);
      if (row) return attempt();
      cb(null, pin);
    });
  };
  attempt();
}

// Classifica o resource_type (ou o prefixo da action, na falta dele) no módulo
// do Motor de Auditoria Global. Fallback = ADMINISTRATIVO (nunca perde o evento
// por falta de mapeamento — só perde a granularidade do módulo).
const AUDIT_MODULO_POR_RESOURCE = {
  auth: 'SEGURANCA',
  fin_transacoes: 'FINANCEIRO', fin_contas: 'FINANCEIRO', fin_categorias: 'FINANCEIRO',
  fin_fornecedores: 'FINANCEIRO', fin_socios: 'FINANCEIRO', fin_contratos_internacao: 'FINANCEIRO',
  collaborator: 'RH', work_schedule: 'RH', time_record: 'RH', time_records: 'RH', medical_cert: 'RH',
  evolution: 'MEDICO', special_prescription: 'MEDICO', pts: 'MEDICO',
  clin_prescricao: 'MEDICO', clin_checagem: 'ENFERMAGEM',
  vitals: 'ENFERMAGEM', farm_demandas_falta: 'ENFERMAGEM',
  pharmacy_dispensations: 'FARMACIA', pharmacy_items: 'FARMACIA',
  farm_produtos: 'FARMACIA', farm_movimentacoes: 'FARMACIA',
  patient: 'ADMINISTRATIVO',
  archive_pin: 'SEGURANCA',
};
function auditModuloFor(action, resourceType) {
  if (resourceType && AUDIT_MODULO_POR_RESOURCE[resourceType]) return AUDIT_MODULO_POR_RESOURCE[resourceType];
  if (/^fin_/.test(action || '')) return 'FINANCEIRO';
  if (/^ponto_|^collaborator_|^cert_/.test(action || '')) return 'RH';
  if (/^evolution_|^special_prescription_/.test(action || '')) return 'MEDICO';
  if (/^login|^logout|^session_|^password_/.test(action || '')) return 'SEGURANCA';
  return 'ADMINISTRATIVO';
}

// Templates de descrição legível — só para as ações mais consultadas (LGPD /
// fluxo de caixa). Qualquer outra action cai no fallback genérico, ainda assim
// legível (não trava a auditoria por falta de template).
const AUDIT_DESCRICAO_TEMPLATES = {
  login: (d) => `Login bem-sucedido no sistema.`,
  login_failed: (d, uid, uname) => `Tentativa de login falhou para o usuário "${uname}".`,
  logout: () => `Encerrou a sessão.`,
  session_expired: () => `Sessão expirada por inatividade.`,
  password_confirm_failed: () => `Confirmação de senha falhou (reautenticação).`,
  fin_lancamento_create: (d) => `Criou lançamento de Contas a Pagar "${d?.descricao || ''}" no valor de R$ ${(d?.valor ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}.`,
  fin_recebimento_create: (d) => `Criou cobrança de Contas a Receber "${d?.descricao || ''}" no valor de R$ ${(d?.valor ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}.`,
  fin_recebimento_pago: (d) => `Registrou recebimento de pagamento em ${d?.data_pagamento || ''}.`,
  fin_transacao_estorno: (d, uid, uname, rid) => `Estornou o lançamento financeiro #${rid} — motivo: ${d?.motivo || 'não informado'}.`,
  fin_transacao_conciliar: (d, uid, uname, rid) => `Conciliou o lançamento financeiro #${rid} com o extrato bancário importado.`,
  fin_estorno_lote: (d, uid, uname, rid) => `Estornou o lançamento #${rid} do lote ${d?.batch_id || ''} — motivo: ${d?.motivo || 'não informado'}.`,
  fin_conta_create: (d) => `Criou a conta bancária "${d?.nome || ''}".`,
  fin_conta_update: (d, uid, uname, rid) => `Editou a conta bancária #${rid} ("${d?.nome || ''}").`,
  fin_categoria_create: (d) => `Criou a categoria "${d?.nome || ''}" (${d?.tipo || ''}).`,
  fin_categoria_update: (d, uid, uname, rid) => `Editou a categoria #${rid} ("${d?.nome || ''}").`,
  fin_folha_generate: (d) => `Gerou folha de pagamento — competência ${d?.competencia || ''} (${d?.inserted || 0} novos, ${d?.updated || 0} atualizados).`,
  collaborator_create: (d) => `Cadastrou novo colaborador (login: ${d?.login || 'sem acesso'}).`,
  collaborator_update: (d, uid, uname, rid) => `Editou o colaborador #${rid}${d?.passwordChanged ? ' (senha alterada)' : ''}.`,
  special_prescription_create: (d) => `Emitiu receituário especial (tipo ${d?.tipo || ''}) para o paciente #${d?.patient_id || ''}.`,
  evolution_create: (d) => `Assinou evolução clínica do paciente #${d?.patient_id || ''}.`,
  evolution_addendum_create: (d, uid, uname, rid) => `Criou adendo/retificação na evolução clínica #${rid}.`,
  pharmacy_dispensation_create: (d, uid, uname, rid) => `Dispensou medicamento(s) (dispensação #${rid}) para o paciente #${d?.patient_id || ''}.`,
  archive_pin_unlock: () => `Destravou o Arquivo Permanente com o PIN de acesso.`,
  archive_pin_failed: () => `Tentativa de destravar o Arquivo Permanente com PIN incorreto.`,
  archive_dossier_view: (d) => `Acessou o dossiê de arquivo do paciente "${d?.name || ''}".`,
};
function auditDescricaoFor(action, details, userId, userName, resourceId) {
  const tpl = AUDIT_DESCRICAO_TEMPLATES[action];
  if (tpl) { try { return tpl(details, userId, userName, resourceId); } catch (_) { /* cai no fallback */ } }
  const legivel = String(action || '').replace(/_/g, ' ');
  return `${legivel}${resourceId != null ? ` (registro #${resourceId})` : ''}.`;
}

// Motor de Auditoria Global — grava em sys_auditoria (IMUTÁVEL: sem UPDATE/DELETE
// em nenhum handler) e, por compatibilidade, no audit_log legado. Aceita `details`
// no formato antigo (objeto livre → dados_novos) ou `{ before, after, ...resto }`
// para alimentar o comparativo ANTES/DEPOIS na tela de Monitoria.
// Sincronização em tempo real: setada por startWebServer() quando o servidor
// WebSocket sobe. Fica null até lá (ex.: nos testes de regressão, que nunca
// chamam startWebServer) — recordAudit sempre checa antes de usar.
let wssBroadcast = null;

const recordAudit = (action, userId, userName, resourceType, resourceId, details) => {
  try {
    db.run(
      `INSERT INTO audit_log (timestamp, user_id, user_name, action, resource_type, resource_id, details, ip)
       VALUES (datetime('now','localtime'), ?, ?, ?, ?, ?, ?, ?)`,
      [userId || null, userName || 'system', action, resourceType || null, resourceId || null, details ? JSON.stringify(details) : null, 'localhost']
    );
  } catch (e) { console.error('audit fail (audit_log)', e); }

  try {
    const hasBeforeAfter = details && typeof details === 'object' && ('before' in details || 'after' in details);
    const dadosAntigos = hasBeforeAfter ? details.before ?? null : null;
    const dadosNovos = hasBeforeAfter ? details.after ?? null : details ?? null;
    const modulo = auditModuloFor(action, resourceType);
    // Descrição sempre lê o `details` completo (não só dados_novos) — templates
    // podem depender de campos de conveniência no nível raiz (ex: motivo, login,
    // passwordChanged) que não fazem parte do snapshot ANTES/DEPOIS em si.
    const descricao = auditDescricaoFor(action, details, userId, userName, resourceId);
    db.run(
      `INSERT INTO sys_auditoria (usuario_id, usuario_nome, modulo, acao, descricao, dados_antigos, dados_novos)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId || null, userName || 'system', modulo, action, descricao,
       dadosAntigos != null ? JSON.stringify(dadosAntigos) : null,
       dadosNovos != null ? JSON.stringify(dadosNovos) : null]
    );
    // Toda ação auditada é, por definição, uma escrita que interessa a outras
    // telas abertas (Electron local + qualquer navegador na LAN) — em vez de
    // caçar handler por handler pra emitir broadcast, penduramos no MESMO
    // ponto central que já registra toda escrita relevante.
    if (wssBroadcast) {
      wssBroadcast('db_changed', { module: modulo, action, resourceType: resourceType || null, resourceId: resourceId ?? null });
    }
  } catch (e) { console.error('audit fail (sys_auditoria)', e); }
};

// Restrição rígida do Arquivo Morto: paciente com alta só é acessível pelo dossiê.
// Handlers de leitura clínica por paciente usam isto para bloquear o acesso direto.
const isPatientArchived = (patientId) => new Promise((resolve) => {
  if (patientId == null) return resolve(false);
  db.get("SELECT status FROM patients WHERE id = ?", [patientId], (err, row) => {
    if (err || !row) return resolve(false);
    resolve(row.status === 'Alta');
  });
});

// Configuração do Banco de Dados na pasta do Projeto
const userDataPath = app.getPath('userData');
const dbDir = path.join(userDataPath, 'ServidorClinica');
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}
const dbPath = path.join(dbDir, 'clinica.db');
const dbEncPath = path.join(dbDir, 'clinica.db.enc');
const dbKeyPath = path.join(dbDir, 'clinica.key');

// Criptografia do banco em repouso (AES-256-GCM). O arquivo plano (clinica.db)
// só existe enquanto o app está em execução: no fechamento limpo ele é cifrado
// para clinica.db.enc e removido; na próxima abertura é decifrado de volta.
// A chave fica protegida pelo safeStorage do Electron (DPAPI no Windows), sem
// exigir senha manual nem trocar o driver sqlite3 por uma variante nativa.
let dbEncryptionKey = null;
let dbCheckpointInterval = null;

function loadOrCreateEncryptionKey() {
  if (!safeStorage.isEncryptionAvailable()) {
    console.error('safeStorage indisponível — banco ficará sem criptografia em repouso nesta máquina.');
    return null;
  }
  if (fs.existsSync(dbKeyPath)) {
    const encrypted = fs.readFileSync(dbKeyPath, 'utf8');
    const hex = safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
    return Buffer.from(hex, 'hex');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(dbKeyPath, safeStorage.encryptString(key.toString('hex')).toString('base64'), 'utf8');
  return key;
}

// Retorna true SÓ quando o .enc foi escrito e comprovadamente decifra de volta
// ao conteúdo original — condição obrigatória para o chamador poder apagar o
// texto plano com segurança. Qualquer falha (chave ausente, disco, etc.) retorna
// false e NÃO apaga nada: perder a única cópia dos dados é pior que ficar sem
// criptografia em repouso por um ciclo.
function encryptDbFile() {
  if (!dbEncryptionKey || !fs.existsSync(dbPath)) return false;
  try {
    const plain = fs.readFileSync(dbPath);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', dbEncryptionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const out = Buffer.concat([iv, authTag, ciphertext]);
    const tmpPath = `${dbEncPath}.tmp`;
    fs.writeFileSync(tmpPath, out);

    // Verificação: decifra o que acabou de ser escrito e compara com o original
    // byte a byte antes de promover o .tmp a .enc definitivo.
    const decipher = crypto.createDecipheriv('aes-256-gcm', dbEncryptionKey, iv);
    decipher.setAuthTag(authTag);
    const roundTrip = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (!roundTrip.equals(plain)) {
      console.error('Verificação do checkpoint cifrado falhou (round-trip divergente) — mantendo texto plano.');
      try { fs.unlinkSync(tmpPath); } catch (_) {}
      return false;
    }

    fs.renameSync(tmpPath, dbEncPath);
    return true;
  } catch (e) {
    console.error('Falha ao cifrar checkpoint do banco:', e);
    return false;
  }
}

function restoreDbFromEncrypted() {
  // Se o arquivo plano já existe, o app foi encerrado sem checkpoint limpo
  // (crash/kill) — ele é o estado mais recente e não deve ser sobrescrito.
  if (!dbEncryptionKey || fs.existsSync(dbPath) || !fs.existsSync(dbEncPath)) return;
  try {
    const data = fs.readFileSync(dbEncPath);
    const iv = data.subarray(0, 12);
    const authTag = data.subarray(12, 28);
    const ciphertext = data.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', dbEncryptionKey, iv);
    decipher.setAuthTag(authTag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    fs.writeFileSync(dbPath, plain);
  } catch (e) {
    console.error('Falha ao decifrar banco salvo — abrindo sem restaurar checkpoint:', e);
  }
}

let db;
function initDatabase() {
  db = new sqlite3.Database(dbPath);
  wrapDbForAsyncContext(db);

// Inicializa as tabelas
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS patient_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`);


  db.run(`CREATE TABLE IF NOT EXISTS ressocializacoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    tipo TEXT,
    data_saida TEXT,
    data_retorno TEXT,
    responsavel_nome TEXT,
    motivo TEXT,
    created_at TEXT,
    form_data TEXT,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`, (err) => {
    if (!err) {
      db.run(`ALTER TABLE ressocializacoes ADD COLUMN form_data TEXT`, () => {}); // Ignora se já existir
    }
  });

  db.run(`CREATE TABLE IF NOT EXISTS patients (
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
    mother_name TEXT
  )`, (err) => {
    if (!err) {
      // Migrations simples para adicionar colunas se a tabela já existir
      const cols = [
        'cpf', 'rg', 'patient_cep', 'patient_street', 'patient_number', 'patient_neighborhood', 'patient_city', 'patient_state',
        'resp_name', 'resp_cpf', 'resp_rg', 'resp_phone', 'resp_phone_fixed', 
        'resp_cep', 'resp_street', 'resp_number', 'resp_neighborhood', 'resp_city', 'resp_state', 'resp_parentesco', 'alta_type', 'modality', 'health_plan', 'health_plan_card', 'health_plan_validity', 'birth_date', 'father_name', 'mother_name', 'sex'
      ];
      cols.forEach(col => {
        db.run(`ALTER TABLE patients ADD COLUMN ${col} TEXT`, () => {}); // Ignora erro se coluna já existir
      });
    }
  });

  db.run(`CREATE TABLE IF NOT EXISTS medical_records (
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
  )`, (err) => {
    if (!err) {
      ['complaint', 'cid', 'prescription', 'exams'].forEach(col => {
        db.run(`ALTER TABLE medical_records ADD COLUMN ${col} TEXT`, () => {});
      });
    }
  });

  // Receituário de Controle Especial (ANVISA Portaria 344/98). Gravado aqui p/
  // rastreabilidade imediata — o Módulo Farmácia lê esta tabela.
  db.run(`CREATE TABLE IF NOT EXISTS special_prescriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    patient_name TEXT,
    patient_address TEXT,
    tipo TEXT NOT NULL,                 -- Branca | Azul | Amarela
    items TEXT,                         -- JSON: [{farmaco, concentracao, forma, quantidade, quantidade_extenso, posologia}]
    buyer_name TEXT, buyer_rg TEXT, buyer_orgao TEXT, buyer_phone TEXT, buyer_address TEXT,
    prescriber_name TEXT, prescriber_crm TEXT,
    status TEXT DEFAULT 'Emitida',
    created_at TEXT DEFAULT (datetime('now','localtime')),
    created_by INTEGER,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_special_presc_patient ON special_prescriptions(patient_id)`);

  // Estoque simples de medicamentos (alimenta o autocomplete do Receituário e o
  // roteamento de demanda). Nome + quantidade atual.
  db.run(`CREATE TABLE IF NOT EXISTS farm_estoque (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome_medicamento TEXT NOT NULL,
    quantidade_atual INTEGER DEFAULT 0
  )`);
  // Seed de medicamentos psiquiátricos comuns (só se vazio) p/ testar o fluxo
  db.get(`SELECT COUNT(*) AS c FROM farm_estoque`, (err, row) => {
    if (err || (row && row.c > 0)) return;
    const seed = [
      ['Haloperidol 5mg', 120], ['Diazepam 10mg', 80], ['Clonazepam 2mg', 60],
      ['Risperidona 2mg', 40], ['Quetiapina 25mg', 0], ['Clorpromazina 100mg', 30],
      ['Fluoxetina 20mg', 0], ['Carbamazepina 200mg', 25],
    ];
    const stmt = db.prepare(`INSERT INTO farm_estoque (nome_medicamento, quantidade_atual) VALUES (?, ?)`);
    seed.forEach(s => stmt.run(s));
    stmt.finalize();
  });

  // Demandas de falta — roteamento de suprimentos gerado pelo Receituário:
  //   COMPRA_CLINICA     → Farmácia aciona o Administrativo p/ comprar
  //   SOLICITACAO_FAMILIA → Serviço Social liga p/ a família fornecer
  db.run(`CREATE TABLE IF NOT EXISTS farm_demandas_falta (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    patient_name TEXT,
    medicamento_solicitado TEXT NOT NULL,
    origem_receita_id INTEGER,
    tipo_demanda TEXT NOT NULL CHECK(tipo_demanda IN ('COMPRA_CLINICA','SOLICITACAO_FAMILIA')),
    status TEXT DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','RESOLVIDO')),
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_demanda_tipo ON farm_demandas_falta(tipo_demanda, status)`);

  // Fechamento do Ciclo de Suprimentos: farm_produtos é o catálogo de estoque
  // com saldo dinâmico; farm_movimentacoes é o livro-razão IMUTÁVEL de cada
  // entrada/saída (sem UPDATE/DELETE) — saldo_atual é sempre a soma dessas
  // movimentações, nunca editado diretamente fora do handler que a gera.
  db.run(`CREATE TABLE IF NOT EXISTS farm_produtos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome_medicamento TEXT NOT NULL UNIQUE,
    controlado_344 INTEGER NOT NULL DEFAULT 0,
    saldo_atual INTEGER NOT NULL DEFAULT 0,
    estoque_minimo INTEGER NOT NULL DEFAULT 0
  )`);
  // Ficha Técnica completa (Ficha de Novo Produto) — colunas adicionadas depois
  // do lançamento inicial da tabela; ALTER TABLE ignora erro se já existirem.
  db.run(`ALTER TABLE farm_produtos ADD COLUMN tipo TEXT DEFAULT 'Medicamento'`, () => {});
  db.run(`ALTER TABLE farm_produtos ADD COLUMN principio_ativo TEXT`, () => {});
  db.run(`ALTER TABLE farm_produtos ADD COLUMN laboratorio TEXT`, () => {});
  db.run(`ALTER TABLE farm_produtos ADD COLUMN codigo_barras TEXT`, () => {});
  db.run(`ALTER TABLE farm_produtos ADD COLUMN concentracao TEXT`, () => {});
  db.run(`ALTER TABLE farm_produtos ADD COLUMN forma_farmaceutica TEXT`, () => {});
  db.run(`ALTER TABLE farm_produtos ADD COLUMN via_administracao TEXT`, () => {});
  db.run(`ALTER TABLE farm_produtos ADD COLUMN custo_unitario REAL DEFAULT 0`, () => {});

  db.run(`CREATE TABLE IF NOT EXISTS farm_movimentacoes (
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
  )`);
  // Controle de Validade (Portaria ANVISA 344/98 / RDC): rastreio de lote e
  // validade por movimentação de ENTRADA, base do alerta de vencimento (FEFO).
  db.run(`ALTER TABLE farm_movimentacoes ADD COLUMN lote TEXT`, () => {});
  db.run(`ALTER TABLE farm_movimentacoes ADD COLUMN validade TEXT`, () => {});
  db.run(`CREATE INDEX IF NOT EXISTS idx_farm_mov_produto ON farm_movimentacoes(produto_id)`);

  // Dossiê Regulatório — alimentação descentralizada (RH/Financeiro/Operacional)
  // de documentos que compõem o pacote de fiscalização por setor. Segue o
  // mesmo padrão de armazenamento de binários já usado em photo_base64 e
  // signed_file_data: base64 inline em coluna TEXT (sem multer/filesystem),
  // já que o upload chega via IPC/REST e esses canais já são autenticados —
  // evita abrir uma nova rota estática não-autenticada de servir arquivo.
  db.run(`CREATE TABLE IF NOT EXISTS sys_dossie_documentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    origem TEXT NOT NULL CHECK(origem IN ('RH','FINANCEIRO','OPERACIONAL')),
    setor_alvo TEXT NOT NULL DEFAULT 'TODOS' CHECK(setor_alvo IN ('TODOS','ENFERMAGEM','FARMACIA','MEDICO','ADMINISTRATIVO')),
    colaborador_id INTEGER,
    nome_documento TEXT NOT NULL,
    arquivo_nome TEXT NOT NULL,
    arquivo_tipo TEXT NOT NULL,
    arquivo_url TEXT NOT NULL,
    data_validade TEXT,
    status TEXT NOT NULL DEFAULT 'VALIDO' CHECK(status IN ('VALIDO','VENCIDO','SUBSTITUIDO')),
    usuario_id INTEGER NOT NULL,
    usuario_nome TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY(colaborador_id) REFERENCES collaborators(id)
  )`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_dossie_origem ON sys_dossie_documentos(origem)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_dossie_setor ON sys_dossie_documentos(setor_alvo)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_dossie_colaborador ON sys_dossie_documentos(colaborador_id)`);

  db.run(`CREATE TABLE IF NOT EXISTS medical_profiles (
    patient_id INTEGER PRIMARY KEY,
    cid_hd TEXT,
    internment_history TEXT,
    internment_type TEXT,
    treatment_type TEXT,
    allergies TEXT,
    comorbidities TEXT,
    risk_alerts TEXT,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS medicines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  )`);

  // NOTA: NÃO dropar pharmacy_dispensations/pharmacy_items aqui. Era um bug crítico
  // que apagava o histórico de dispensação a cada inicialização.

  db.run(`CREATE TABLE IF NOT EXISTS pharmacy_items (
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
  )`, () => {
    db.get(`SELECT COUNT(*) as count FROM pharmacy_items`, (err, row) => {
      if (row && row.count === 0) {
        const defaultItems = [
          { name: 'Diazepam', type: 'Medicamento', unit: '10mg', min: 100, stock: 500 },
          { name: 'Clonazepam', type: 'Medicamento', unit: '2mg', min: 100, stock: 500 },
          { name: 'Haloperidol', type: 'Medicamento', unit: '5mg', min: 100, stock: 400 },
          { name: 'Quetiapina', type: 'Medicamento', unit: '25mg', min: 150, stock: 600 },
          { name: 'Escitalopram', type: 'Medicamento', unit: '10mg', min: 50, stock: 300 },
          { name: 'Sertralina', type: 'Medicamento', unit: '50mg', min: 100, stock: 400 },
          { name: 'Ácido Valpróico (Depakene)', type: 'Medicamento', unit: '250mg', min: 100, stock: 300 },
          { name: 'Lítio (Carbolitium)', type: 'Medicamento', unit: '300mg', min: 150, stock: 450 },
          { name: 'Prometazina (Fenergan)', type: 'Medicamento', unit: '25mg', min: 50, stock: 200 },
          { name: 'Seringa com agulha', type: 'Insumo', unit: '5ml', min: 50, stock: 150 },
          { name: 'Gaze Estéril', type: 'Insumo', unit: 'Pacote', min: 20, stock: 100 },
          { name: 'Álcool 70%', type: 'Insumo', unit: '1L', min: 5, stock: 20 },
          { name: 'Luvas de Procedimento', type: 'Insumo', unit: 'Caixa', min: 5, stock: 15 },
          { name: 'Fita Micropore', type: 'Insumo', unit: 'Rolo', min: 5, stock: 10 }
        ];
        
        const stmt = db.prepare(`INSERT INTO pharmacy_items (name, type, unit, min_stock, current_stock) VALUES (?, ?, ?, ?, ?)`);
        defaultItems.forEach(item => {
          stmt.run(item.name, item.type, item.unit, item.min, item.stock);
        });
        stmt.finalize();
      }
    });
  });

  db.run(`CREATE TABLE IF NOT EXISTS pharmacy_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    date TEXT NOT NULL,
    author TEXT NOT NULL,
    notes TEXT,
    FOREIGN KEY(item_id) REFERENCES pharmacy_items(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS pharmacy_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester TEXT NOT NULL,
    items TEXT NOT NULL,
    status TEXT NOT NULL,
    date TEXT NOT NULL,
    handled_by TEXT,
    notes TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS pharmacy_dispensations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    dispensed_items TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Enviada',
    confirmed_by TEXT,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS patient_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    file_path TEXT NOT NULL,
    type TEXT NOT NULL,
    date_added TEXT NOT NULL,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS vitals_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    date TEXT NOT NULL,
    manha_pa TEXT, manha_o2 TEXT, manha_bpm TEXT, manha_temp TEXT, manha_hgt TEXT,
    tarde_pa TEXT, tarde_o2 TEXT, tarde_bpm TEXT, tarde_temp TEXT, tarde_hgt TEXT,
    noite_pa TEXT, noite_o2 TEXT, noite_bpm TEXT, noite_temp TEXT, noite_hgt TEXT,
    finalized INTEGER DEFAULT 0,
    FOREIGN KEY(patient_id) REFERENCES patients(id),
    UNIQUE(patient_id, date)
  )`);
  
  // Safe Alter Table to add HGT for older databases
  db.run("ALTER TABLE vitals_daily ADD COLUMN manha_hgt TEXT", (err) => {});
  db.run("ALTER TABLE vitals_daily ADD COLUMN tarde_hgt TEXT", (err) => {});
  db.run("ALTER TABLE vitals_daily ADD COLUMN noite_hgt TEXT", (err) => {});
  
  db.run(`CREATE TABLE IF NOT EXISTS prescriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER,
    medicine TEXT NOT NULL,
    dosage TEXT NOT NULL,
    route TEXT NOT NULL,
    times TEXT NOT NULL,
    status TEXT DEFAULT 'dispensada',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS administrations_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    prescription_id INTEGER,
    patient_id INTEGER,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    status TEXT NOT NULL,
    observation TEXT,
    administered_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(prescription_id) REFERENCES prescriptions(id)
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS notice_board (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    color TEXT NOT NULL,
    author TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS evolutions (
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
  )`);

  // PTS — Projeto Terapêutico Singular: diário multidisciplinar único do
  // paciente. Imutável (sem UPDATE/DELETE) — autoria e disciplina vêm sempre
  // da sessão ativa no handler, nunca do payload do front, pra ninguém
  // conseguir forjar um registro em nome de outro setor.
  db.run(`CREATE TABLE IF NOT EXISTS clin_pts_evolucoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    paciente_id INTEGER NOT NULL,
    colaborador_id INTEGER NOT NULL,
    colaborador_nome TEXT NOT NULL,
    disciplina TEXT NOT NULL,
    conteudo TEXT NOT NULL,
    data_registro TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(paciente_id) REFERENCES patients(id)
  )`);

  // Prescrição/Checagem (Aprazamento): o PTS não pode depender de texto livre
  // pra psicotrópicos — a prescrição é estruturada (item por item, com
  // posologia e frequência) e a Enfermagem checa cada item individualmente,
  // com autoria e horário sempre vindos da sessão ativa no handler.
  db.run(`CREATE TABLE IF NOT EXISTS clin_prescricoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    paciente_id INTEGER NOT NULL,
    medico_id INTEGER NOT NULL,
    medico_nome TEXT NOT NULL,
    data_emissao TEXT DEFAULT CURRENT_TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'Ativa',
    FOREIGN KEY(paciente_id) REFERENCES patients(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS clin_prescricao_itens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    prescricao_id INTEGER NOT NULL,
    medicamento TEXT NOT NULL,
    posologia TEXT NOT NULL,
    frequencia_horas INTEGER NOT NULL,
    FOREIGN KEY(prescricao_id) REFERENCES clin_prescricoes(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS clin_enfermagem_checagens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    prescricao_item_id INTEGER NOT NULL,
    enfermeiro_id INTEGER NOT NULL,
    enfermeiro_nome TEXT NOT NULL,
    data_hora_checagem TEXT DEFAULT CURRENT_TIMESTAMP,
    status_checagem TEXT NOT NULL,
    FOREIGN KEY(prescricao_item_id) REFERENCES clin_prescricao_itens(id)
  )`);
  // Grade de Aprazamento Institucional: a tela de Medicações da Enfermagem
  // (legada) precisa saber A QUAL horário da grade (09:00/14:00/20:00/PRN) e A
  // QUAL data de referência cada checagem pertence — sem isso não dá pra
  // distinguir "já administrei o das 09h" de "já administrei o das 14h" no
  // mesmo dia. `observacao` guarda o motivo obrigatório de uma recusa.
  db.run(`ALTER TABLE clin_enfermagem_checagens ADD COLUMN horario_grade TEXT DEFAULT 'PRN'`, () => {});
  db.run(`ALTER TABLE clin_enfermagem_checagens ADD COLUMN data_referencia TEXT`, () => {});
  db.run(`ALTER TABLE clin_enfermagem_checagens ADD COLUMN observacao TEXT`, () => {});

  // Adendos/retificações — padrão CFM: evolução original é imutável (sem UPDATE/DELETE),
  // qualquer correção é um registro novo e anexo, preservando o erro original visível.
  db.run(`CREATE TABLE IF NOT EXISTS medical_evolution_addendums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evolution_id INTEGER NOT NULL,
    autor_id INTEGER,
    autor_nome TEXT NOT NULL,
    texto TEXT NOT NULL,
    data_hora TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(evolution_id) REFERENCES evolutions(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS trichotomies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    author TEXT NOT NULL,
    notes TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(patient_id) REFERENCES patients(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS nursing_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message TEXT NOT NULL,
    target_sector TEXT NOT NULL,
    author TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    resolved_by TEXT,
    resolved_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS shift_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    status TEXT DEFAULT 'draft',
    finalized_by TEXT,
    council_number TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    finalized_at TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS shift_report_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL,
    hour TEXT NOT NULL,
    content TEXT,
    author TEXT,
    patient_id INTEGER,
    severity TEXT DEFAULT 'rotina',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(report_id) REFERENCES shift_reports(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS handover_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    content TEXT NOT NULL,
    sender TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS handovers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    shift TEXT NOT NULL,
    passing_nurse TEXT NOT NULL,
    receiving_nurse TEXT NOT NULL,
    council_number TEXT NOT NULL,
    checklist_json TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS psychology_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    narrative TEXT,
    queixa TEXT,
    analise TEXT,
    plano TEXT,
    risk_escape TEXT,
    risk_suicide TEXT,
    mood TEXT,
    author TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS psychology_scales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    scale_type TEXT NOT NULL,
    score TEXT NOT NULL,
    details_json TEXT NOT NULL,
    author TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  // Tabelas Serviço Social
  db.run(`CREATE TABLE IF NOT EXISTS social_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    relationship TEXT NOT NULL,
    phone TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS social_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    contact_id INTEGER,
    status TEXT NOT NULL,
    summary TEXT,
    author TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS social_documents (
    patient_id INTEGER PRIMARY KEY,
    rg_status TEXT DEFAULT 'Pendente',
    cpf_status TEXT DEFAULT 'Pendente',
    sus_status TEXT DEFAULT 'Pendente',
    health_plan_status TEXT DEFAULT 'Pendente',
    pending_issues TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS medical_exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    doctor_name TEXT NOT NULL,
    exam_name TEXT NOT NULL,
    request_date TEXT NOT NULL,
    status TEXT DEFAULT 'Pendente de Marcação',
    scheduled_date TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS nutrition_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    weight REAL,
    height REAL,
    abdominal REAL,
    imc REAL,
    body_fat REAL,
    muscle_mass REAL,
    objective TEXT,
    diet_plan TEXT,
    bowel_movement TEXT,
    notes TEXT,
    author TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS nutrition_shopping (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    item TEXT NOT NULL,
    quantity TEXT,
    status TEXT DEFAULT 'Pendente',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS collaborators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    department TEXT,
    status TEXT,
    phone TEXT,
    email TEXT,
    form_data TEXT
  )`);

  // Escalas / plantões reutilizáveis criados no módulo de RH; viram opções do
  // campo "Carga Horária / Escala" na admissão de colaborador.
  db.run(`CREATE TABLE IF NOT EXISTS work_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT,
    created_at TEXT
  )`);

  // --- Controle de Ponto ---
  db.run(`CREATE TABLE IF NOT EXISTS time_records (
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
    UNIQUE(collaborator_id, date)
  )`);
  db.run(`ALTER TABLE time_records ADD COLUMN record_type TEXT DEFAULT 'TRABALHO'`, () => {}); // TRABALHO | FALTA | FERIAS
  db.run(`ALTER TABLE time_records ADD COLUMN archived INTEGER DEFAULT 0`, () => {}); // mês selado → some do RH, fica no Arquivo Morto
  // Migração: adiciona colunas de arquivo assinado se a tabela já existir
  db.run('ALTER TABLE time_records ADD COLUMN signed_file_name TEXT', () => {});
  db.run('ALTER TABLE time_records ADD COLUMN signed_file_data TEXT', () => {});
  db.run('ALTER TABLE time_records ADD COLUMN signed_file_type TEXT', () => {});
  db.run('ALTER TABLE time_records ADD COLUMN signed_at TEXT', () => {});
  db.run('ALTER TABLE time_records ADD COLUMN signed_by TEXT', () => {});

  db.run(`CREATE TABLE IF NOT EXISTS ponto_justifications (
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
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS medical_certificates (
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
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS beds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'LIVRE',
    patient_id INTEGER
  )`, (err) => {
    if (!err) {
      // Normaliza vocabulário legado (incl. mojibake histórico) para LIVRE/OCUPADO/RESSOCIALIZACAO.
      // MANUTENCAO/HIGIENIZACAO só passam a existir a partir de agora (sem dados legados a migrar).
      db.run(`UPDATE beds SET status='LIVRE' WHERE status IN ('Disponível','DisponÃ­vel') OR status IS NULL`, () => {});
      db.run(`UPDATE beds SET status='OCUPADO' WHERE status='Ocupado'`, () => {});
      db.run(`UPDATE beds SET status='RESSOCIALIZACAO' WHERE status IN ('Ressocialização','RessocializaÃ§Ã£o')`, () => {});
    }
  });

  db.run(`CREATE TABLE IF NOT EXISTS disciplinary_measures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    severity TEXT NOT NULL,
    description TEXT,
    measure_applied TEXT NOT NULL,
    author TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS security_incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    severity TEXT NOT NULL,
    author TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS matriciamento_meetings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    year TEXT NOT NULL,
    date TEXT NOT NULL,
    professionals TEXT,
    status TEXT DEFAULT 'Em Andamento'
  )`, (err) => {
    if (!err) {
      db.run("ALTER TABLE matriciamento_meetings ADD COLUMN status TEXT DEFAULT 'Em Andamento'", (err) => {
        // Ignore if already exists
      });
    }
  });

  db.run(`CREATE TABLE IF NOT EXISTS matriciamento_decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL,
    patient_id INTEGER NOT NULL,
    decision_text TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    FOREIGN KEY(meeting_id) REFERENCES matriciamento_meetings(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS matriciamento_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL,
    sector TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    UNIQUE(meeting_id, sector),
    FOREIGN KEY(meeting_id) REFERENCES matriciamento_meetings(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS patient_admissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    admission_date TEXT NOT NULL,
    discharge_date TEXT,
    discharge_type TEXT
  )`);
  
  // Tabela de auditoria (LGPD Art. 37 — registro de acesso a dados sensíveis)
  db.run(`CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    user_id INTEGER,
    user_name TEXT,
    action TEXT NOT NULL,
    resource_type TEXT,
    resource_id INTEGER,
    details TEXT,
    ip TEXT
  )`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log(user_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_log(resource_type, resource_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_log(timestamp)`);

  // Motor de Auditoria Global (LGPD + rastreabilidade financeira). IMUTÁVEL:
  // nenhum handler IPC tem permissão de UPDATE/DELETE nesta tabela — o único
  // caminho de escrita é recordAudit(), chamado a partir das rotas críticas.
  db.run(`CREATE TABLE IF NOT EXISTS sys_auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER,
    usuario_nome TEXT NOT NULL DEFAULT 'system',
    data_hora TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    modulo TEXT NOT NULL DEFAULT 'ADMINISTRATIVO'
      CHECK(modulo IN ('SEGURANCA','FINANCEIRO','MEDICO','ENFERMAGEM','RH','ADMINISTRATIVO')),
    acao TEXT NOT NULL,
    descricao TEXT,
    dados_antigos TEXT,
    dados_novos TEXT
  )`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_sysaud_data ON sys_auditoria(data_hora)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_sysaud_usuario ON sys_auditoria(usuario_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_sysaud_modulo ON sys_auditoria(modulo)`);

  // Migração: amplia o CHECK de `modulo` para incluir FARMACIA (rastro de
  // dispensação de medicamentos). SQLite não altera CHECK constraint in-place
  // — recria a tabela preservando todos os registros já auditados.
  db.get(`SELECT sql FROM sqlite_master WHERE type='table' AND name='sys_auditoria'`, (err, row) => {
    if (err || !row || (row.sql && row.sql.includes('FARMACIA'))) return;
    db.run('ALTER TABLE sys_auditoria RENAME TO sys_auditoria_old_migracao', (e1) => {
      if (e1) { console.error('[BOOT][SCHEMA-GUARD] Falha ao renomear sys_auditoria para migração:', e1); return; }
      db.run(`CREATE TABLE sys_auditoria (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_id INTEGER,
        usuario_nome TEXT NOT NULL DEFAULT 'system',
        data_hora TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        modulo TEXT NOT NULL DEFAULT 'ADMINISTRATIVO'
          CHECK(modulo IN ('SEGURANCA','FINANCEIRO','MEDICO','ENFERMAGEM','RH','ADMINISTRATIVO','FARMACIA')),
        acao TEXT NOT NULL,
        descricao TEXT,
        dados_antigos TEXT,
        dados_novos TEXT
      )`, (e2) => {
        if (e2) { console.error('[BOOT][SCHEMA-GUARD] Falha ao recriar sys_auditoria:', e2); return; }
        db.run(`INSERT INTO sys_auditoria (id, usuario_id, usuario_nome, data_hora, modulo, acao, descricao, dados_antigos, dados_novos)
                 SELECT id, usuario_id, usuario_nome, data_hora, modulo, acao, descricao, dados_antigos, dados_novos FROM sys_auditoria_old_migracao`, (e3) => {
          if (e3) { console.error('[BOOT][SCHEMA-GUARD] Falha ao copiar dados de sys_auditoria:', e3); return; }
          db.run('DROP TABLE sys_auditoria_old_migracao', (e4) => {
            if (e4) console.error('[BOOT][SCHEMA-GUARD] Falha ao remover tabela antiga sys_auditoria_old_migracao:', e4);
            else console.log('[BOOT][SCHEMA-GUARD] sys_auditoria migrada com sucesso: CHECK de modulo agora inclui FARMACIA.');
          });
          db.run(`CREATE INDEX IF NOT EXISTS idx_sysaud_data ON sys_auditoria(data_hora)`);
          db.run(`CREATE INDEX IF NOT EXISTS idx_sysaud_usuario ON sys_auditoria(usuario_id)`);
          db.run(`CREATE INDEX IF NOT EXISTS idx_sysaud_modulo ON sys_auditoria(modulo)`);
        });
      });
    });
  });

  // Migração leve: adiciona coluna password_hash se não existir
  db.run(`ALTER TABLE collaborators ADD COLUMN password_hash TEXT`, () => {});

  // --- Colunas dedicadas de remuneração (antes viviam no JSON form_data) ---
  // Promovidas a colunas tipadas: usadas em consultas financeiras, relatórios e
  // geração de folha (módulo Financeiro §4). NUMERIC p/ SUM/AVG sem parse de string.
  db.run(`ALTER TABLE collaborators ADD COLUMN contract_type TEXT`, () => {});        // CLT | PJ | Autônomo | Estágio
  db.run(`ALTER TABLE collaborators ADD COLUMN base_salary NUMERIC DEFAULT 0`, () => {});
  db.run(`ALTER TABLE collaborators ADD COLUMN admission_date TEXT`, () => {});
  db.run(`ALTER TABLE collaborators ADD COLUMN transport_allowance NUMERIC DEFAULT 0`, () => {}); // Vale-transporte
  db.run(`ALTER TABLE collaborators ADD COLUMN unhealthiness_bonus NUMERIC DEFAULT 0`, () => {}); // Ad. insalubridade
  db.run(`ALTER TABLE collaborators ADD COLUMN night_shift_bonus NUMERIC DEFAULT 0`, () => {});   // Ad. noturno
  db.run(`ALTER TABLE collaborators ADD COLUMN fixed_bonus NUMERIC DEFAULT 0`, () => {});         // Gratificação/comissão fixa
  db.run(`ALTER TABLE collaborators ADD COLUMN photo_base64 TEXT`, () => {});                     // Foto do colaborador (data URI)
  // Índice p/ a rotina de folha (varre por tipo de contrato + status)
  db.run(`CREATE INDEX IF NOT EXISTS idx_collab_contract ON collaborators(contract_type, status)`);

  // --- Dados bancários dedicados (alimentam remessa CNAB 240/400 em lote) ---
  // Colunas em vez de JSON: montar TXT posicional p/ dezenas de colaboradores exige
  // leitura tabular eficiente, não json_extract em runtime.
  db.run(`ALTER TABLE collaborators ADD COLUMN bank_code TEXT`, () => {});       // COMPE (ex: 341, 260)
  db.run(`ALTER TABLE collaborators ADD COLUMN agency TEXT`, () => {});
  db.run(`ALTER TABLE collaborators ADD COLUMN account_number TEXT`, () => {});
  db.run(`ALTER TABLE collaborators ADD COLUMN account_type TEXT`, () => {});    // Corrente | Poupança
  db.run(`ALTER TABLE collaborators ADD COLUMN pix_key TEXT`, () => {});

  // --- Matriz de Acesso por Setor + Fechadura do Arquivo Permanente ---
  // modulos_acesso: array JSON gravado automaticamente a partir do Setor no
  // momento da criação/edição das credenciais (RH não marca módulo a módulo).
  // pin_arquivo: PIN numérico de 4 dígitos, gerado uma única vez na criação das
  // credenciais — segundo fator exigido para destravar a rota Arquivo Permanente.
  db.run(`ALTER TABLE collaborators ADD COLUMN modulos_acesso TEXT`, () => {});
  db.run(`ALTER TABLE collaborators ADD COLUMN pin_arquivo TEXT`, () => {});

  // pin_auditoria: PIN de 4 dígitos ESCOLHIDO pelo próprio colaborador (não
  // sorteado como o pin_arquivo) — funciona como assinatura eletrônica ao
  // gerar o Dossiê Regulatório. Null até o colaborador definir o próprio PIN.
  db.run(`ALTER TABLE collaborators ADD COLUMN pin_auditoria TEXT`, () => {});

  // Blindagem forçada: confere via PRAGMA que as colunas realmente existem no
  // schema em disco (não confia no ALTER TABLE acima ter rodado silenciosamente
  // com sucesso) e força a criação de novo se faltar alguma, gritando no console
  // do terminal em caso de erro real.
  db.all('PRAGMA table_info(collaborators)', [], (pragmaErr, cols) => {
    if (pragmaErr) {
      console.error('[BOOT][SCHEMA-GUARD] Falha ao ler PRAGMA table_info(collaborators):', pragmaErr);
      return;
    }
    const nomes = (cols || []).map(c => c.name);
    console.log('[BOOT][SCHEMA-GUARD] Colunas atuais de collaborators:', nomes.join(', '));
    ['modulos_acesso', 'pin_arquivo'].forEach(coluna => {
      if (!nomes.includes(coluna)) {
        console.error(`[BOOT][SCHEMA-GUARD] Coluna "${coluna}" NÃO existe em collaborators — forçando ALTER TABLE agora.`);
        db.run(`ALTER TABLE collaborators ADD COLUMN ${coluna} TEXT`, (forcedErr) => {
          if (forcedErr) {
            console.error(`[BOOT][SCHEMA-GUARD] ALTER TABLE forçado de "${coluna}" FALHOU:`, forcedErr);
          } else {
            console.log(`[BOOT][SCHEMA-GUARD] Coluna "${coluna}" criada com sucesso via ALTER TABLE forçado.`);
          }
        });
      } else {
        console.log(`[BOOT][SCHEMA-GUARD] Coluna "${coluna}" confirmada presente no schema.`);
      }
    });
  });

  // Backfill único: migra remuneração + dados bancários do form_data legado p/ as
  // colunas. Roda só em linhas ainda não migradas (contract_type NULL). Idempotente.
  db.all(`SELECT id, form_data FROM collaborators WHERE contract_type IS NULL`, (err, rows) => {
    if (err || !rows) return;
    rows.forEach(r => {
      let fd = {};
      try { fd = r.form_data ? JSON.parse(r.form_data) : {}; } catch (e) {}
      db.run(
        `UPDATE collaborators SET contract_type = ?, base_salary = ?, admission_date = ?,
           bank_code = ?, agency = ?, account_number = ?, account_type = ?, pix_key = ? WHERE id = ?`,
        [fd.tipoContrato || '', parseMoney(fd.salario), fd.dataAdmissao || null,
         fd.banco || null, fd.agencia || null, fd.conta || null, fd.tipoConta || null, fd.chavePix || null, r.id]
      );
    });
  });

  // --- Débito técnico expurgado: fin_lancamentos foi substituída por fin_transacoes
  // (motor transacional único). DROP incondicional — não há caminho de volta.
  db.run(`DROP TABLE IF EXISTS fin_lancamentos`);

  // --- Convênios (faturamento Particular + Convênios/TISS; sem SUS) ---
  db.run(`CREATE TABLE IF NOT EXISTS fin_convenios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    ans TEXT,                       -- registro ANS da operadora
    tabela_taxas TEXT,              -- JSON de taxas/procedimentos (TISS)
    dias_repasse INTEGER DEFAULT 30,
    status TEXT DEFAULT 'Ativo'
  )`);
  // Modelo de Diária Global: valor fixo por dia negociado com o plano + data do
  // próximo reajuste anual (dispara alerta de renegociação ao gestor).
  db.run(`ALTER TABLE fin_convenios ADD COLUMN valor_diaria_global NUMERIC DEFAULT 0`, () => {});
  db.run(`ALTER TABLE fin_convenios ADD COLUMN data_reajuste_anual TEXT`, () => {});
  // Seed idempotente das operadoras usadas nos testes de faturamento
  db.get(`SELECT COUNT(*) AS c FROM fin_convenios`, (err, row) => {
    if (err || (row && row.c > 0)) return;
    const operadoras = ['AMIL', 'Bradesco Saúde', 'Unimed', 'SulAmérica', 'Hapvida',
      'NotreDame Intermédica', 'Prevent Senior', 'Porto Seguro Saúde', 'Cassi', 'Saúde Caixa'];
    const stmt = db.prepare(`INSERT INTO fin_convenios (nome, status) VALUES (?, 'Ativo')`);
    operadoras.forEach(nome => stmt.run([nome]));
    stmt.finalize();
  });

  // --- Motor de Contratos Financeiros de Internação (origem do Contas a Receber) ---
  // O recebimento nasce da internação e é recorrente. Este contrato define, no ato
  // da internação, quem paga e em que modalidade:
  //   • PARTICULAR → valor_base = mensalidade fixa recorrente (parcela mensal via dia_vencimento)
  //   • CONVENIO   → valor_base = diária global (valor/dia que engloba tudo; sem conta aberta MAT/MED)
  //
  // HARD RESET (só em dev): esta tabela ainda não tem dados reais. Dropamos e
  // recriamos do zero, evitando qualquer estado de schema legado.
  if (isDev) {
    db.run(`DROP TABLE IF EXISTS fin_contratos_internacao`);
  }
  db.run(`CREATE TABLE IF NOT EXISTS fin_contratos_internacao (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admission_id INTEGER,                        -- FK futura → internações
    patient_id INTEGER,                          -- link direto ao paciente
    responsavel_financeiro_id INTEGER,           -- FK → quem assume o pagamento (responsável financeiro)
    modalidade TEXT NOT NULL CHECK(modalidade IN ('PARTICULAR','CONVENIO')),
    convenio_id INTEGER REFERENCES fin_convenios(id),   -- nullable (só no CONVENIO)
    valor_base NUMERIC NOT NULL DEFAULT 0,       -- mensalidade (particular) OU diária global (convênio)
    dia_vencimento INTEGER,                      -- dia do mês p/ gerar parcelas do particular
    tipo_internacao TEXT CHECK(tipo_internacao IN ('VOLUNTARIA','INVOLUNTARIA')),
    status TEXT DEFAULT 'Ativo' CHECK(status IN ('Ativo','Encerrado')),
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT
  )`);
  db.run(`ALTER TABLE fin_contratos_internacao ADD COLUMN patient_id INTEGER`, () => {}); // migração p/ bancos legados (prod)
  db.run(`ALTER TABLE fin_contratos_internacao ADD COLUMN tipo_internacao TEXT`, () => {}); // migração p/ bancos legados (prod)
  db.run(`CREATE INDEX IF NOT EXISTS idx_contrato_admission ON fin_contratos_internacao(admission_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_contrato_resp ON fin_contratos_internacao(responsavel_financeiro_id)`);

  // Responsável Financeiro — entidade separada do paciente. Campos obrigatórios de
  // KYC bancário exigidos p/ emissão de boletos aos particulares.
  db.run(`CREATE TABLE IF NOT EXISTS fin_responsaveis (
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
  )`);

  // --- Débito técnico expurgado: fin_recebimentos foi substituída por fin_transacoes
  // (tipo='ENTRADA', entidade_tipo='PACIENTE'). DROP incondicional.
  db.run(`DROP TABLE IF EXISTS fin_recebimentos`);

  // ════════════════════════════════════════════════════════════════════════
  // MOTOR TRANSACIONAL — ERP Financeiro (nível Nibo). Única fonte de verdade.
  // AP/AR/Folha/Dashboard leem e gravam exclusivamente aqui (ver handlers
  // fin-gerar-folha/fin-list-ap/fin-list-ar/fin-get-dashboard abaixo).
  // ════════════════════════════════════════════════════════════════════════

  // Contas (bancárias e caixinhas físicos) — cada uma com saldo protegido,
  // recalculado sempre a partir do livro razão (nunca editado manualmente).
  db.run(`CREATE TABLE IF NOT EXISTS fin_contas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK(tipo IN ('BANCO','CAIXINHA_FISICO')),
    saldo_inicial NUMERIC NOT NULL DEFAULT 0,
    saldo_atual NUMERIC NOT NULL DEFAULT 0,
    status TEXT DEFAULT 'Ativo',
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  // Plano de Contas: categorias de receita/despesa + centro de custo
  db.run(`CREATE TABLE IF NOT EXISTS fin_categorias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK(tipo IN ('RECEITA','DESPESA')),
    centro_custo TEXT,
    status TEXT DEFAULT 'Ativo'
  )`);

  // Contatos financeiros — NÃO duplicam patients/collaborators (essas seguem
  // sendo a fonte única para Cliente/Colaborador). Só entidades que o ERP precisa
  // e que não existem em outro módulo: fornecedores e sócios.
  db.run(`CREATE TABLE IF NOT EXISTS fin_fornecedores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    documento TEXT,                 -- CPF ou CNPJ
    tipo_documento TEXT DEFAULT 'CNPJ' CHECK(tipo_documento IN ('CPF','CNPJ')),
    email TEXT, telefone TEXT,
    bank_code TEXT, agency TEXT, account_number TEXT, account_type TEXT, pix_key TEXT,
    cep TEXT, logradouro TEXT, numero TEXT, bairro TEXT, cidade TEXT, estado TEXT,
    status TEXT DEFAULT 'Ativo',
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS fin_socios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    documento TEXT,
    tipo_documento TEXT DEFAULT 'CPF' CHECK(tipo_documento IN ('CPF','CNPJ')),
    email TEXT, telefone TEXT,
    participacao_pct NUMERIC DEFAULT 0,
    bank_code TEXT, agency TEXT, account_number TEXT, account_type TEXT, pix_key TEXT,
    cep TEXT, logradouro TEXT, numero TEXT, bairro TEXT, cidade TEXT, estado TEXT,
    status TEXT DEFAULT 'Ativo',
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  // Livro Razão — INVIOLÁVEL. Sem endpoint de DELETE em nenhuma camada; a única
  // forma de desfazer é ESTORNADO (ver 'fin-estornar-transacao'), sempre auditado.
  // entidade_id é FK polimórfica: aponta para patients/collaborators/fin_fornecedores/
  // fin_socios conforme entidade_tipo (não há FK física do SQLite — validado em app).
  db.run(`CREATE TABLE IF NOT EXISTS fin_transacoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conta_id INTEGER NOT NULL REFERENCES fin_contas(id),
    categoria_id INTEGER REFERENCES fin_categorias(id),
    entidade_tipo TEXT CHECK(entidade_tipo IN ('PACIENTE','COLABORADOR','FORNECEDOR','SOCIO')),
    entidade_id INTEGER,
    tipo TEXT NOT NULL CHECK(tipo IN ('ENTRADA','SAIDA')),
    valor NUMERIC NOT NULL CHECK(valor > 0),
    data_competencia TEXT,
    data_vencimento TEXT,
    data_pagamento TEXT,
    status TEXT NOT NULL DEFAULT 'PREVISTO'
      CHECK(status IN ('PREVISTO','EFETIVADO','CONCILIADO','ESTORNADO','GLOSADO')),
    origem TEXT DEFAULT 'manual',                      -- manual | folha | contrato
    batch_id TEXT,                                      -- agrupa lote (ex: 'FOLHA-2026-07') p/ filtro/estorno em bloco
    observacoes TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT
  )`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_transacoes_conta ON fin_transacoes(conta_id, status)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_transacoes_entidade ON fin_transacoes(entidade_tipo, entidade_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_transacoes_categoria ON fin_transacoes(categoria_id)`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_transacoes_batch ON fin_transacoes(batch_id)`);

  // Seed idempotente: Plano de Contas padrão de clínica (facilita implantação)
  db.get(`SELECT COUNT(*) AS c FROM fin_categorias`, (err, row) => {
    if (err || (row && row.c > 0)) return;
    const plano = [
      ['Receita de Internação', 'RECEITA'],
      ['Receita de Consultas', 'RECEITA'],
      ['Despesa com Medicamentos', 'DESPESA'],
      ['Despesa com Folha de Pagamento', 'DESPESA'],
      ['Despesa de Infraestrutura', 'DESPESA'],
      ['Impostos', 'DESPESA'],
    ];
    const stmt = db.prepare(`INSERT INTO fin_categorias (nome, tipo, status) VALUES (?, ?, 'Ativo')`);
    plano.forEach(([nome, tipo]) => stmt.run([nome, tipo]));
    stmt.finalize();
  });

  // Seed idempotente: conta padrão (fallback p/ lançamentos de AP/AR/Folha que
  // ainda não têm seletor de conta bancária na tela)
  db.get(`SELECT COUNT(*) AS c FROM fin_contas`, (err, row) => {
    if (err || (row && row.c > 0)) return;
    db.run(`INSERT INTO fin_contas (nome, tipo, saldo_inicial, saldo_atual, status) VALUES ('Caixa Operacional', 'CAIXINHA_FISICO', 0, 0, 'Ativo')`);
  });

  //  Inserir prescrições simuladas
  db.get("SELECT COUNT(*) as count FROM prescriptions", (err, row) => {
    if (row && row.count === 0) {
      db.all("SELECT id FROM patients LIMIT 3", (err, pts) => {
        if (pts && pts.length > 0) {
          pts.forEach(pt => {
            db.run(`INSERT INTO prescriptions (patient_id, medicine, dosage, route, times) VALUES (?, 'Haloperidol', '5mg', 'Oral', '08:00,20:00')`, [pt.id]);
            db.run(`INSERT INTO prescriptions (patient_id, medicine, dosage, route, times) VALUES (?, 'Diazepam', '10mg', 'Oral', '22:00')`, [pt.id]);
            db.run(`INSERT INTO prescriptions (patient_id, medicine, dosage, route, times) VALUES (?, 'Clonazepam', '2mg', 'Oral', '08:00,14:00,22:00')`, [pt.id]);
          });
        }
      });
    }
  });

  // Inserir dados mockados de pacientes (APENAS em desenvolvimento e se a tabela tiver menos de 10)
  if (isDev) {
    db.get("SELECT COUNT(*) as count FROM patients", (err, row) => {
      if (row && row.count < 10) {
        const names = ['Carlos Eduardo', 'Ana Beatriz', 'Ricardo Gomes', 'Fernanda Lima', 'Paulo Roberto', 'Juliana Alves', 'Marcos Paulo', 'Camila Rocha', 'Lucas Mendes', 'Sofia Costa'];
        names.forEach((name, index) => {
          const status = index % 3 === 0 ? 'Ressocialização' : 'Internado';
          db.run(`INSERT INTO patients (name, date, status) VALUES (?, ?, ?)`, [name, '2023-10-10', status]);
        });
      }
    });
  }

  // Inserir alertas mockados se estiver vazio
  db.get("SELECT COUNT(*) as count FROM nursing_alerts", (err, row) => {
    if (row && row.count === 0) {
      db.run("INSERT INTO nursing_alerts (message, target_sector, author, status, resolved_by, resolved_at) VALUES ('Paciente do leito 3 recusando medicação', 'Médico', 'Enf. Juliana', 'active', NULL, NULL)");
      db.run("INSERT INTO nursing_alerts (message, target_sector, author, status, resolved_by, resolved_at, created_at) VALUES ('Falta dipirona no estoque do 2º andar', 'Farmácia', 'Enf. Roberto', 'resolved', 'Farm. Ana', datetime('now', '-2 hours'), datetime('now', '-5 hours'))");
    }
  });

  // Inserir relatorio plantao mockado
  db.get("SELECT COUNT(*) as count FROM shift_reports", (err, row) => {
    if (row && row.count === 0) {
      db.run("INSERT INTO shift_reports (date, status) VALUES (date('now'), 'draft')", function(err) {
        if (!err) {
          db.run("INSERT INTO shift_report_entries (report_id, hour, content, author) VALUES (?, '08:00', 'Paciente do leito 1 apresentou febre. Medicado.', 'Enf. Juliana')", [this.lastID]);
        }
      });
      
      // Seed history
      const hist = [
        { date: '2025-12-25', by: 'ENF Cleide', entries: [{ hour: '10:00', text: 'Festa de natal, tudo tranquilo.' }] },
        { date: '2026-06-15', by: 'ENF Roberto', entries: [{ hour: '07:00', text: 'Recebi plantão sem intercorrências.' }, { hour: '14:00', text: 'Paciente leito 2 agitado.' }] },
        { date: '2026-06-20', by: 'ENF Juliana', entries: [{ hour: '12:00', text: 'Medicações administradas no horário.' }] },
        { date: '2026-07-01', by: 'ENF Ana', entries: [{ hour: '08:00', text: 'Banho no leito realizado.' }] },
        { date: '2026-07-05', by: 'ENF Roberto', entries: [{ hour: '20:00', text: 'Início do plantão noturno.' }] }
      ];
      hist.forEach(r => {
        db.run("INSERT INTO shift_reports (date, status, finalized_by, council_number, finalized_at) VALUES (?, 'finalized', ?, 'COREN 99999', ?)", 
          [r.date, r.by, new Date(r.date + 'T12:00:00Z').toISOString()], 
          function(err) {
            if (!err) {
              const repId = this.lastID;
              r.entries.forEach(e => {
                db.run("INSERT INTO shift_report_entries (report_id, hour, content, author) VALUES (?, ?, ?, ?)", [repId, e.hour, e.text, r.by]);
              });
            }
          }
        );
      });
    }
  });

    db.run(`CREATE TABLE IF NOT EXISTS clinica_dados (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT,
      cnpj TEXT,
      razao_social TEXT,
      endereco TEXT,
      telefone TEXT,
      responsavel_admin TEXT,
      crm_responsavel TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    sender_name TEXT NOT NULL,
    receiver_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
    is_read INTEGER DEFAULT 0
  )`);

    // Salas de Diálogo em Grupo — membership derivado do cargo (role) em tempo
    // real (ver CHAT_ROOMS no Chat.tsx), não armazenado. A tabela guarda só o
    // histórico de mensagens por room_key.
    db.run(`CREATE TABLE IF NOT EXISTS chat_group_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_key TEXT NOT NULL,
    sender_id INTEGER NOT NULL,
    sender_name TEXT NOT NULL,
    content TEXT NOT NULL,
    timestamp TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  // Administrador inicial: criado automaticamente no primeiro uso.
  // Login: admin  |  Senha: Admin@2026
  // IMPORTANTE: trocar a senha após o primeiro login via Recursos Humanos.
  db.get("SELECT COUNT(*) as count FROM collaborators WHERE form_data LIKE '%systemLogin%'", (err, row) => {
    if (!err && row && row.count === 0) {
      const defaultPassword = 'Admin@2026';
      const hashed = hashPassword(defaultPassword);
      const adminFormData = JSON.stringify({
        nome: 'Administrador', cpf: '', rg: '', dataNascimento: '', genero: '', estadoCivil: '', nomeMae: '',
        telefone: '', email: '', emailCorp: '',
        cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '',
        cargo: 'Diretor', departamento: 'Diretoria', responsavelSetor: true, tipoContrato: '', cargaHoraria: '', salario: '', dataAdmissao: '',
        banco: '', agencia: '', conta: '', tipoConta: '', chavePix: '',
        registroConselho: '', ufConselho: '', especialidade: '',
        hasSystemAccess: true, systemLogin: 'admin', systemPassword: '', confirmPassword: ''
      });
      db.run(
        "INSERT INTO collaborators (name, role, department, status, phone, email, form_data, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ['Administrador', 'Diretor', 'Diretoria', 'Ativo', '', '', adminFormData, hashed],
        function(err2) {
          if (!err2) console.log('[SISTEMA] Administrador inicial criado. Login: admin | Senha: Admin@2026 — Troque após o primeiro acesso.');
        }
      );
    }
  });
});
}

// IPC Handlers para o React se comunicar com o banco de dados


ipcMain.handle('send-chat-message', (event, { sender_id, sender_name, receiver_id, content }) => {
  return new Promise((resolve, reject) => {
    db.run("INSERT INTO messages (sender_id, sender_name, receiver_id, content) VALUES (?, ?, ?, ?)", [sender_id, sender_name, receiver_id, content], function(err) {
      if (err) reject(err);
      else resolve({ success: true, id: this.lastID });
    });
  });
});

ipcMain.handle('get-chat-messages', (event, { user1_id, user2_id }) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?) ORDER BY timestamp ASC", [user1_id, user2_id, user2_id, user1_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
});

ipcMain.handle('mark-chat-messages-read', (event, { sender_id, receiver_id }) => {
  return new Promise((resolve, reject) => {
    db.run("UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ?", [sender_id, receiver_id], function(err) {
      if (err) reject(err);
      else resolve(true);
    });
  });
});

ipcMain.handle('get-unread-messages-count', (event, { receiver_id }) => {
  return new Promise((resolve, reject) => {
    db.get("SELECT COUNT(*) as count FROM messages WHERE receiver_id = ? AND is_read = 0", [receiver_id], (err, row) => {
      if (err) reject(err);
      else resolve(row ? row.count : 0);
    });
  });
});

ipcMain.handle('get-chat-contacts', (event, { current_user_id }) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT id, name, role, department, form_data, photo_base64 FROM collaborators WHERE status = 'Ativo' AND id != ?", [current_user_id], (err, rows) => {
      if (err) return reject(err);
      const contacts = [];
      for (const row of rows) {
        if (row.form_data) {
          try {
            const fd = JSON.parse(row.form_data);
            if (fd.hasSystemAccess) {
              contacts.push({ id: row.id, name: row.name, role: row.role, department: row.department, photo_base64: row.photo_base64 || null });
            }
          } catch(e) {}
        }
      }
      resolve(contacts);
    });
  });
});


ipcMain.handle('get-chat-group-messages', (event, { room_key }) => {
  return new Promise((resolve, reject) => {
    if (!room_key) return resolve([]);
    db.all("SELECT * FROM chat_group_messages WHERE room_key = ? ORDER BY timestamp ASC", [room_key], (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
});

ipcMain.handle('send-chat-group-message', (event, { room_key, sender_id, sender_name, content }) => {
  return new Promise((resolve, reject) => {
    if (!room_key || !sender_id || !content) return reject(new Error('Dados incompletos.'));
    db.run("INSERT INTO chat_group_messages (room_key, sender_id, sender_name, content) VALUES (?, ?, ?, ?)", [room_key, sender_id, sender_name, content], function(err) {
      if (err) reject(err);
      else resolve({ success: true, id: this.lastID });
    });
  });
});

// Preview de avatar na tela de login: busca só nome+foto pelo systemLogin, nunca
// senha/hash. Usado para trocar a silhueta padrão pela foto real enquanto o
// usuário digita o campo "Usuário", antes de autenticar.
ipcMain.handle('get-login-avatar-preview', (event, { login }) => {
  return new Promise((resolve, reject) => {
    if (!login) return resolve(null);
    db.all(
      "SELECT name, form_data, photo_base64 FROM collaborators WHERE status = 'Ativo' AND json_extract(form_data, '$.systemLogin') = ?",
      [login],
      (err, rows) => {
        if (err) return reject(err);
        for (const r of rows || []) {
          let fd = {};
          try { fd = r.form_data ? JSON.parse(r.form_data) : {}; } catch (e) {}
          if (fd.systemLogin === login) {
            return resolve({ name: r.name, photo_base64: r.photo_base64 || null });
          }
        }
        resolve(null);
      }
    );
  });
});

ipcMain.handle('login-user', (event, { login, password }) => {
  return new Promise((resolve, reject) => {
    if (!login || !password) return resolve(null);

    // Casamento exato do login (systemLogin) via json_extract — mesma técnica já
    // usada na checagem de duplicidade em create/update-collaborator. Antes disto
    // havia um "fast path" com LIKE mal formado que casava qualquer colaborador
    // com form_data contendo a CHAVE "systemLogin" (não o valor), retornava só
    // essa linha arbitrária e nunca caía no fallback correto — na prática só o
    // primeiro colaborador com acesso cadastrado conseguia logar.
    db.all(
      "SELECT id, name, role, department, password_hash, form_data, modulos_acesso, photo_base64 FROM collaborators WHERE status = 'Ativo' AND json_extract(form_data, '$.systemLogin') = ?",
      [login],
      (err, rows) => {
        if (err) return reject(err);
        tryMatch(rows || []);
      }
    );

    function tryMatch(rows) {
      for (const r of rows) {
        let fd = {};
        try { fd = r.form_data ? JSON.parse(r.form_data) : {}; } catch (e) {}
        if (fd.systemLogin !== login) continue;

        // Migração automática: senha legada em texto plano
        if (r.password_hash) {
          if (!verifyPassword(password, r.password_hash)) continue;
        } else if (fd.systemPassword) {
          // legado — só aceita se baterem, e migra no ato
          if (fd.systemPassword !== password) continue;
          const hashed = hashPassword(password);
          db.run('UPDATE collaborators SET password_hash = ? WHERE id = ?', [hashed, r.id]);
        } else {
          continue;
        }

        // Registro de conselho (COREN/CRM/CRP...) para assinaturas/autoria
        const council = fd.registroConselho ? `${fd.registroConselho}${fd.ufConselho ? '/' + fd.ufConselho : ''}` : '';

        // Sucesso — abre uma sessão NOVA com token próprio (multi-sessão real:
        // cada login tem seu próprio token/entrada no Map, nunca sobrescreve a
        // sessão de outro usuário já logado de outra máquina/aba).
        let modulosAcesso = [];
        try { modulosAcesso = JSON.parse(r.modulos_acesso || '[]'); } catch (e) { modulosAcesso = []; }
        const token = crypto.randomUUID();
        const novaSessao = {
          token, id: r.id, name: r.name, role: r.role, department: r.department,
          gender: fd.genero || 'Não Informado', council, modulosAcesso,
          photo_base64: r.photo_base64 || null,
          loginAt: Date.now(), expiresAt: Date.now() + SESSION_TTL_MS,
        };
        sessions.set(token, novaSessao);
        recordAudit('login', r.id, r.name, 'auth', null, { method: 'password' });
        return resolve({
          token, id: r.id, name: r.name, role: r.role, department: r.department,
          gender: novaSessao.gender, council, photo_base64: novaSessao.photo_base64,
        });
      }
      // Nenhum match
      recordAudit('login_failed', null, login, 'auth', null, { reason: 'invalid_credentials' });
      resolve(null);
    }
  });
});

ipcMain.handle('logout-user', (event) => {
  const activeSession = getActiveSession();
  if (activeSession) {
    recordAudit('logout', activeSession.id, activeSession.name, 'auth', null, null);
    sessions.delete(activeSession.token);
  }
  return { success: true };
});

ipcMain.handle('get-current-session', (event) => {
  const activeSession = getActiveSession();
  if (!activeSession) return null;
  if (Date.now() > activeSession.expiresAt) {
    recordAudit('session_expired', activeSession.id, activeSession.name, 'auth', null, null);
    sessions.delete(activeSession.token);
    return null;
  }
  return { token: activeSession.token, id: activeSession.id, name: activeSession.name, role: activeSession.role, department: activeSession.department, gender: activeSession.gender, council: activeSession.council || '', photo_base64: activeSession.photo_base64 || null };
});

ipcMain.handle('get-all-patients', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT p.*, m.treatment_type, m.comorbidities FROM patients p LEFT JOIN medical_profiles m ON p.id = m.patient_id ORDER BY p.id ASC", (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

// Confirma a senha do usuário logado (ex.: assinatura de passagem de plantão).
// Substitui a senha fixa '1234' que existia no front.
ipcMain.handle('verify-my-password', (event, { password } = {}) => {
  return new Promise((resolve) => {
    if (!getActiveSession()) return resolve({ ok: false, reason: 'no_session' });
    db.get("SELECT password_hash FROM collaborators WHERE id = ?", [getActiveSession().id], (err, row) => {
      if (err || !row || !row.password_hash) return resolve({ ok: false, reason: 'no_hash' });
      const ok = verifyPassword(password || '', row.password_hash);
      recordAudit(ok ? 'password_confirm' : 'password_confirm_failed', getActiveSession().id, getActiveSession().name, 'auth', null, null);
      resolve({ ok });
    });
  });
});

// Dossiê completo do paciente para o Arquivo Morto — agrega todos os setores num
// único retorno. NÃO passa pelo guard de arquivamento (é o canal sancionado para
// ver dados de paciente com alta). Espelha os SELECTs dos handlers de cada setor.
ipcMain.handle('get-archive-dossier', (event, patient_id) => {
  const all = (sql, params = []) => new Promise((res, rej) => db.all(sql, params, (e, rows) => e ? rej(e) : res(rows || [])));
  const one = (sql, params = []) => new Promise((res, rej) => db.get(sql, params, (e, row) => e ? rej(e) : res(row || null)));
  return Promise.all([
    one('SELECT p.*, m.treatment_type, m.comorbidities FROM patients p LEFT JOIN medical_profiles m ON p.id = m.patient_id WHERE p.id = ?', [patient_id]),
    all('SELECT * FROM medical_records WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    one('SELECT * FROM medical_profiles WHERE patient_id = ?', [patient_id]),
    all('SELECT * FROM medical_exams WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM vitals_daily WHERE patient_id = ? ORDER BY date DESC', [patient_id]),
    all('SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM administrations_log WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM evolutions WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM trichotomies WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM psychology_notes WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM psychology_scales WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM social_contacts WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM social_calls WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    one('SELECT * FROM social_documents WHERE patient_id = ?', [patient_id]),
    all('SELECT * FROM nutrition_records WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM pharmacy_dispensations WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM patient_documents WHERE patient_id = ? ORDER BY created_at DESC', [patient_id]),
    all('SELECT * FROM patient_photos WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM patient_admissions WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM ressocializacoes WHERE patient_id = ? ORDER BY id DESC', [patient_id]),
    all('SELECT * FROM clin_pts_evolucoes WHERE paciente_id = ? ORDER BY data_registro DESC, id DESC', [patient_id]),
  ]).then((r) => {
    const [patient, medicalRecords, medicalProfile, medicalExams, vitals, prescriptions, administrations, evolutions, trichotomies, psychologyNotes, psychologyScales, socialContacts, socialCalls, socialDocuments, nutrition, pharmacy, documents, photos, admissions, ressocializacoes, ptsEvolucoes] = r;
    if (getActiveSession() && patient) {
      recordAudit('archive_dossier_view', getActiveSession().id, getActiveSession().name, 'patient', patient_id, { name: patient.name });
    }
    return {
      patient,
      sectors: {
        medico: { records: medicalRecords, profile: medicalProfile, exams: medicalExams },
        enfermagem: { vitals, prescriptions, administrations, evolutions, trichotomies },
        psicologia: { notes: psychologyNotes, scales: psychologyScales },
        servicoSocial: { contacts: socialContacts, calls: socialCalls, documents: socialDocuments },
        nutricao: { records: nutrition },
        farmacia: { dispensations: pharmacy },
        documentos: { documents, photos },
        pts: { evolucoes: ptsEvolucoes },
      },
      admissions,
      ressocializacoes,
    };
  });
});


ipcMain.handle('add-ressocializacao', (event, data) => {
  return new Promise((resolve, reject) => {
    db.run(
      'INSERT INTO ressocializacoes (patient_id, tipo, data_saida, data_retorno, responsavel_nome, motivo, created_at, form_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [data.patient_id, data.tipo, data.data_saida, data.data_retorno, data.responsavel_nome, data.motivo, new Date().toISOString(), data.form_data || ''],
      function(err) {
        if (err) reject(err);
        else resolve({ id: this.lastID });
      }
    );
  });
});

ipcMain.handle('get-ressocializacoes', (event, patientId) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM ressocializacoes WHERE patient_id = ? ORDER BY created_at DESC', [patientId], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('get-patients', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT p.*, m.treatment_type, m.comorbidities FROM patients p LEFT JOIN medical_profiles m ON p.id = m.patient_id WHERE p.status != 'Alta' ORDER BY p.id ASC", (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-patient', (event, patient) => {
  return new Promise((resolve, reject) => {
    const { 
      name, date, status, cpf, rg, 
      patient_cep, patient_street, patient_number, patient_neighborhood, patient_city, patient_state,
      resp_name, resp_cpf, resp_rg, resp_phone, resp_phone_fixed,
      resp_cep, resp_street, resp_number, resp_neighborhood, resp_city, resp_state,
      modality, health_plan, health_plan_card, health_plan_validity
    } = patient;
    db.run(`INSERT INTO patients (name, date, status, cpf, rg, patient_cep, patient_street, patient_number, patient_neighborhood, patient_city, patient_state, resp_name, resp_cpf, resp_rg, resp_phone, resp_phone_fixed, resp_cep, resp_street, resp_number, resp_neighborhood, resp_city, resp_state, alta_type, modality, health_plan, health_plan_card, health_plan_validity, birth_date, father_name, mother_name) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, 
      [
        patient.name, patient.date, patient.status, patient.cpf, patient.rg, patient.patient_cep, patient.patient_street, patient.patient_number, patient.patient_neighborhood, patient.patient_city, patient.patient_state,
        patient.resp_name, patient.resp_cpf, patient.resp_rg, patient.resp_phone, patient.resp_phone_fixed, patient.resp_cep, patient.resp_street, patient.resp_number, patient.resp_neighborhood, patient.resp_city, patient.resp_state, patient.alta_type, patient.modality, patient.health_plan, patient.health_plan_card, patient.health_plan_validity, patient.birth_date, patient.father_name, patient.mother_name
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          const newPatientId = this.lastID;
          if (patient.resp_name && patient.resp_phone) {
            db.run(`INSERT INTO social_contacts (patient_id, name, relationship, phone) VALUES (?, ?, 'Responsável', ?)`, 
              [newPatientId, patient.resp_name, patient.resp_phone], 
              function(err2) {
                if (err2) console.error("Erro ao salvar contato social automático:", err2);
                resolve({ id: newPatientId, ...patient });
              }
            );
          } else {
            resolve({ id: newPatientId, ...patient });
          }
        }
      }
    );
  });
});

ipcMain.handle('update-patient-status', (event, { id, status, alta_type }) => {
  return new Promise((resolve, reject) => {
    if (alta_type) {
      db.run("UPDATE patients SET status = ?, alta_type = ? WHERE id = ?", [status, alta_type, id], function(err) {
        if (err) reject(err);
        else resolve({ success: true });
      });
    } else {
      db.run("UPDATE patients SET status = ? WHERE id = ?", [status, id], function(err) {
        if (err) reject(err);
        else resolve({ success: true });
      });
    }
  });
});

ipcMain.handle('get-medical-records', async (event, patientId) => {
  if (await isPatientArchived(patientId)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM medical_records WHERE patient_id = ? ORDER BY id DESC", [patientId], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-medical-record', (event, record) => {
  return new Promise((resolve, reject) => {
    db.run(`INSERT INTO medical_records (patient_id, date, notes, type, complaint, cid, prescription, exams) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, 
      [record.patient_id, record.date, record.notes || '', record.type, record.complaint, record.cid, record.prescription, record.exams], function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, ...record });
    });
  });
});

// Receituário de Controle Especial — gatilho duplo: grava na tabela lida pela
// Farmácia (rastreabilidade) E no prontuário do paciente (medical_records).
ipcMain.handle('create-special-prescription', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const { patient_id, patient_name, patient_address, tipo, items, buyer, prescriber } = data;
    if (!patient_id) return reject(new Error('Paciente não informado.'));
    if (!['Simples', 'Branca', 'Azul', 'Amarela'].includes(tipo)) return reject(new Error('Tipo de receita inválido.'));
    const list = Array.isArray(items) ? items.filter(i => i && String(i.farmaco || '').trim()) : [];
    if (list.length === 0) return reject(new Error('Inclua ao menos um fármaco na prescrição.'));
    if (!prescriber || !String(prescriber.nome || '').trim() || !String(prescriber.crm || '').trim()) {
      return reject(new Error('Dados do prescritor (nome e CRM) são obrigatórios.'));
    }
    const b = buyer || {};
    const itemsJson = JSON.stringify(list);
    const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
    const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));

    (async () => {
      await run('BEGIN');
      try {
        // 1) Tabela lida pela Farmácia
        const ins = await run(
          `INSERT INTO special_prescriptions
             (patient_id, patient_name, patient_address, tipo, items,
              buyer_name, buyer_rg, buyer_orgao, buyer_phone, buyer_address,
              prescriber_name, prescriber_crm, status, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Emitida', ?)`,
          [patient_id, patient_name || null, patient_address || null, tipo, itemsJson,
           b.nome || null, b.rg || null, b.orgao || null, b.telefone || null, b.endereco || null,
           prescriber.nome.trim(), prescriber.crm.trim(), getActiveSession()?.id || null]
        );
        // 2) Prontuário do paciente (histórico)
        const resumo = list.map(i => `${i.farmaco} ${i.concentracao || ''} — ${i.quantidade || ''} (${i.forma || ''}); ${i.posologia || ''}`).join(' | ');
        await run(
          `INSERT INTO medical_records (patient_id, date, notes, type, prescription)
           VALUES (?, ?, ?, 'Receituário de Controle Especial', ?)`,
          [patient_id, new Date().toLocaleString('pt-BR'), `Receita ${tipo} — ${resumo}`, itemsJson]
        );

        // Motor de roteamento de demanda: para cada item, checa o estoque real.
        //   estoque > 0            → fluxo normal (nada a fazer)
        //   sem estoque + família  → SOLICITACAO_FAMILIA (Serviço Social)
        //   sem estoque + clínica  → COMPRA_CLINICA (Farmácia → Administrativo)
        for (const it of list) {
          const est = await get('SELECT quantidade_atual FROM farm_estoque WHERE lower(nome_medicamento) = lower(?)', [String(it.farmaco).trim()]);
          const emEstoque = est && (est.quantidade_atual || 0) > 0;
          if (emEstoque) continue;
          const tipoDemanda = it.solicitar_familia ? 'SOLICITACAO_FAMILIA' : 'COMPRA_CLINICA';
          await run(
            `INSERT INTO farm_demandas_falta (patient_id, patient_name, medicamento_solicitado, origem_receita_id, tipo_demanda, status)
             VALUES (?, ?, ?, ?, ?, 'PENDENTE')`,
            [patient_id, patient_name || null, String(it.farmaco).trim(), ins.lastID, tipoDemanda]
          );
        }

        await run('COMMIT');
        if (getActiveSession()) recordAudit('special_prescription_create', getActiveSession().id, getActiveSession().name, 'special_prescription', ins.lastID, { patient_id, tipo, itens: list.length });
        resolve({ success: true, id: ins.lastID });
      } catch (e) {
        await run('ROLLBACK').catch(() => {});
        reject(e);
      }
    })();
  });
});

// Receituários especiais — lido pelo Módulo Farmácia (rastreabilidade)
ipcMain.handle('get-special-prescriptions', (event, { patient_id } = {}) => {
  return new Promise((resolve, reject) => {
    let sql = 'SELECT * FROM special_prescriptions';
    const p = [];
    if (patient_id) { sql += ' WHERE patient_id = ?'; p.push(patient_id); }
    sql += ' ORDER BY id DESC';
    db.all(sql, p, (err, rows) => err ? reject(err) : resolve(rows || []));
  });
});

// Estoque simples — alimenta o autocomplete de fármacos do Receituário
ipcMain.handle('get-farm-estoque', () => {
  return new Promise((resolve, reject) => {
    db.all('SELECT id, nome_medicamento, quantidade_atual FROM farm_estoque ORDER BY nome_medicamento ASC',
      [], (err, rows) => err ? reject(err) : resolve(rows || []));
  });
});

// Demandas de falta (roteamento). Filtra por tipo (COMPRA_CLINICA | SOLICITACAO_FAMILIA) e status.
ipcMain.handle('get-farm-demandas', (event, { tipo_demanda, status } = {}) => {
  return new Promise((resolve, reject) => {
    let sql = 'SELECT * FROM farm_demandas_falta WHERE 1=1';
    const p = [];
    if (tipo_demanda) { sql += ' AND tipo_demanda = ?'; p.push(tipo_demanda); }
    if (status) { sql += ' AND status = ?'; p.push(status); }
    sql += ' ORDER BY id DESC';
    db.all(sql, p, (err, rows) => err ? reject(err) : resolve(rows || []));
  });
});

// Marca uma demanda como resolvida
ipcMain.handle('resolve-farm-demanda', (event, { id } = {}) => {
  return new Promise((resolve, reject) => {
    if (!id) return reject(new Error('Demanda inválida.'));
    db.run("UPDATE farm_demandas_falta SET status='RESOLVIDO' WHERE id=?", [id], function (err) {
      if (err) return reject(err);
      if (getActiveSession()) recordAudit('farm_demanda_resolve', getActiveSession().id, getActiveSession().name, 'farm_demandas_falta', id, null);
      resolve({ success: true });
    });
  });
});

// Inventário do Fechamento do Ciclo de Suprimentos — farm_produtos/farm_movimentacoes.
// Saldo dinâmico + flags de controlado (Portaria 344/98) e estoque mínimo, para o
// FarmaciaDashboard e para o bloqueio de "Administrar" na tela de Enfermagem.
ipcMain.handle('get-farm-produtos', (event) => {
  // Leitura liberada também pra ENFERMAGEM (não só FARMACIA): é o que alimenta
  // o bloqueio do botão "Administrar" na grade de aprazamento — sem isso o
  // saldo fica invisível pra quem precisa decidir se pode administrar ou não.
  const accessErr = checkModuleAccess('FARMACIA') && checkModuleAccess('ENFERMAGEM');
  if (accessErr) return Promise.reject(new Error(accessErr));
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM farm_produtos ORDER BY nome_medicamento ASC', [], (err, produtos) => {
      if (err) return reject(err);
      if (!produtos || produtos.length === 0) return resolve([]);
      db.all(
        `SELECT produto_id, tipo, quantidade, validade FROM farm_movimentacoes
         WHERE tipo IN ('ENTRADA','SAIDA_PACIENTE','PERDA_VENCIMENTO')
         ORDER BY produto_id ASC, validade IS NULL ASC, validade ASC, data_hora ASC, id ASC`,
        [],
        (movErr, movs) => {
          if (movErr) return reject(movErr);
          // FEFO (First-Expired-First-Out): consome os lotes que vencem primeiro
          // antes dos que vencem depois, pra saber qual validade ainda está "ativa"
          // no saldo restante do produto (não é só a validade da última compra).
          const porProduto = {};
          for (const m of (movs || [])) {
            (porProduto[m.produto_id] = porProduto[m.produto_id] || []).push(m);
          }
          const hoje = new Date().toISOString().split('T')[0];
          const resultado = produtos.map(p => {
            const lista = porProduto[p.id] || [];
            const lotes = lista.filter(m => m.tipo === 'ENTRADA' && m.validade).map(m => ({ validade: m.validade, restante: m.quantidade }));
            lotes.sort((a, b) => a.validade < b.validade ? -1 : a.validade > b.validade ? 1 : 0);
            let consumo = lista.filter(m => m.tipo !== 'ENTRADA').reduce((s, m) => s + m.quantidade, 0);
            for (const lote of lotes) {
              if (consumo <= 0) break;
              const abatido = Math.min(lote.restante, consumo);
              lote.restante -= abatido;
              consumo -= abatido;
            }
            const proximoLote = lotes.find(l => l.restante > 0);
            let status_validade = 'OK';
            let dias_para_vencer = null;
            if (proximoLote) {
              dias_para_vencer = Math.ceil((new Date(proximoLote.validade) - new Date(hoje)) / 86400000);
              status_validade = dias_para_vencer < 0 ? 'VENCIDO' : dias_para_vencer <= 60 ? 'ALERTA' : 'OK';
            }
            return { ...p, proxima_validade: proximoLote ? proximoLote.validade : null, dias_para_vencer, status_validade };
          });
          resolve(resultado);
        }
      );
    });
  });
});

// Ficha de Novo Produto — cadastro no catálogo sem movimentar estoque
// (saldo nasce zerado; entradas de fato passam por farm-registrar-entrada).
ipcMain.handle('farm-create-produto', (event, data = {}) => {
  const session = getActiveSession();
  if (!session) return Promise.reject(new Error('Sessão inválida — refaça o login.'));
  const accessErr = checkModuleAccess('FARMACIA');
  if (accessErr) return Promise.reject(new Error(accessErr));
  const nome = data.nome_medicamento ? String(data.nome_medicamento).trim() : '';
  if (!nome) return Promise.reject(new Error('Nome comercial não informado.'));
  const estoque_minimo = data.estoque_minimo != null ? Number(data.estoque_minimo) : 0;
  if (!estoque_minimo && estoque_minimo !== 0) return Promise.reject(new Error('Quantidade mínima inválida.'));

  const get = (sql, params) => new Promise((res, rej) => db.get(sql, params, (e, row) => e ? rej(e) : res(row)));
  const run = (sql, params) => new Promise((res, rej) => db.run(sql, params, function (e) { e ? rej(e) : res(this); }));

  return (async () => {
    const existente = await get('SELECT id FROM farm_produtos WHERE lower(nome_medicamento) = lower(?)', [nome]);
    if (existente) throw new Error('Já existe um produto cadastrado com esse nome comercial.');
    try {
      await run('BEGIN TRANSACTION');
      const ins = await run(
        `INSERT INTO farm_produtos
          (nome_medicamento, controlado_344, saldo_atual, estoque_minimo, tipo, principio_ativo, laboratorio, codigo_barras, concentracao, forma_farmaceutica, via_administracao, custo_unitario)
         VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          nome, data.controlado_344 ? 1 : 0, estoque_minimo,
          data.tipo || 'Medicamento', data.principio_ativo || null, data.laboratorio || null,
          data.codigo_barras || null, data.concentracao || null, data.forma_farmaceutica || null,
          data.via_administracao || null, data.custo_unitario != null ? Number(data.custo_unitario) : 0
        ]
      );
      const produtoId = ins.lastID;
      const quantidadeInicial = Number(data.quantidade_inicial);
      if (data.lote && data.validade && quantidadeInicial > 0) {
        await run('UPDATE farm_produtos SET saldo_atual = saldo_atual + ? WHERE id = ?', [quantidadeInicial, produtoId]);
        await run(
          `INSERT INTO farm_movimentacoes (produto_id, tipo, quantidade, paciente_id, usuario_id, usuario_nome, lote, validade) VALUES (?, 'ENTRADA', ?, NULL, ?, ?, ?, ?)`,
          [produtoId, quantidadeInicial, session.id, session.name, String(data.lote).trim(), data.validade]
        );
      }
      await run('COMMIT');
      recordAudit('farm_produto_create', session.id, session.name, 'farm_produtos', produtoId, { nome_medicamento: nome });
      return { id: produtoId };
    } catch (e) {
      await run('ROLLBACK').catch(() => {});
      throw e;
    }
  })();
});

ipcMain.handle('get-farm-movimentacoes', (event, { produto_id } = {}) => {
  const accessErr = checkModuleAccess('FARMACIA');
  if (accessErr) return Promise.reject(new Error(accessErr));
  return new Promise((resolve, reject) => {
    let sql = 'SELECT * FROM farm_movimentacoes WHERE 1=1';
    const p = [];
    if (produto_id) { sql += ' AND produto_id = ?'; p.push(produto_id); }
    sql += ' ORDER BY data_hora DESC, id DESC LIMIT 500';
    db.all(sql, p, (err, rows) => err ? reject(err) : resolve(rows || []));
  });
});

// Registrar Entrada — abastece o saldo (compra/reposição). Cria o produto no
// catálogo se ainda não existir (upsert por nome, case-insensitive).
ipcMain.handle('farm-registrar-entrada', (event, data = {}) => {
  const session = getActiveSession();
  if (!session) return Promise.reject(new Error('Sessão inválida — refaça o login.'));
  const accessErr = checkModuleAccess('FARMACIA');
  if (accessErr) return Promise.reject(new Error(accessErr));
  const nome = data.nome_medicamento ? String(data.nome_medicamento).trim() : '';
  const quantidade = Number(data.quantidade);
  const controlado_344 = data.controlado_344 ? 1 : 0;
  const estoque_minimo = data.estoque_minimo != null ? Number(data.estoque_minimo) : null;
  const lote = data.lote ? String(data.lote).trim() : '';
  const validade = data.validade ? String(data.validade).trim() : '';
  if (!nome) return Promise.reject(new Error('Medicamento não informado.'));
  if (!quantidade || quantidade <= 0) return Promise.reject(new Error('Quantidade de entrada inválida.'));
  if (!lote) return Promise.reject(new Error('Número do lote é obrigatório — controle sanitário de validade.'));
  if (!validade) return Promise.reject(new Error('Data de validade é obrigatória — controle sanitário de validade.'));

  const get = (sql, params) => new Promise((res, rej) => db.get(sql, params, (e, row) => e ? rej(e) : res(row)));
  const run = (sql, params) => new Promise((res, rej) => db.run(sql, params, function (e) { e ? rej(e) : res(this); }));

  return (async () => {
    let produto = await get('SELECT * FROM farm_produtos WHERE lower(nome_medicamento) = lower(?)', [nome]);
    try {
      await run('BEGIN TRANSACTION');
      if (!produto) {
        const ins = await run(
          'INSERT INTO farm_produtos (nome_medicamento, controlado_344, saldo_atual, estoque_minimo) VALUES (?, ?, 0, ?)',
          [nome, controlado_344, estoque_minimo || 0]
        );
        produto = { id: ins.lastID };
      }
      await run('UPDATE farm_produtos SET saldo_atual = saldo_atual + ? WHERE id = ?', [quantidade, produto.id]);
      const mov = await run(
        `INSERT INTO farm_movimentacoes (produto_id, tipo, quantidade, paciente_id, usuario_id, usuario_nome, lote, validade) VALUES (?, 'ENTRADA', ?, NULL, ?, ?, ?, ?)`,
        [produto.id, quantidade, session.id, session.name, lote, validade]
      );
      await run('COMMIT');
      recordAudit('farm_mov_entrada', session.id, session.name, 'farm_movimentacoes', mov.lastID, { produto_id: produto.id, nome_medicamento: nome, quantidade, lote, validade });
      return { id: produto.id };
    } catch (e) {
      await run('ROLLBACK').catch(() => {});
      throw e;
    }
  })();
});

// ===================== Dossiê Regulatório =====================
// Módulo de fiscalização: alimentação descentralizada (RH/Financeiro/Operacional)
// de documentos, compilados sob demanda em pacote A4 por setor com Termo de Recebimento.

// Origem → módulo obrigatório de quem está subindo o documento. A origem NUNCA
// é confiada ao payload do front sem checar se a sessão realmente tem o módulo.
const DOSSIE_ORIGEM_MODULO = {
  RH: 'RH',
  FINANCEIRO: 'FINANCEIRO',
  OPERACIONAL: 'ADMINISTRATIVO',
};

// department (livre, em português — "Farmácia", "Enfermagem" etc.) → setor_alvo
// do dossiê. Documento de RH herda o setor do colaborador; nunca é o front que decide.
const DOSSIE_DEPARTMENT_SETOR = {
  'Enfermagem': 'ENFERMAGEM',
  'Farmácia': 'FARMACIA',
  'Médico': 'MEDICO',
  'Administrativo': 'ADMINISTRATIVO',
};

ipcMain.handle('dossie-upload-documento', (event, data = {}) => {
  const session = getActiveSession();
  if (!session) return Promise.reject(new Error('Sessão inválida — refaça o login.'));
  const { origem, setor_alvo, colaborador_id, nome_documento, arquivo_nome, arquivo_tipo, arquivo_url, data_validade } = data;
  if (!['RH', 'FINANCEIRO', 'OPERACIONAL'].includes(origem)) return Promise.reject(new Error('Origem inválida.'));
  const moduloExigido = DOSSIE_ORIGEM_MODULO[origem];
  const rbacErr = checkModuleAccess(moduloExigido);
  if (rbacErr) return Promise.reject(new Error(rbacErr));
  if (!nome_documento || !String(nome_documento).trim()) return Promise.reject(new Error('Nome do documento é obrigatório.'));
  if (!arquivo_nome || !arquivo_tipo || !arquivo_url) return Promise.reject(new Error('Arquivo inválido ou não anexado.'));
  if (origem === 'RH' && !colaborador_id) return Promise.reject(new Error('Documento de RH exige colaborador vinculado.'));

  const get = (sql, params) => new Promise((res, rej) => db.get(sql, params, (e, row) => e ? rej(e) : res(row)));

  return (async () => {
    let setorFinal = setor_alvo || 'TODOS';
    if (origem === 'RH') {
      const colaborador = await get('SELECT department FROM collaborators WHERE id = ?', [colaborador_id]);
      if (!colaborador) throw new Error('Colaborador não encontrado.');
      setorFinal = DOSSIE_DEPARTMENT_SETOR[colaborador.department] || 'ADMINISTRATIVO';
    }
    if (!['TODOS', 'ENFERMAGEM', 'FARMACIA', 'MEDICO', 'ADMINISTRATIVO'].includes(setorFinal)) {
      throw new Error('Setor-alvo inválido.');
    }
    return new Promise((resolve, reject) => {
      db.run(
        `INSERT INTO sys_dossie_documentos
          (origem, setor_alvo, colaborador_id, nome_documento, arquivo_nome, arquivo_tipo, arquivo_url, data_validade, usuario_id, usuario_nome)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [origem, setorFinal, colaborador_id || null, String(nome_documento).trim(), arquivo_nome, arquivo_tipo, arquivo_url, data_validade || null, session.id, session.name],
        function (err) {
          if (err) return reject(err);
          recordAudit('dossie_documento_upload', session.id, session.name, 'sys_dossie_documentos', this.lastID, { origem, setor_alvo: setorFinal, colaborador_id: colaborador_id || null, nome_documento });
          resolve({ id: this.lastID });
        }
      );
    });
  })();
});

ipcMain.handle('dossie-list-documentos', (event, filtros = {}) => {
  const session = getActiveSession();
  if (!session) return Promise.reject(new Error('Sessão inválida — refaça o login.'));
  const { origem, setor_alvo, colaborador_id } = filtros;
  let sql = 'SELECT * FROM sys_dossie_documentos WHERE 1=1';
  const p = [];
  if (origem) { sql += ' AND origem = ?'; p.push(origem); }
  if (setor_alvo) { sql += ' AND (setor_alvo = ? OR setor_alvo = ?)'; p.push(setor_alvo, 'TODOS'); }
  if (colaborador_id) { sql += ' AND colaborador_id = ?'; p.push(colaborador_id); }
  sql += ' ORDER BY created_at DESC, id DESC';
  return new Promise((resolve, reject) => {
    db.all(sql, p, (err, rows) => err ? reject(err) : resolve(rows || []));
  });
});

// PIN de auditoria: definido pelo próprio colaborador (diferente do pin_arquivo
// sorteado) — funciona como assinatura eletrônica na geração do Dossiê.
ipcMain.handle('auth-set-pin-auditoria', (event, pin) => {
  const session = getActiveSession();
  if (!session) return Promise.reject(new Error('Sessão inválida — refaça o login.'));
  const pinStr = String(pin || '').trim();
  if (!/^\d{4}$/.test(pinStr)) return Promise.reject(new Error('O PIN de auditoria deve ter exatamente 4 dígitos.'));
  return new Promise((resolve, reject) => {
    db.run('UPDATE collaborators SET pin_auditoria = ? WHERE id = ?', [pinStr, session.id], function (err) {
      if (err) return reject(err);
      recordAudit('auditoria_pin_set', session.id, session.name, 'collaborators', session.id, null);
      resolve({ success: true });
    });
  });
});

ipcMain.handle('auth-verify-pin', (event, pin) => {
  const session = getActiveSession();
  if (!session) return Promise.reject(new Error('Sessão inválida — refaça o login.'));
  return new Promise((resolve, reject) => {
    db.get('SELECT pin_auditoria FROM collaborators WHERE id = ?', [session.id], (err, row) => {
      if (err) return reject(err);
      if (!row?.pin_auditoria) return resolve({ success: false, needsSetup: true });
      const ok = String(pin || '').trim() === row.pin_auditoria;
      recordAudit(ok ? 'auditoria_pin_unlock' : 'auditoria_pin_failed', session.id, session.name, 'auditoria_pin', null, null);
      resolve({ success: ok, needsSetup: false });
    });
  });
});

ipcMain.handle('get-medical-profile', async (event, patientId) => {
  if (await isPatientArchived(patientId)) return null; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM medical_profiles WHERE patient_id = ?", [patientId], (err, row) => {
      if (err) reject(err);
      else resolve(row || null);
    });
  });
});

ipcMain.handle('update-medical-profile', (event, profile) => {
  return new Promise((resolve, reject) => {
    db.run(`INSERT INTO medical_profiles (patient_id, cid_hd, internment_history, internment_type, treatment_type, allergies, comorbidities, risk_alerts) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(patient_id) DO UPDATE SET 
            cid_hd=excluded.cid_hd, internment_history=excluded.internment_history, internment_type=excluded.internment_type,
            treatment_type=excluded.treatment_type, allergies=excluded.allergies, comorbidities=excluded.comorbidities, risk_alerts=excluded.risk_alerts`,
      [profile.patient_id, profile.cid_hd, profile.internment_history, profile.internment_type, profile.treatment_type, profile.allergies, profile.comorbidities, profile.risk_alerts], 
      function(err) {
        if (err) reject(err);
        else resolve({ success: true });
      }
    );
  });
});

ipcMain.handle('get-vitals', (event, date) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM vitals_daily WHERE date = ?", [date], (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
});

ipcMain.handle('save-vitals', (event, vitals) => {
  return new Promise((resolve, reject) => {
    const { patient_id, date, shift, pa, o2, bpm, temp, hgt } = vitals;

    // Whitelist estrita de turnos — antes vinha interpolado direto na query (SQL injection)
    const ALLOWED_SHIFTS = ['manha', 'tarde', 'noite'];
    if (!ALLOWED_SHIFTS.includes(shift)) {
      return reject(new Error('Turno inválido'));
    }

    db.get("SELECT id FROM vitals_daily WHERE patient_id = ? AND date = ?", [patient_id, date], (err, row) => {
      if (err) return reject(err);

      const cols = `${shift}_pa, ${shift}_o2, ${shift}_bpm, ${shift}_temp, ${shift}_hgt`;
      let query, params;
      if (row) {
        query = `UPDATE vitals_daily SET ${cols.replace(/,/g, ' = ?,')} = ? WHERE id = ?`;
        // construir com placeholders posicionais
        const placeholders = ALLOWED_SHIFTS_TO_PLACEHOLDERS(cols);
        query = `UPDATE vitals_daily SET ${placeholders} WHERE id = ?`;
        params = [pa, o2, bpm, temp, hgt, row.id];
      } else {
        query = `INSERT INTO vitals_daily (patient_id, date, ${cols}) VALUES (?, ?, ?, ?, ?, ?, ?)`;
        params = [patient_id, date, pa, o2, bpm, temp, hgt];
      }

      db.run(query, params, function(err) {
        if (err) reject(err);
        else {
          if (getActiveSession()) {
            recordAudit('vitals_save', getActiveSession().id, getActiveSession().name, 'patient', patient_id, { date, shift });
          }
          resolve({ success: true, id: row ? row.id : this.lastID });
        }
      });
    });
  });
});

function ALLOWED_SHIFTS_TO_PLACEHOLDERS(cols) {
  // cols: "manha_pa, manha_o2, ..." → "manha_pa = ?, manha_o2 = ?, ..."
  return cols.split(',').map(c => `${c.trim()} = ?`).join(', ');
}

ipcMain.handle('get-prescriptions', async (event, patientId) => {
  if (await isPatientArchived(patientId)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM prescriptions WHERE patient_id = ? AND status = 'dispensada' ORDER BY id DESC", [patientId], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('get-administrations', (event, patientId, date) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM administrations_log WHERE patient_id = ? AND date = ?", [patientId, date], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

// Contagens reais para os badges do Posto de Enfermagem (substitui números fixos/fake).
// Só calcula métricas baratas e corretas; onde não há métrica clara, o front usa 0.
ipcMain.handle('get-enfermagem-badges', (event, { date } = {}) => {
  const targetDate = date || new Date().toISOString().split('T')[0];
  // "Ativo" = internado ou em ressocialização (mesma regra do fetchPatients).
  // LIKE evita depender do encriptação exata do caractere acentuado no literal.
  const ACTIVE = "(status = 'Internado' OR status LIKE 'Ressocializa%')";
  const one = (sql, params = []) => new Promise((res, rej) => db.get(sql, params, (e, row) => e ? rej(e) : res(row ? row.c : 0)));
  return Promise.all([
    one(`SELECT COUNT(*) AS c FROM patients WHERE ${ACTIVE}`),
    // Sinais pendentes: pacientes ativos sem aferição finalizada na data alvo
    one(`SELECT COUNT(*) AS c FROM patients p WHERE ${ACTIVE.replace(/status/g, 'p.status')} AND NOT EXISTS (SELECT 1 FROM vitals_daily v WHERE v.patient_id = p.id AND v.date = ? AND v.finalized = 1)`, [targetDate]),
    one(`SELECT COUNT(*) AS c FROM nursing_alerts WHERE status = 'active'`),
  ]).then(([pacientes, sinais, alertas]) => ({ pacientes, sinais, alertas }));
});

ipcMain.handle('save-administration', (event, data) => {
  return new Promise((resolve, reject) => {
    const { prescription_id, patient_id, date, time, status, observation } = data;
    db.get("SELECT id FROM administrations_log WHERE prescription_id = ? AND date = ? AND time = ?", [prescription_id, date, time], (err, row) => {
      if (err) return reject(err);
      if (row) {
        db.run("UPDATE administrations_log SET status = ?, observation = ?, administered_at = CURRENT_TIMESTAMP WHERE id = ?", [status, observation || null, row.id], function(err) {
          if (err) reject(err); else resolve({ success: true });
        });
      } else {
        db.run("INSERT INTO administrations_log (prescription_id, patient_id, date, time, status, observation) VALUES (?, ?, ?, ?, ?, ?)", [prescription_id, patient_id, date, time, status, observation || null], function(err) {
          if (err) reject(err); else resolve({ success: true });
        });
      }
    });
  });
});

// Notice Board Routes
ipcMain.handle('get-notices', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM notice_board ORDER BY id DESC", (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-notice', (event, data) => {
  return new Promise((resolve, reject) => {
    const { content, color, author } = data;
    db.run("INSERT INTO notice_board (content, color, author) VALUES (?, ?, ?)", [content, color, author], function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID });
    });
  });
});

ipcMain.handle('delete-notice', (event, id) => {
  return new Promise((resolve, reject) => {
    db.run("DELETE FROM notice_board WHERE id = ?", [id], (err) => {
      if (err) reject(err);
      else resolve({ success: true });
    });
  });
});

ipcMain.handle('get-evolutions', async (event, patient_id) => {
  if (await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM evolutions WHERE patient_id = ? ORDER BY created_at DESC", [patient_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-evolution', (event, ev = {}) => {
  return new Promise((resolve, reject) => {
    const { patient_id, author, role, subjective, objective, assessment, plan } = ev;
    // Validação server-side (documento clínico assinado — não pode gravar incompleto)
    if (!patient_id) return reject(new Error('Paciente não informado.'));
    if (!author) return reject(new Error('Autor da evolução não identificado.'));
    if (![subjective, objective, assessment, plan].some(v => v && String(v).trim())) {
      return reject(new Error('Evolução vazia — preencha ao menos um campo.'));
    }
    db.run(
      "INSERT INTO evolutions (patient_id, author, role, subjective, objective, assessment, plan) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [patient_id, author, role, subjective, objective, assessment, plan],
      function (err) {
        if (err) return reject(err);
        if (getActiveSession()) recordAudit('evolution_create', getActiveSession().id, getActiveSession().name, 'evolution', this.lastID, { patient_id });
        resolve({ id: this.lastID });
      }
    );
  });
});

ipcMain.handle('pts-get-evolucoes', async (event, paciente_id) => {
  const accessErr = checkModuleAccess('PTS');
  if (accessErr) return Promise.reject(new Error(accessErr));
  if (await isPatientArchived(paciente_id)) return [];
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM clin_pts_evolucoes WHERE paciente_id = ? ORDER BY data_registro DESC, id DESC", [paciente_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('pts-create-evolucao', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const session = getActiveSession();
    if (!session) return reject(new Error('Sessão inválida — refaça o login.'));
    const accessErr = checkModuleAccess('PTS');
    if (accessErr) return reject(new Error(accessErr));
    const { paciente_id, conteudo } = data;
    if (!paciente_id) return reject(new Error('Paciente não informado.'));
    if (!conteudo || !String(conteudo).trim()) return reject(new Error('Evolução vazia — preencha o conteúdo.'));
    // Autoria e disciplina vêm SEMPRE da sessão ativa (nunca do payload do
    // front) — é o que impede um usuário de forjar um registro em nome de
    // outro setor.
    const disciplina = session.department || session.role;
    db.run(
      "INSERT INTO clin_pts_evolucoes (paciente_id, colaborador_id, colaborador_nome, disciplina, conteudo) VALUES (?, ?, ?, ?, ?)",
      [paciente_id, session.id, session.name, disciplina, String(conteudo).trim()],
      function (err) {
        if (err) return reject(err);
        recordAudit('pts_evolucao_create', session.id, session.name, 'pts', this.lastID, { paciente_id, disciplina });
        resolve({ id: this.lastID });
      }
    );
  });
});

ipcMain.handle('med-create-prescricao', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const session = getActiveSession();
    if (!session) return reject(new Error('Sessão inválida — refaça o login.'));
    const err = checkModuleAccess('MEDICO');
    if (err) return reject(new Error(err));
    const { paciente_id, itens } = data;
    if (!paciente_id) return reject(new Error('Paciente não informado.'));
    if (!Array.isArray(itens) || itens.length === 0) return reject(new Error('Prescrição vazia — adicione ao menos um item.'));
    for (const it of itens) {
      if (!it.medicamento || !String(it.medicamento).trim()) return reject(new Error('Medicamento não informado em um dos itens.'));
      if (!it.posologia || !String(it.posologia).trim()) return reject(new Error('Posologia não informada em um dos itens.'));
      const freq = Number(it.frequencia_horas);
      if (!freq || freq <= 0) return reject(new Error('Frequência (em horas) inválida em um dos itens.'));
    }
    db.run(
      "INSERT INTO clin_prescricoes (paciente_id, medico_id, medico_nome) VALUES (?, ?, ?)",
      [paciente_id, session.id, session.name],
      function (err) {
        if (err) return reject(err);
        const prescricaoId = this.lastID;
        const stmt = db.prepare("INSERT INTO clin_prescricao_itens (prescricao_id, medicamento, posologia, frequencia_horas) VALUES (?, ?, ?, ?)");
        for (const it of itens) {
          stmt.run(prescricaoId, String(it.medicamento).trim(), String(it.posologia).trim(), Number(it.frequencia_horas));
        }
        stmt.finalize((finalizeErr) => {
          if (finalizeErr) return reject(finalizeErr);
          recordAudit('clin_prescricao_create', session.id, session.name, 'clin_prescricao', prescricaoId, { paciente_id, itens: itens.length });
          resolve({ id: prescricaoId });
        });
      }
    );
  });
});

ipcMain.handle('clin-get-prescricoes', async (event, paciente_id) => {
  if (await isPatientArchived(paciente_id)) return [];
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM clin_prescricoes WHERE paciente_id = ? ORDER BY data_emissao DESC, id DESC", [paciente_id], (err, prescricoes) => {
      if (err) return reject(err);
      if (!prescricoes.length) return resolve([]);
      const ids = prescricoes.map(p => p.id);
      const placeholders = ids.map(() => '?').join(',');
      db.all(`SELECT * FROM clin_prescricao_itens WHERE prescricao_id IN (${placeholders}) ORDER BY id ASC`, ids, (err2, itens) => {
        if (err2) return reject(err2);
        const itemIds = itens.map(i => i.id);
        const attachChecagens = (checagensByItem) => {
          const itensComChecagem = itens.map(it => ({ ...it, checagens: checagensByItem[it.id] || [] }));
          const prescricoesComItens = prescricoes.map(p => ({ ...p, itens: itensComChecagem.filter(i => i.prescricao_id === p.id) }));
          resolve(prescricoesComItens);
        };
        if (!itemIds.length) return attachChecagens({});
        const itemPlaceholders = itemIds.map(() => '?').join(',');
        db.all(`SELECT * FROM clin_enfermagem_checagens WHERE prescricao_item_id IN (${itemPlaceholders}) ORDER BY data_hora_checagem DESC, id DESC`, itemIds, (err3, checagens) => {
          if (err3) return reject(err3);
          const checagensByItem = {};
          for (const c of checagens) {
            if (!checagensByItem[c.prescricao_item_id]) checagensByItem[c.prescricao_item_id] = [];
            checagensByItem[c.prescricao_item_id].push(c);
          }
          attachChecagens(checagensByItem);
        });
      });
    });
  });
});

ipcMain.handle('enf-registrar-checagem', (event, data = {}) => {
  const session = getActiveSession();
  if (!session) return Promise.reject(new Error('Sessão inválida — refaça o login.'));
  const err = checkModuleAccess('ENFERMAGEM');
  if (err) return Promise.reject(new Error(err));
  const { prescricao_item_id, status_checagem, observacao } = data;
  // Grade de Aprazamento Institucional: só estes 3 horários fixos + PRN
  // (medicação "Se Necessário", sem horário fixo) — qualquer outro valor é
  // rejeitado pra não deixar a Enfermagem registrar fora da grade.
  const horario_grade = ['09:00', '14:00', '20:00', 'PRN'].includes(data.horario_grade) ? data.horario_grade : 'PRN';
  const data_referencia = data.data_referencia || new Date().toISOString().split('T')[0];
  if (!prescricao_item_id) return Promise.reject(new Error('Item de prescrição não informado.'));
  if (!['Administrado', 'Recusado'].includes(status_checagem)) return Promise.reject(new Error('Status de checagem inválido.'));
  if (status_checagem === 'Recusado' && (!observacao || !String(observacao).trim())) {
    return Promise.reject(new Error('Recusa exige justificativa.'));
  }

  const get = (sql, params) => new Promise((res, rej) => db.get(sql, params, (e, row) => e ? rej(e) : res(row)));
  const run = (sql, params) => new Promise((res, rej) => db.run(sql, params, function (e) { e ? rej(e) : res(this); }));

  return (async () => {
    // Gatilho da Enfermagem → Farmácia: 'Administrado' baixa 1 unidade do
    // saldo dinâmico de farm_produtos (por nome do medicamento prescrito) e
    // grava o lançamento em farm_movimentacoes; 'Recusado' NUNCA desconta.
    // Bloqueia a checagem inteira se o saldo já estiver zerado — reflete no
    // backend a mesma trava que a tela de Enfermagem já aplica na UI.
    let produto = null;
    let pacienteId = null;
    if (status_checagem === 'Administrado') {
      const item = await get(
        `SELECT ci.medicamento, cp.paciente_id FROM clin_prescricao_itens ci
         JOIN clin_prescricoes cp ON cp.id = ci.prescricao_id
         WHERE ci.id = ?`,
        [prescricao_item_id]
      );
      if (item) {
        pacienteId = item.paciente_id;
        produto = await get(
          `SELECT id, saldo_atual FROM farm_produtos WHERE lower(nome_medicamento) = lower(?)`,
          [String(item.medicamento).trim()]
        );
        if (produto && produto.saldo_atual <= 0) {
          throw new Error('Sem estoque deste medicamento na Farmácia — administração bloqueada.');
        }
      }
    }

    const checagem = await run(
      "INSERT INTO clin_enfermagem_checagens (prescricao_item_id, enfermeiro_id, enfermeiro_nome, status_checagem, horario_grade, data_referencia, observacao) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [prescricao_item_id, session.id, session.name, status_checagem, horario_grade, data_referencia, observacao ? String(observacao).trim() : null]
    );
    const checagemId = checagem.lastID;
    recordAudit('clin_checagem_create', session.id, session.name, 'clin_checagem', checagemId, { prescricao_item_id, status_checagem, horario_grade, data_referencia });

    if (produto) {
      try {
        await run('BEGIN TRANSACTION');
        await run(`UPDATE farm_produtos SET saldo_atual = saldo_atual - 1 WHERE id = ?`, [produto.id]);
        const mov = await run(
          `INSERT INTO farm_movimentacoes (produto_id, tipo, quantidade, paciente_id, usuario_id, usuario_nome) VALUES (?, 'SAIDA_PACIENTE', 1, ?, ?, ?)`,
          [produto.id, pacienteId, session.id, session.name]
        );
        await run('COMMIT');
        recordAudit('farm_mov_saida_paciente', session.id, session.name, 'farm_movimentacoes', mov.lastID, { produto_id: produto.id, paciente_id: pacienteId, prescricao_item_id });
      } catch (stockErr) {
        await run('ROLLBACK').catch(() => {});
        console.error('Falha na baixa de estoque da Farmácia (checagem já registrada):', stockErr);
      }
    }

    return { id: checagemId };
  })();
});

ipcMain.handle('get-evolution-addendums', async (event, evolution_id) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM medical_evolution_addendums WHERE evolution_id = ? ORDER BY data_hora ASC", [evolution_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-evolution-addendum', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const { evolution_id, texto } = data;
    if (!evolution_id) return reject(new Error('Evolução de referência não informada.'));
    if (!texto || !String(texto).trim()) return reject(new Error('Texto do adendo não pode ser vazio.'));
    if (!getActiveSession()) return reject(new Error('Sessão inválida — refaça o login.'));
    db.run(
      "INSERT INTO medical_evolution_addendums (evolution_id, autor_id, autor_nome, texto) VALUES (?, ?, ?, ?)",
      [evolution_id, getActiveSession().id, getActiveSession().name, String(texto).trim()],
      function (err) {
        if (err) return reject(err);
        recordAudit('evolution_addendum_create', getActiveSession().id, getActiveSession().name, 'evolution', evolution_id, { evolution_id, texto: String(texto).trim() });
        resolve({ id: this.lastID });
      }
    );
  });
});

ipcMain.handle('get-trichotomies', async (event, patient_id) => {
  if (await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM trichotomies WHERE patient_id = ? ORDER BY id DESC", [patient_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('get-all-trichotomies', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM trichotomies ORDER BY id DESC", (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-trichotomy', (event, data) => {
  return new Promise((resolve, reject) => {
    const { patient_id, type, author, notes } = data;
    db.run(
      "INSERT INTO trichotomies (patient_id, type, author, notes) VALUES (?, ?, ?, ?)",
      [patient_id, type, author, notes],
      function (err) {
        if (err) reject(err);
        else resolve({ id: this.lastID });
      }
    );
  });
});

ipcMain.handle('get-nursing-alerts', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM nursing_alerts ORDER BY created_at DESC", (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-nursing-alert', (event, data) => {
  return new Promise((resolve, reject) => {
    const { message, target_sector, author } = data;
    db.run(
      "INSERT INTO nursing_alerts (message, target_sector, author) VALUES (?, ?, ?)",
      [message, target_sector, author],
      function (err) {
        if (err) reject(err);
        else resolve({ id: this.lastID });
      }
    );
  });
});

// Alerta de Emergência (Mau Comportamento em ligação) — Serviço Social dispara
// via IPC, main.cjs retransmite (broadcast) para TODAS as janelas/sessões
// conectadas (Electron e navegadores na LAN) através do mesmo canal WS já
// usado por recordAudit/db_changed, para popup vermelho + sirene na Monitoria.
ipcMain.handle('emit-emergencia-social', (event, data) => {
  if (wssBroadcast) {
    wssBroadcast('alerta-emergencia-social', {
      patient_name: data?.patient_name || 'Paciente não identificado',
      patient_code: data?.patient_code || null,
      origem: data?.origem || 'Interrompido no Serviço Social durante ligação familiar.',
      created_at: new Date().toISOString(),
    });
  }
  return { success: true };
});

// Botão S.O.S — disparado pelos setores de atendimento isolado (Médico, Enfermagem,
// Nutrição, Psicologia) em caso de risco de surto. Broadcast via WS para todas as
// janelas/sessões conectadas; o front filtra e só exibe para perfil Monitor.
ipcMain.handle('emit-sos-alert', (event, data) => {
  if (wssBroadcast) {
    wssBroadcast('sos-alert', {
      professional_name: data?.professional_name || 'Profissional não identificado',
      sector: data?.sector || 'Setor não identificado',
      room: data?.room || null,
      created_at: new Date().toISOString(),
    });
  }
  return { success: true };
});

ipcMain.handle('resolve-nursing-alert', (event, { id, resolver_name }) => {
  return new Promise((resolve, reject) => {
    db.run(
      "UPDATE nursing_alerts SET status = 'resolved', resolved_by = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?",
      [resolver_name, id],
      function (err) {
        if (err) reject(err);
        else resolve({ success: true });
      }
    );
  });
});

ipcMain.handle('seed-nursing-alerts', () => {
  return new Promise((resolve, reject) => {
    // 1 pending, 1 resolved
    db.run(
      "INSERT INTO nursing_alerts (message, target_sector, author, status, resolved_by, resolved_at) VALUES ('Paciente do leito 3 recusando medicação', 'Médico', 'Enf. Juliana', 'active', NULL, NULL)"
    );
    db.run(
      "INSERT INTO nursing_alerts (message, target_sector, author, status, resolved_by, resolved_at, created_at) VALUES ('Falta dipirona no estoque do 2º andar', 'Farmácia', 'Enf. Roberto', 'resolved', 'Farm. Ana', datetime('now', '-2 hours'), datetime('now', '-5 hours'))",
      function(err) {
        if (err) reject(err);
        else resolve({ success: true });
      }
    );
  });
});

ipcMain.handle('get-active-shift-report', () => {
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM shift_reports WHERE status = 'draft' ORDER BY id DESC LIMIT 1", (err, report) => {
      if (err) return reject(err);
      if (!report) return resolve(null);
      db.all("SELECT * FROM shift_report_entries WHERE report_id = ? ORDER BY hour ASC", [report.id], (err, entries) => {
        if (err) return reject(err);
        resolve({ report, entries });
      });
    });
  });
});

ipcMain.handle('create-shift-report', () => {
  return new Promise((resolve, reject) => {
    db.run("INSERT INTO shift_reports (date, status) VALUES (date('now'), 'draft')", function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID });
    });
  });
});

ipcMain.handle('add-shift-entry', (event, { report_id, hour, content, author, patient_id, severity }) => {
  return new Promise((resolve, reject) => {
    db.run(
      "INSERT INTO shift_report_entries (report_id, hour, content, author, patient_id, severity) VALUES (?, ?, ?, ?, ?, ?)", 
      [report_id, hour, content, author, patient_id || null, severity || 'rotina'], 
      function(err) {
        if (err) return reject(err);
        const shiftId = this.lastID;
        
        // Dupla Escrita na Evolução
        if (patient_id) {
          const evolutionContent = content + "\n\n*(Via Relatório do Plantão)*";
          db.run(
            "INSERT INTO evolutions (patient_id, author, role, subjective, objective, assessment, plan) VALUES (?, ?, 'Enfermagem', ?, '', '', '')",
            [patient_id, author, evolutionContent],
            (err2) => {
              if (err2) console.error("Error replicating to evolution:", err2);
              resolve({ id: shiftId });
            }
          );
        } else {
          resolve({ id: shiftId });
        }
      }
    );
  });
});

ipcMain.handle('send-to-handover', (event, { date, content, sender }) => {
  return new Promise((resolve, reject) => {
    db.run("INSERT INTO handover_reports (date, content, sender) VALUES (?, ?, ?)", [date, content, sender], function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID });
    });
  });
});

ipcMain.handle('finalize-shift-report', (event, { id, finalized_by, council_number }) => {
  return new Promise((resolve, reject) => {
    db.run("UPDATE shift_reports SET status = 'finalized', finalized_by = ?, council_number = ?, finalized_at = CURRENT_TIMESTAMP WHERE id = ?", [finalized_by, council_number, id], function(err) {
      if (err) reject(err);
      else resolve({ success: true });
    });
  });
});

ipcMain.handle('get-shift-history', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM shift_reports WHERE status = 'finalized' ORDER BY date DESC, id DESC", (err, reports) => {
      if (err) return reject(err);
      if (reports.length === 0) return resolve([]);
      
      let promises = reports.map(r => {
        return new Promise((res, rej) => {
          db.all("SELECT * FROM shift_report_entries WHERE report_id = ? ORDER BY hour ASC", [r.id], (err, entries) => {
            if (err) rej(err);
            else res({ ...r, entries });
          });
        });
      });
      
      Promise.all(promises).then(data => resolve(data)).catch(reject);
    });
  });
});

ipcMain.handle('finalize-vitals', (event, { patient_id, date }) => {
  return new Promise((resolve, reject) => {
    db.run("UPDATE vitals_daily SET finalized = 1 WHERE patient_id = ? AND date = ?", [patient_id, date], function(err) {
      if (err) reject(err);
      else resolve({ success: true });
    });
  });
});

ipcMain.handle('get-medicines', (event) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM medicines ORDER BY name ASC", [], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('add-medicine', (event, name) => {
  return new Promise((resolve, reject) => {
    db.run(`INSERT INTO medicines (name) VALUES (?)`, [name], function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, name });
    });
  });
});

// Registrar Alta
ipcMain.handle('register-alta', (event, { patient_id, admission_date, discharge_type }) => {
  return new Promise((resolve, reject) => {
    const discharge_date = new Date().toISOString().split('T')[0];
    db.run(
      `INSERT INTO patient_admissions (patient_id, admission_date, discharge_date, discharge_type) VALUES (?, ?, ?, ?)`,
      [patient_id, admission_date, discharge_date, discharge_type],
      function (err) {
        if (err) return reject(err);
        db.run(`UPDATE patients SET status = 'Alta', alta_type = ? WHERE id = ?`, [discharge_type, patient_id], (err2) => {
          if (err2) reject(err2);
          else resolve({ success: true });
        });
      }
    );
  });
});

// Registrar Readmissão
ipcMain.handle('register-readmission', (event, { patient_id }) => {
  return new Promise((resolve, reject) => {
    const today = new Date().toISOString().split('T')[0];
    db.run(`UPDATE patients SET status = 'Internado', date = ? WHERE id = ?`, [today, patient_id], (err) => {
      if (err) reject(err);
      else resolve({ success: true });
    });
  });
});

// Buscar Histórico de Internações
ipcMain.handle('get-patient-history', (event, patient_id) => {
  return new Promise((resolve, reject) => {
    db.all(`SELECT * FROM patient_admissions WHERE patient_id = ? ORDER BY id DESC`, [patient_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
});

// Editar paciente
ipcMain.handle('edit-patient', async (event, patient) => {
  return new Promise((resolve, reject) => {
    db.run(
      `UPDATE patients SET 
        name=?, status=?, cpf=?, rg=?, patient_cep=?, patient_street=?, patient_number=?, patient_neighborhood=?, patient_city=?, patient_state=?, 
        resp_name=?, resp_cpf=?, resp_rg=?, resp_phone=?, resp_phone_fixed=?, resp_cep=?, resp_street=?, resp_number=?, resp_neighborhood=?, resp_city=?, resp_state=?, 
        alta_type=?, modality=?, health_plan=?, health_plan_card=?, health_plan_validity=?, birth_date=?, father_name=?, mother_name=? 
       WHERE id=?`, 
      [
        patient.name, patient.status, patient.cpf, patient.rg, patient.patient_cep, patient.patient_street, patient.patient_number, patient.patient_neighborhood, patient.patient_city, patient.patient_state,
        patient.resp_name, patient.resp_cpf, patient.resp_rg, patient.resp_phone, patient.resp_phone_fixed, patient.resp_cep, patient.resp_street, patient.resp_number, patient.resp_neighborhood, patient.resp_city, patient.resp_state, 
        patient.alta_type, patient.modality, patient.health_plan, patient.health_plan_card, patient.health_plan_validity, patient.birth_date, patient.father_name, patient.mother_name, 
        patient.id
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          if (patient.resp_name && patient.resp_phone) {
            db.get("SELECT id FROM social_contacts WHERE patient_id = ? AND relationship = 'Responsável'", [patient.id], (err, row) => {
              if (row) {
                db.run("UPDATE social_contacts SET name = ?, phone = ? WHERE id = ?", [patient.resp_name, patient.resp_phone, row.id]);
              } else {
                db.run("INSERT INTO social_contacts (patient_id, name, relationship, phone) VALUES (?, ?, 'Responsável', ?)", [patient.id, patient.resp_name, patient.resp_phone]);
              }
            });
          }
          resolve({ success: true });
        }
      }
    );
  });
});

ipcMain.handle('save-photo', (event, { patientId, base64Data, type, dateAdded }) => {
  return new Promise((resolve, reject) => {
    try {
      const formatId = String(patientId).padStart(3, '0');
      const photoDir = path.join(app.getPath('userData'), 'paciente', 'photos', formatId);
      if (!fs.existsSync(photoDir)) {
        fs.mkdirSync(photoDir, { recursive: true });
      }
      
      const fileName = `${type}_${Date.now()}.jpg`;
      const filePath = path.join(photoDir, fileName);
      
      const base64Image = base64Data.replace(/^data:image\/\w+;base64,/, "");
      fs.writeFileSync(filePath, base64Image, { encoding: 'base64' });

      db.run(`INSERT INTO patient_photos (patient_id, file_path, type, date_added) VALUES (?, ?, ?, ?)`, 
        [patientId, filePath, type, dateAdded], function(err) {
        if (err) reject(err);
        else resolve({ id: this.lastID, file_path: filePath, type, date_added: dateAdded });
      });
    } catch (err) {
      reject(err);
    }
  });
});

ipcMain.handle('get-photos', (event, patientId) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM patient_photos WHERE patient_id = ? ORDER BY id DESC", [patientId], (err, rows) => {
      if (err) {
        reject(err);
      } else {
        // Read file contents as base64 to send to renderer safely
        const photosWithData = rows.map(row => {
          try {
            const data = fs.readFileSync(row.file_path, { encoding: 'base64' });
            return { ...row, base64: `data:image/jpeg;base64,${data}` };
          } catch (e) {
            return { ...row, base64: null };
          }
        });
        resolve(photosWithData);
      }
    });
  });
});

// Miniaturas em lote (só foto de perfil) — alimenta avatares na lista de
// pacientes sem pendurar blobs em get-all-patients (hot path consultado o
// tempo todo). Uma leitura em disco por paciente, só na tela que precisa.
ipcMain.handle('get-patients-photo-thumbnails', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT patient_id, file_path FROM patient_photos WHERE type = 'profile'", [], (err, rows) => {
      if (err) return reject(err);
      const map = {};
      for (const row of rows || []) {
        try {
          const data = fs.readFileSync(row.file_path, { encoding: 'base64' });
          map[row.patient_id] = `data:image/jpeg;base64,${data}`;
        } catch (e) { /* arquivo ausente — ignora */ }
      }
      resolve(map);
    });
  });
});

// ==========================================
// IPC - SERVIÇO SOCIAL & EXAMES
// ==========================================

ipcMain.handle('get-social-contacts', async (event, { patient_id }) => {
  if (await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM social_contacts WHERE patient_id = ? ORDER BY name ASC", [patient_id], (err, rows) => {
      if (err) return reject(err);
      
      // Busca também o responsável na tabela de patients para garantir que sempre apareça
      db.get("SELECT resp_name, resp_phone FROM patients WHERE id = ?", [patient_id], (err2, patient) => {
        if (err2) return reject(err2);
        
        let contacts = rows || [];
        
        const hasResp = contacts.some(c => c.relationship === 'Responsável' || c.name === patient?.resp_name);
        
        if (!hasResp && patient && patient.resp_name && patient.resp_phone) {
          contacts.unshift({
            id: 'resp-' + patient_id,
            patient_id: patient_id,
            name: patient.resp_name,
            relationship: 'Responsável',
            phone: patient.resp_phone
          });
        }
        
        resolve(contacts);
      });
    });
  });
});

ipcMain.handle('save-social-contact', (event, data) => {
  return new Promise((resolve, reject) => {
    db.run("INSERT INTO social_contacts (patient_id, name, relationship, phone) VALUES (?, ?, ?, ?)",
      [data.patient_id, data.name, data.relationship, data.phone], function(err) {
        if (err) reject(err);
        else resolve({ id: this.lastID });
      });
  });
});

ipcMain.handle('get-social-calls', async (event, { patient_id }) => {
  if (await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all("SELECT c.*, t.name as contact_name FROM social_calls c LEFT JOIN social_contacts t ON c.contact_id = t.id WHERE c.patient_id = ? ORDER BY c.created_at DESC", [patient_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

// Ligação do Serviço Social — gatilho duplo: grava o registro da chamada
// (social_calls) E uma evolução no prontuário do paciente (medical_records).
ipcMain.handle('save-social-call', (event, data) => {
  const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
  return (async () => {
    await run('BEGIN');
    try {
      const ins = await run(
        "INSERT INTO social_calls (patient_id, date, contact_id, status, summary, author) VALUES (?, ?, ?, ?, ?, ?)",
        [data.patient_id, data.date, data.contact_id, data.status, data.summary, data.author]
      );
      await run(
        "INSERT INTO medical_records (patient_id, date, notes, type, complaint, cid, prescription, exams) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [data.patient_id, data.date, `[Ligação Familiar - ${data.status}] ${data.summary}`, 'Serviço Social', null, null, null, null]
      );
      await run('COMMIT');
      return { id: ins.lastID };
    } catch (err) {
      await run('ROLLBACK').catch(() => {});
      throw err;
    }
  })();
});

ipcMain.handle('get-social-documents', async (event, { patient_id }) => {
  if (await isPatientArchived(patient_id)) return null; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM social_documents WHERE patient_id = ?", [patient_id], (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
});

ipcMain.handle('save-social-documents', (event, data) => {
  return new Promise((resolve, reject) => {
    db.run(`INSERT OR REPLACE INTO social_documents 
      (patient_id, rg_status, cpf_status, sus_status, health_plan_status, pending_issues, updated_at) 
      VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
      [data.patient_id, data.rg_status, data.cpf_status, data.sus_status, data.health_plan_status, data.pending_issues], function(err) {
        if (err) reject(err);
        else resolve({ success: true });
      });
  });
});

ipcMain.handle('get-medical-exams', async (event, { patient_id }) => {
  // patient_id nulo = visão global (não bloqueia); com id de paciente arquivado, bloqueia.
  if (patient_id && await isPatientArchived(patient_id)) return [];
  return new Promise((resolve, reject) => {
    // Se patient_id vier nulo, lista todos pendentes/marcados (visão global do assistente)
    let query = "SELECT e.*, p.name as patient_name FROM medical_exams e JOIN patients p ON e.patient_id = p.id";
    let params = [];
    if (patient_id) {
      query += " WHERE e.patient_id = ?";
      params.push(patient_id);
    }
    query += " ORDER BY e.created_at DESC";
    
    db.all(query, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

ipcMain.handle('save-medical-exam', (event, data) => {
  return new Promise((resolve, reject) => {
    db.run("INSERT INTO medical_exams (patient_id, doctor_name, exam_name, request_date, status) VALUES (?, ?, ?, ?, ?)",
      [data.patient_id, data.doctor_name, data.exam_name, data.request_date, data.status || 'Pendente de Marcação'], function(err) {
        if (err) reject(err);
        else resolve({ id: this.lastID });
      });
  });
});

ipcMain.handle('update-medical-exam', (event, data) => {
  return new Promise((resolve, reject) => {
    db.run("UPDATE medical_exams SET status = ?, scheduled_date = ? WHERE id = ?",
      [data.status, data.scheduled_date, data.id], function(err) {
        if (err) reject(err);
        else resolve({ success: true });
      });
  });
});

// Splash Screen: cold start real (SQLite + Express + WebSocket subindo)
// levava alguns segundos com a tela em branco do sistema operacional antes
// da mainWindow aparecer. A splash some SÓ quando o front terminou o
// primeiro paint (ready-to-show) E o servidor da Ponte de Rede já está de
// pé — nunca antes, senão troca uma tela em branco do SO por uma do React.
let splashWindow = null;
// Referência única da janela principal para os eventos de OTA (updater:*)
// alcançarem o renderer via IPC direto (mainWindow.webContents.send), sem
// depender do WebSocket da Ponte de Rede — que pode atrasar/perder mensagens
// dependendo do tempo de renderização do React no boot.
let mainWindowRef = null;
function sendToRenderer(channel, payload) {
  if (mainWindowRef && !mainWindowRef.isDestroyed()) {
    mainWindowRef.webContents.send(channel, payload);
  }
}

function createSplashWindow() {
  const splashIconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'atrium.ico')
    : path.join(__dirname, '../build/atrium.ico');
  splashWindow = new BrowserWindow({
    width: 420,
    height: 260,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    center: true,
    show: false,
    skipTaskbar: true,
    icon: splashIconPath,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
  splashWindow.once('ready-to-show', () => splashWindow?.show());
  splashWindow.on('closed', () => { splashWindow = null; });
}

function closeSplashAndShowMain(mainWindow) {
  mainWindow.maximize();
  mainWindow.show();
  if (splashWindow) { splashWindow.close(); splashWindow = null; }
}

function createWindow() {
  // Windows exibe o ícone da Taskbar a partir do que o BrowserWindow recebe
  // aqui — .png (mesmo com dados corretos) é frequentemente ignorado pelo
  // shell do Windows em favor do ícone padrão do Electron; .ico é obrigatório
  // para o taskbar refletir a marca real. Em produção o .ico vem de
  // extraResources (fora do asar, ver package.json > build.extraResources),
  // por isso o caminho correto é process.resourcesPath, não __dirname (que
  // aponta para dentro do app.asar).
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'atrium.ico')
    : path.join(__dirname, '../build/atrium.ico');
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 768,
    show: false,
    icon: iconPath,
    webPreferences: {
      // Segurança: renderer isolado, sem Node direto; exposto via preload com whitelist
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false, // precisamos de require no preload
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  mainWindowRef = mainWindow;
  mainWindow.on('closed', () => { mainWindowRef = null; });

  // Política CSP: bloqueia execução de scripts inline externos. Em produção
  // isso vale ao pé da letra (script-src 'self'). Em dev, o Vite injeta um
  // preamble inline (React Fast Refresh) que 'self' sozinho bloqueia — trava
  // a montagem do React inteiro sem lançar nenhum erro visível na tela (causa
  // raiz confirmada em depuração: "@vitejs/plugin-react can't detect preamble").
  // Por isso só em dev liberamos unsafe-inline/unsafe-eval, exclusivo do HMR.
  const scriptSrc = isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self'";
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        // ws://localhost:3333 e http://localhost:3333: o Electron local também é
        // cliente da própria Ponte de Rede (REST do apiClient e o WebSocket de
        // tempo real) — porta diferente da que carregou a janela (5173 no dev,
        // file:// em produção), então 'self' sozinho não cobre; precisa listar
        // explícito nos dois ambientes, não só em dev.
        'Content-Security-Policy': [`default-src 'self'; connect-src 'self' https://viacep.com.br http://localhost:3333 ws://localhost:3333${isDev ? ' ws://localhost:5173 http://localhost:5173' : ''}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; ${scriptSrc}`],
      },
    });
  });

  // Esconde o menu padrão
  mainWindow.setMenuBarVisibility(false);
  
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`[Browser Console]: ${message}`);
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
  
  mainWindow.once('ready-to-show', () => {
    // Servidor Express/WebSocket sobe em paralelo à janela (startWebServer é
    // chamado logo após createWindow no boot) — se por algum motivo o front
    // pintar antes do listen() do servidor terminar, aguarda ele ficar
    // pronto antes de trocar a splash pela janela real.
    if (webServerInstance) {
      closeSplashAndShowMain(mainWindow);
    } else {
      const waitServer = setInterval(() => {
        if (webServerInstance) {
          clearInterval(waitServer);
          closeSplashAndShowMain(mainWindow);
        }
      }, 50);
    }
  });
}

// --- Ponte de Rede (LAN): servidor Express embutido no processo principal ---
// Serve os arquivos estáticos do build (dist/) e espelha o IPC via
// POST /api/invoke/:channel, para que outro computador na mesma rede Wi-Fi
// acesse http://IP_DO_COMPUTADOR_A:3333 num navegador comum (sem Electron).
//
// LIMITAÇÃO CRÍTICA DE CONCORRÊNCIA (documentar sempre que mexer aqui):
// `getActiveSession()` é uma ÚNICA variável global do processo — não é por conexão.
// Isso significa que o Electron local e QUALQUER cliente web conectado via
// esta ponte compartilham a MESMA sessão. Um segundo login (desktop ou LAN)
// substitui/derruba silenciosamente a sessão anterior; não há isolamento nem
// autenticação por token entre conexões concorrentes. Serve para um usuário
// por vez acessando de dispositivos diferentes, NÃO para múltiplos usuários
// logados simultaneamente. Suportar concorrência real exigiria refatorar toda
// leitura de `getActiveSession()` para um contexto por-requisição (ex.:
// AsyncLocalStorage) — escopo maior, não incluído nesta ponte.
const WEB_SERVER_PORT = 3333;
let webServerInstance = null;

function startWebServer() {
  if (webServerInstance) return; // já rodando — evita duplicar em re-chamadas
  const webApp = express();
  webApp.use(cors());
  // strict:false — aceita JSON primitivo (ex.: corpo "null") no topo, não só
  // {}/[]; o apiClient manda "null" quando o canal não precisa de payload.
  webApp.use(express.json({ limit: '25mb', strict: false })); // fotos em base64 podem ser grandes

  const distPath = path.join(__dirname, '../dist');
  webApp.use(express.static(distPath));

  webApp.post('/api/invoke/:channel', async (req, res) => {
    const { channel } = req.params;
    if (!VALID_INVOKE_CHANNELS.has(channel)) {
      return res.status(403).json({ success: false, error: `Canal "${channel}" não permitido.` });
    }
    const fn = ipcHandlerRegistry[channel];
    if (!fn) {
      return res.status(404).json({ success: false, error: `Canal "${channel}" não implementado no backend.` });
    }
    // Multi-sessão via REST: token vem no header Authorization: Bearer <token>,
    // nunca no corpo — cada requisição HTTP roda isolada no contexto da sessão
    // desse token (runWithSession), sem tocar na de nenhum outro cliente LAN.
    const authHeader = req.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    try {
      const data = await runWithSession(token, () => fn({}, req.body ?? undefined));
      res.json({ success: true, data });
    } catch (err) {
      res.status(400).json({ success: false, error: err?.message || String(err) });
    }
  });

  webApp.get('/', (req, res) => res.sendFile(path.join(distPath, 'index.html')));

  webServerInstance = webApp.listen(WEB_SERVER_PORT, '0.0.0.0', () => {
    console.log(`[LAN] Servidor web embutido ouvindo em 0.0.0.0:${WEB_SERVER_PORT} — acessível de outros computadores na mesma rede local via http://<IP-deste-PC>:${WEB_SERVER_PORT}`);
  });
  webServerInstance.on('error', (err) => {
    console.error('[LAN] Falha ao iniciar o servidor web embutido:', err.message);
  });

  // Sincronização em tempo real (push): o mesmo servidor HTTP da porta 3333
  // recebe o upgrade de WebSocket (ws://IP:3333) — Electron local e qualquer
  // navegador na LAN se conectam ao mesmo canal. Todo evento sai de
  // recordAudit (ver acima), então qualquer escrita já auditada dispara
  // 'db_changed' pra quem estiver ouvindo, sem precisar caçar handler a handler.
  const wss = new WebSocketServer({ server: webServerInstance });
  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
  });
  wss.on('error', (err) => console.error('[LAN][WS] Erro no servidor WebSocket:', err.message));
  // Heartbeat: derruba conexões mortas (aba fechada sem close limpo, PC desligado
  // na tomada) em vez de deixar acumular clientes fantasmas em wss.clients.
  const wsHeartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);
  wss.on('close', () => clearInterval(wsHeartbeat));

  wssBroadcast = (event, payload) => {
    const msg = JSON.stringify({ event, payload });
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) client.send(msg);
    });
  };
  console.log(`[LAN] WebSocket de sincronização em tempo real ativo em ws://<IP-deste-PC>:${WEB_SERVER_PORT}`);
}

// OTA (Over-The-Air) Updates — electron-updater consulta o feed genérico
// configurado em package.json > build.publish (URL estática servindo
// latest.yml + o instalador). Eventos vão direto por IPC (mainWindow.webContents.send)
// em vez do WebSocket da Ponte de Rede: o WS pode atrasar/perder mensagens
// dependendo do tempo de renderização do React, e o log de arquivo (electron-log)
// dá visibilidade real do que aconteceu em produção sem observabilidade de rede.
autoUpdater.logger = log;
autoUpdater.logger.transports.file.level = 'info';
autoUpdater.autoInstallOnAppQuit = true;

autoUpdater.on('checking-for-update', () => {
  log.info('[OTA] Verificando atualizações...');
  sendToRenderer('updater:checking', {});
});

autoUpdater.on('update-available', (info) => {
  log.info('[OTA] Atualização disponível:', info?.version);
  sendToRenderer('updater:available', { version: info?.version });
});

autoUpdater.on('update-not-available', (info) => {
  log.info('[OTA] Nenhuma atualização disponível. Versão atual:', info?.version);
});

autoUpdater.on('download-progress', (progress) => {
  log.info(`[OTA] Progresso do download: ${progress?.percent?.toFixed(1)}%`);
  sendToRenderer('updater:progress', {
    percent: progress?.percent,
    bytesPerSecond: progress?.bytesPerSecond,
    transferred: progress?.transferred,
    total: progress?.total,
  });
});

autoUpdater.on('update-downloaded', (info) => {
  log.info('[OTA] Atualização baixada, pronta para instalar:', info?.version);
  sendToRenderer('updater:downloaded', { version: info?.version });
});

autoUpdater.on('error', (err) => {
  log.error('[OTA] Erro ao verificar/baixar atualização:', err?.message || err);
  sendToRenderer('updater:error', { message: err?.message || String(err) });
});

ipcMain.handle('updater:check', () => {
  autoUpdater.checkForUpdates();
  return { success: true };
});

ipcMain.handle('restart-app', () => {
  autoUpdater.quitAndInstall(true, true);
  return { success: true };
});

app.whenReady().then(() => {
  // Splash primeiro, antes de qualquer trabalho pesado (SQLite, Express,
  // WebSocket) — é o que cobre o cold start: sem ela, o SO mostra uma janela
  // em branco (ou nada) até o front + servidores terminarem de subir.
  createSplashWindow();

  autoUpdater.checkForUpdatesAndNotify();

  // safeStorage só funciona após o app estar pronto — por isso o banco é
  // aberto aqui, e não no carregamento do módulo.
  dbEncryptionKey = loadOrCreateEncryptionKey();
  restoreDbFromEncrypted();
  initDatabase();
  dbCheckpointInterval = setInterval(() => {
    db.get('SELECT 1', () => encryptDbFile());
  }, 5 * 60 * 1000);

  // Barreira: só abre a janela após TODAS as instruções de init do banco terem
  // executado (mesma conexão, ordem sequencial garantida pelo sqlite3). Evita que
  // a UI consulte tabelas antes das migrações/DROP+CREATE concluírem.
  db.get('SELECT 1', () => { createWindow(); startWebServer(); });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  ipcMain.handle('check-handover-status', (event, { date }) => {
    return new Promise(async (resolve, reject) => {
      try {
        const status = {
          vitalsOk: true,
          vitalsPending: [],
          medsOk: true,
          medsPending: [],
          reportOk: false,
          alertsOk: true
        };

        // 1. Report OK
        const report = await new Promise((res, rej) => db.get("SELECT status FROM shift_reports WHERE date = ?", [date], (err, row) => err ? rej(err) : res(row)));
        status.reportOk = report ? report.status === 'finalized' : false;

        // 2. Alerts OK
        const activeAlerts = await new Promise((res, rej) => db.get("SELECT COUNT(*) as count FROM nursing_alerts WHERE status = 'active'", [], (err, row) => err ? rej(err) : res(row)));
        status.alertsOk = activeAlerts.count === 0;

        // 3. Vitals & 4. Meds require fetching admitted patients
        const patients = await new Promise((res, rej) => db.all("SELECT * FROM patients WHERE status = 'Internado'", [], (err, rows) => err ? rej(err) : res(rows)));
        
        for (const p of patients) {
          // Vitals (todos internados precisam ter as 3 informaÃ§Ãµes do dia)
          const v = await new Promise((res, rej) => db.get("SELECT * FROM vitals_daily WHERE patient_id = ? AND date = ?", [p.id, date], (err, row) => err ? rej(err) : res(row)));
          const missingVitals = [];
          if (!v || !v.manha_pa) missingVitals.push('Manhã');
          if (!v || !v.tarde_pa) missingVitals.push('Tarde');
          if (!v || !v.noite_pa) missingVitals.push('Noite');
          if (missingVitals.length > 0) {
            status.vitalsOk = false;
            status.vitalsPending.push({ patient: `${String(p.id).padStart(3, '0')} - ${p.name}`, missing: missingVitals });
          }

          // Meds
          const presc = await new Promise((res, rej) => db.all("SELECT * FROM prescriptions WHERE patient_id = ?", [p.id], (err, rows) => err ? rej(err) : res(rows)));
          for (const pr of presc) {
            const times = pr.times.split(',').map((t) => t.trim());
            for (const t of times) {
              const adm = await new Promise((res, rej) => db.get("SELECT * FROM administrations_log WHERE prescription_id = ? AND date = ? AND time = ?", [pr.id, date, t], (err, row) => err ? rej(err) : res(row)));
              if (!adm || adm.status !== 'administrada') {
                status.medsOk = false;
                status.medsPending.push({ patient: `${String(p.id).padStart(3, '0')} - ${p.name}`, med: pr.medicine, time: t });
              }
            }
          }
        }

        resolve(status);
      } catch (e) {
        reject(e);
      }
    });
  });

  ipcMain.handle('accept-handover', (event, data) => {
    return new Promise((resolve, reject) => {
      const { date, shift, passing_nurse, receiving_nurse, council_number, checklist_json } = data;
      db.run(
        "INSERT INTO handovers (date, shift, passing_nurse, receiving_nurse, council_number, checklist_json) VALUES (?, ?, ?, ?, ?, ?)",
        [date, shift, passing_nurse, receiving_nurse, council_number, checklist_json],
        function(err) {
          if (err) reject(err);
          else resolve({ id: this.lastID });
        }
      );
    });
  });

  ipcMain.handle('save-psychology-note', (event, data) => {
    return new Promise((resolve, reject) => {
      const { patient_id, date, narrative, queixa, analise, plano, risk_escape, risk_suicide, mood, author } = data;
      db.run(
        "INSERT INTO psychology_notes (patient_id, date, narrative, queixa, analise, plano, risk_escape, risk_suicide, mood, author) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [patient_id, date, narrative, queixa, analise, plano, risk_escape, risk_suicide, mood, author],
        function (err) {
          if (err) return reject(err);
          const noteId = this.lastID;
          // Se houver risco Alto, disparar alerta
          if (risk_escape === 'Alto' || risk_suicide === 'Alto') {
            const alertMsg = `ALERTA MÁXIMO (Psicologia): Paciente com risco alto detectado (Fuga: ${risk_escape} / Suicídio: ${risk_suicide}). Vigilância Intensiva Necessária.`;
            db.run(
              "INSERT INTO nursing_alerts (message, target_sector, author, status) VALUES (?, ?, ?, ?)",
              [alertMsg, 'Monitoria / Vigilância', author, 'active'],
              (err2) => {
                if (err2) console.error("Error creating psychology alert", err2);
                resolve({ success: true, id: noteId });
              }
            );
          } else {
            resolve({ success: true, id: noteId });
          }
        }
      );
    });
  });

  ipcMain.handle('get-psychology-notes', async (event, { patient_id }) => {
    if (await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
    return new Promise((resolve, reject) => {
      db.all("SELECT * FROM psychology_notes WHERE patient_id = ? ORDER BY created_at DESC", [patient_id], (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
      });
    });
  });

  ipcMain.handle('save-psychology-scale', (event, data) => {
    return new Promise((resolve, reject) => {
      const { patient_id, date, scale_type, score, details_json, author } = data;
      db.run(
        "INSERT INTO psychology_scales (patient_id, date, scale_type, score, details_json, author) VALUES (?, ?, ?, ?, ?, ?)",
        [patient_id, date, scale_type, score, details_json, author],
        function (err) {
          if (err) reject(err);
          else resolve({ success: true, id: this.lastID });
        }
      );
    });
  });

  ipcMain.handle('get-psychology-scales', async (event, { patient_id }) => {
    if (await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
    return new Promise((resolve, reject) => {
      db.all("SELECT * FROM psychology_scales WHERE patient_id = ? ORDER BY created_at DESC", [patient_id], (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
      });
    });
  });

  ipcMain.handle('get-psychology-patients-status', (event) => {
    return new Promise((resolve, reject) => {
      db.all("SELECT * FROM patients WHERE status = 'Internado'", [], (err, patients) => {
        if (err) return reject(err);
        
        db.all("SELECT patient_id, MAX(created_at) as last_session FROM psychology_notes GROUP BY patient_id", [], (err2, sessions) => {
          if (err2) return reject(err2);
          
          const sessionMap = sessions.reduce((acc, s) => {
            acc[s.patient_id] = s.last_session;
            return acc;
          }, {});

          const now = new Date();
          const result = patients.map(p => {
            const lastSessionDate = sessionMap[p.id];
            let daysSinceLast = -1;
            if (lastSessionDate) {
              const last = new Date(lastSessionDate);
              const diffTime = Math.abs(now.getTime() - last.getTime());
              daysSinceLast = Math.floor(diffTime / (1000 * 60 * 60 * 24));
            }
            return {
              ...p,
              last_session: lastSessionDate,
              days_since_last: daysSinceLast,
              needs_session: daysSinceLast === -1 || daysSinceLast >= 7
            };
          });
          
          // Ordenar: primeiro quem precisa de sessão (mais dias sem sessão), dps o resto
          result.sort((a, b) => {
            if (a.needs_session && !b.needs_session) return -1;
            if (!a.needs_session && b.needs_session) return 1;
            if (a.days_since_last === -1) return -1; // Nunca teve
            if (b.days_since_last === -1) return 1;
            return b.days_since_last - a.days_since_last; // Maior dias sem
          });

          resolve(result);
        });
      });
    });
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Fechamento limpo: cifra o banco de volta para clinica.db.enc e remove a
// cópia em texto plano, para que o arquivo em repouso não fique legível.
let isQuittingCleanly = false;
app.on('before-quit', (event) => {
  if (isQuittingCleanly || !db) return;
  event.preventDefault();
  isQuittingCleanly = true;
  if (webServerInstance) { webServerInstance.close(); webServerInstance = null; }
  // Encerramento = logout de TODAS as sessões ativas (Electron local + qualquer
  // navegador conectado via LAN, já que o processo — e o servidor Express que
  // atende esses navegadores — está morrendo de qualquer forma). Assim o app
  // sempre reabre na tela de login (get-current-session retorna null).
  for (const s of sessions.values()) {
    recordAudit('logout', s.id, s.name, 'auth', null, { reason: 'app_close' });
  }
  sessions.clear();
  if (dbCheckpointInterval) clearInterval(dbCheckpointInterval);
  db.close(() => {
    // BLINDAGEM CONTRA PERDA DE DADOS: só apaga o clinica.db em texto plano se
    // encryptDbFile() confirmou (com round-trip) que o clinica.db.enc é uma cópia
    // fiel. Se a criptografia falhar por qualquer motivo (safeStorage indisponível,
    // disco cheio, etc.), o texto plano É a única cópia dos dados e permanece —
    // o app volta a abri-lo normalmente na próxima inicialização.
    const encrypted = encryptDbFile();
    if (encrypted) {
      try { fs.unlinkSync(dbPath); } catch (e) { console.error('Falha ao remover cópia em texto plano do banco:', e); }
    } else {
      console.error('Checkpoint cifrado não confirmado — mantendo clinica.db em texto plano para não perder dados.');
    }
    app.quit();
  });
});

ipcMain.handle('get-handover-notes', (event, { date }) => { return new Promise((resolve, reject) => { db.all('SELECT * FROM handover_reports WHERE date = ? ORDER BY id DESC', [date], (err, rows) => { if (err) reject(err); else resolve(rows); }); }); });

// --- IPCs da Farmácia ---
ipcMain.handle('get-pharmacy-items', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM pharmacy_items ORDER BY name ASC", [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('create-pharmacy-item', (event, data) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FARMACIA');
    if (rbacErr) return reject(new Error(rbacErr));
    const { name, type, unit, active_principle, pharmaceutical_form, administration_route, batch, expiration_date, manufacturer, barcode, price, min_stock } = data;
    db.run(
      `INSERT INTO pharmacy_items (name, type, unit, active_principle, pharmaceutical_form, administration_route, batch, expiration_date, manufacturer, barcode, price, min_stock, current_stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [name, type, unit, active_principle || '', pharmaceutical_form || '', administration_route || '', batch || '', expiration_date || '', manufacturer || '', barcode || '', price ? parseFloat(price) : 0, min_stock ? parseInt(min_stock) : 0],
      function (err) {
        if (err) reject(err);
        else resolve({ id: this.lastID });
      }
    );
  });
});

ipcMain.handle('get-pharmacy-patient-report', async (event, { patient_id, month, year }) => {
  if (await isPatientArchived(patient_id)) return { items: [], totalCost: 0 }; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    // 1. Fetch all dispensations for the patient in the given month/year
    // date is stored in ISO format e.g. "2026-07-06T15:30:00Z"
    const monthStr = month.toString().padStart(2, '0');
    const searchStr = `${year}-${monthStr}-`;
    
    db.all(`SELECT * FROM pharmacy_dispensations WHERE patient_id = ? AND date LIKE ?`, [patient_id, `${searchStr}%`], async (err, dispensations) => {
      if (err) return reject(err);
      
      // 2. Fetch all pharmacy items to get prices
      db.all(`SELECT name, price FROM pharmacy_items`, [], (err2, items) => {
        if (err2) return reject(err2);
        
        // Map names to prices
        const priceMap = {};
        items.forEach(i => priceMap[i.name.toLowerCase()] = i.price);
        
        // 3. Calculate report
        let reportItems = {};
        let totalCost = 0;
        
        dispensations.forEach(disp => {
          let dispensedArray = [];
          try {
            dispensedArray = JSON.parse(disp.dispensed_items);
          } catch(e) {}
          
          dispensedArray.forEach(med => {
            const medName = med.name.toLowerCase();
            const price = priceMap[medName] || 0;
            
            // Estimar a quantidade baseada na posologia (frequência) da caixinha
            // Se "1x ao dia" e a caixinha tem durabilidade mensal, assumimos 30 por padrão.
            // Extraimos números simples da string, senão default = 30.
            let quantity = 30; // Default para caixa mensal
            const freqMatch = med.frequency ? med.frequency.match(/(\d+)\s*x/i) : null;
            if (freqMatch) {
              quantity = parseInt(freqMatch[1]) * 30;
            } else if (med.frequency && med.frequency.toLowerCase().includes('12/12')) {
              quantity = 2 * 30;
            } else if (med.frequency && med.frequency.toLowerCase().includes('8/8')) {
              quantity = 3 * 30;
            } else if (med.frequency && med.frequency.toLowerCase().includes('6/6')) {
              quantity = 4 * 30;
            }
            
            const subtotal = quantity * price;
            
            if (!reportItems[med.name]) {
              reportItems[med.name] = {
                name: med.name,
                dosage: med.dosage || '',
                totalQuantity: 0,
                unitPrice: price,
                subtotal: 0
              };
            }
            
            reportItems[med.name].totalQuantity += quantity;
            reportItems[med.name].subtotal += subtotal;
            totalCost += subtotal;
          });
        });
        
        resolve({
          items: Object.values(reportItems),
          totalCost
        });
      });
    });
  });
});

ipcMain.handle('add-pharmacy-movement', (event, data) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FARMACIA');
    if (rbacErr) return reject(new Error(rbacErr));
    const { item_id, type, quantity, date, author, notes } = data;
    db.run("BEGIN TRANSACTION", (err) => {
      if (err) return reject(err);
      
      db.run("INSERT INTO pharmacy_movements (item_id, type, quantity, date, author, notes) VALUES (?, ?, ?, ?, ?, ?)",
        [item_id, type, quantity, date, author, notes], function(err) {
          if (err) {
            db.run("ROLLBACK");
            return reject(err);
          }
          
          let query = "";
          if (type === 'Entrada') {
            query = "UPDATE pharmacy_items SET current_stock = current_stock + ? WHERE id = ?";
          } else if (type === 'Saída') {
            query = "UPDATE pharmacy_items SET current_stock = current_stock - ? WHERE id = ?";
          } else if (type === 'Ajuste_Balanco') {
            // For balance, quantity is the new absolute stock
            query = "UPDATE pharmacy_items SET current_stock = ? WHERE id = ?";
          }
          
          db.run(query, [quantity, item_id], function(err2) {
            if (err2) {
              db.run("ROLLBACK");
              return reject(err2);
            }
            db.run("COMMIT", () => resolve({ success: true }));
          });
      });
    });
  });
});

ipcMain.handle('get-pharmacy-movements', (event, { item_id }) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM pharmacy_movements WHERE item_id = ? ORDER BY date DESC", [item_id], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('get-pharmacy-requests', () => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM pharmacy_requests ORDER BY date DESC", [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('create-pharmacy-request', (event, data) => {
  return new Promise((resolve, reject) => {
    const { requester, items, status, date, notes } = data;
    db.run("INSERT INTO pharmacy_requests (requester, items, status, date, handled_by, notes) VALUES (?, ?, ?, ?, ?, ?)",
      [requester, items, status, date, null, notes], function(err) {
        if (err) reject(err); else resolve({ success: true, id: this.lastID });
    });
  });
});

ipcMain.handle('update-pharmacy-request', (event, data) => {
  return new Promise((resolve, reject) => {
    const { id, status, handled_by } = data;
    db.run("UPDATE pharmacy_requests SET status = ?, handled_by = ? WHERE id = ?",
      [status, handled_by, id], function(err) {
        if (err) reject(err); else resolve({ success: true });
    });
  });
});

ipcMain.handle('get-active-prescriptions', () => {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT p.id as patient_id, p.name as patient_name, mr.prescription, mr.date
      FROM patients p
      JOIN medical_records mr ON p.id = mr.patient_id
      WHERE p.status = 'Internado' 
        AND mr.prescription IS NOT NULL 
        AND mr.prescription != '[]'
        AND mr.id = (
          SELECT MAX(id) 
          FROM medical_records 
          WHERE patient_id = p.id AND prescription IS NOT NULL AND prescription != '[]'
        )
      ORDER BY mr.date DESC
    `, [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('create-pharmacy-dispensation', async (event, data) => {
  const rbacErr = checkModuleAccess('FARMACIA');
  if (rbacErr) throw new Error(rbacErr);

  const { patient_id, date, dispensed_items } = data;
  const itemsStr = typeof dispensed_items === 'string' ? dispensed_items : JSON.stringify(dispensed_items);
  const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
  const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));

  const insDisp = await run(
    `INSERT INTO pharmacy_dispensations (patient_id, date, dispensed_items, status) VALUES (?, ?, ?, 'Pendente')`,
    [patient_id, date, itemsStr]
  );
  const dispensationId = insDisp.lastID;

  // Rastro absoluto (medicamento controlado): captura estoque ANTES/DEPOIS por
  // item, sequencialmente, para alimentar a Auditoria Global — quem liberou,
  // o que liberou, quantidade antiga e nova, e para qual paciente.
  const auditItems = [];
  try {
    const items = JSON.parse(itemsStr);
    for (const itm of items) {
      const medName = itm.name || 'Medicamento sem nome';
      const dosage = itm.dosage || '';
      const times = itm.times || '08:00';
      const quantity = parseInt(itm.quantity_dispensed) || 1;

      // Insere na Enfermagem
      await run(
        `INSERT INTO prescriptions (patient_id, medicine, dosage, route, times, status) VALUES (?, ?, ?, 'Oral', ?, 'dispensada')`,
        [patient_id, medName, dosage, times]
      );

      const before = await get(`SELECT current_stock FROM pharmacy_items WHERE name = ?`, [medName]);
      // Dá baixa no estoque
      await run(`UPDATE pharmacy_items SET current_stock = current_stock - ? WHERE name = ?`, [quantity, medName]);
      const after = await get(`SELECT current_stock FROM pharmacy_items WHERE name = ?`, [medName]);

      // Registra a movimentação
      await run(`INSERT INTO pharmacy_movements (item_id, type, quantity, date, author, notes) SELECT id, 'Saída', ?, ?, 'Farmácia (Dispensação)', ? FROM pharmacy_items WHERE name = ?`, [quantity, date, `Dispensado para Paciente ID: ${patient_id}`, medName]);

      auditItems.push({ medicamento: medName, quantidade_dispensada: quantity, estoque_antes: before?.current_stock ?? null, estoque_depois: after?.current_stock ?? null });
    }
  } catch (e) {
    console.error("Erro ao fazer parse dos itens dispensados:", e);
  }

  if (getActiveSession()) {
    recordAudit('pharmacy_dispensation_create', getActiveSession().id, getActiveSession().name, 'pharmacy_dispensations', dispensationId, {
      patient_id,
      before: { estoque: auditItems.map(i => ({ medicamento: i.medicamento, current_stock: i.estoque_antes })) },
      after: { estoque: auditItems.map(i => ({ medicamento: i.medicamento, current_stock: i.estoque_depois })), itens_dispensados: auditItems },
    });
  }

  return { id: dispensationId };
});

ipcMain.handle('get-pharmacy-dispensations', () => {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT d.*, p.name as patient_name 
      FROM pharmacy_dispensations d
      JOIN patients p ON d.patient_id = p.id
      ORDER BY d.id DESC
    `, [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('confirm-pharmacy-dispensation', (event, data) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FARMACIA');
    if (rbacErr) return reject(new Error(rbacErr));
    const { id, confirmed_by } = data;
    db.run("UPDATE pharmacy_dispensations SET status = 'Conferida', confirmed_by = ? WHERE id = ?",
      [confirmed_by, id], function(err) {
        if (err) reject(err); else resolve({ success: true });
    });
  });
});

// --- IPCs da Nutricao ---
ipcMain.handle('save-nutrition-record', (event, data) => {
  return new Promise((resolve, reject) => {
    const { patient_id, date, weight, height, abdominal, imc, body_fat, muscle_mass, objective, diet_plan, bowel_movement, notes, author } = data;
    db.run(
      'INSERT INTO nutrition_records (patient_id, date, weight, height, abdominal, imc, body_fat, muscle_mass, objective, diet_plan, bowel_movement, notes, author) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [patient_id, date, weight, height, abdominal, imc, body_fat, muscle_mass, objective, diet_plan, bowel_movement, notes, author],
      function(err) { if (err) reject(err); else resolve({ success: true, id: this.lastID }); }
    );
  });
});

ipcMain.handle('get-nutrition-history', async (event, { patient_id }) => {
  if (await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM nutrition_records WHERE patient_id = ? ORDER BY date DESC, created_at DESC', [patient_id], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('get-nutrition-patients-status', (event) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM patients WHERE status = \'Internado\'', [], (err, patients) => {
      if (err) return reject(err);
      if (patients.length === 0) return resolve([]);
      let count = 0;
      patients.forEach(p => {
        db.get('SELECT date FROM nutrition_records WHERE patient_id = ? ORDER BY date DESC LIMIT 1', [p.id], (err, row) => {
          if (row && row.date) {
            const lastDate = new Date(row.date);
            const diffTime = Math.abs(new Date().getTime() - lastDate.getTime());
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            p.days_since_last = diffDays;
            p.needs_session = diffDays >= 7;
          } else {
            p.days_since_last = -1;
            p.needs_session = true;
          }
          count++;
          if (count === patients.length) resolve(patients);
        });
      });
    });
  });
});

ipcMain.handle('get-nutrition-shopping', (event) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM nutrition_shopping ORDER BY category ASC, id DESC', [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('save-nutrition-shopping', (event, data) => {
  return new Promise((resolve, reject) => {
    const { category, item, quantity, status } = data;
    db.run('INSERT INTO nutrition_shopping (category, item, quantity, status) VALUES (?, ?, ?, ?)', [category, item, quantity, status || 'Pendente'], function(err) {
      if (err) reject(err); else resolve({ success: true, id: this.lastID });
    });
  });
});

ipcMain.handle('update-nutrition-shopping', (event, { id, status }) => {
  return new Promise((resolve, reject) => {
    db.run('UPDATE nutrition_shopping SET status = ? WHERE id = ?', [status, id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

ipcMain.handle('delete-nutrition-shopping', (event, { id }) => {
  return new Promise((resolve, reject) => {
    db.run('DELETE FROM nutrition_shopping WHERE id = ?', [id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

// --- IPCs da Monitoria ---
ipcMain.handle('get-rooms-with-beds', (event) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM rooms', [], (err, rooms) => {
      if (err) return reject(err);
      db.all('SELECT b.*, p.name as patient_name, p.cpf as patient_cpf, ph.file_path as patient_photo_path FROM beds b LEFT JOIN patients p ON b.patient_id = p.id LEFT JOIN patient_photos ph ON p.id = ph.patient_id AND ph.type = \'profile\'', [], (err, beds) => {
        if (err) return reject(err);
        // file_path é um caminho absoluto em disco — não dá pra usar direto num <img src>
        // do renderer (sem nodeIntegration). Lê e embute como data-URI, igual ao get-photos.
        const bedsComFoto = beds.map(b => {
          if (!b.patient_photo_path) return { ...b, patient_photo: null };
          try {
            const data = fs.readFileSync(b.patient_photo_path, { encoding: 'base64' });
            return { ...b, patient_photo: `data:image/jpeg;base64,${data}` };
          } catch (e) {
            return { ...b, patient_photo: null };
          }
        });
        const result = rooms.map(room => ({
          ...room,
          beds: bedsComFoto.filter(b => b.room_id === room.id)
        }));
        resolve(result);
      });
    });
  });
});

ipcMain.handle('create-room', (event, { name }) => {
  return new Promise((resolve, reject) => {
    db.run('INSERT INTO rooms (name) VALUES (?)', [name], function(err) {
      if (err) reject(err); else resolve({ success: true, id: this.lastID });
    });
  });
});

ipcMain.handle('delete-room', (event, { id }) => {
  return new Promise((resolve, reject) => {
    db.run('DELETE FROM rooms WHERE id = ?', [id], (err) => {
      if (err) return reject(err);
      db.run('DELETE FROM beds WHERE room_id = ?', [id], (err) => {
        if (err) reject(err); else resolve({ success: true });
      });
    });
  });
});

ipcMain.handle('create-bed', (event, { room_id, name }) => {
  return new Promise((resolve, reject) => {
    db.run('INSERT INTO beds (room_id, name) VALUES (?, ?)', [room_id, name], function(err) {
      if (err) reject(err); else resolve({ success: true, id: this.lastID });
    });
  });
});

ipcMain.handle('delete-bed', (event, { id }) => {
  return new Promise((resolve, reject) => {
    db.run('DELETE FROM beds WHERE id = ?', [id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

ipcMain.handle('update-bed-patient', (event, { bed_id, patient_id, status }) => {
  return new Promise((resolve, reject) => {
    db.get('SELECT status FROM beds WHERE id = ?', [bed_id], (err, bed) => {
      if (err) return reject(err);
      if (!bed) return reject(new Error('Leito não encontrado.'));
      if (patient_id && bed.status === 'MANUTENCAO') return reject(new Error('Leito em manutenção — não é possível atribuir paciente.'));
      db.run('UPDATE beds SET patient_id = ?, status = ? WHERE id = ?', [patient_id, status || 'OCUPADO', bed_id], function (err2) {
        if (err2) reject(err2); else resolve({ success: true });
      });
    });
  });
});

// Higienização/Manutenção — troca de status sem atribuição de paciente. Usado
// pelos botões de ação rápida da Monitoria. Nunca força OCUPADO (isso só
// acontece via admissão ou update-bed-patient) e sempre libera o paciente do
// leito ao entrar num desses três estados, refletindo o fluxo real: alta →
// HIGIENIZACAO (sem paciente) → equipe limpa → LIVRE; ou MANUTENCAO a qualquer momento.
ipcMain.handle('update-bed-status', (event, { id, status } = {}) => {
  return new Promise((resolve, reject) => {
    if (!['LIVRE', 'MANUTENCAO', 'HIGIENIZACAO'].includes(status)) return reject(new Error('Status de leito inválido.'));
    db.run('UPDATE beds SET status = ?, patient_id = NULL WHERE id = ?', [status, id], function (err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

// Leitos livres — alimenta o select "Designação de Leito" da Etapa 1 do Stepper de Admissão.
ipcMain.handle('get-leitos-livres', (event) => {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT b.id, b.name AS leito_nome, r.name AS quarto_nome
         FROM beds b JOIN rooms r ON r.id = b.room_id
        WHERE b.status = 'LIVRE'
        ORDER BY r.name, b.name`,
      [], (err, rows) => { if (err) reject(err); else resolve(rows); }
    );
  });
});

ipcMain.handle('get-patients-for-monitoria', (event) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT id, name, cpf FROM patients WHERE status = \'Internado\'', [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('save-disciplinary-measure', (event, data) => {
  return new Promise((resolve, reject) => {
    const { patient_id, date, severity, description, measure_applied, author } = data;
    db.run(
      'INSERT INTO disciplinary_measures (patient_id, date, severity, description, measure_applied, author) VALUES (?, ?, ?, ?, ?, ?)',
      [patient_id, date, severity, description, measure_applied, author],
      function(err) { if (err) reject(err); else resolve({ success: true, id: this.lastID }); }
    );
  });
});

ipcMain.handle('get-disciplinary-measures', async (event, { patient_id }) => {
  if (patient_id && await isPatientArchived(patient_id)) return []; // paciente com alta: só via Arquivo Morto
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM disciplinary_measures WHERE patient_id = ? ORDER BY date DESC, created_at DESC', [patient_id], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('save-security-incident', (event, data) => {
  return new Promise((resolve, reject) => {
    const { date, title, description, severity, author } = data;
    db.run(
      'INSERT INTO security_incidents (date, title, description, severity, author) VALUES (?, ?, ?, ?, ?)',
      [date, title, description, severity, author],
      function(err) { if (err) reject(err); else resolve({ success: true, id: this.lastID }); }
    );
  });
});

ipcMain.handle('get-security-incidents', (event) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM security_incidents ORDER BY date DESC, created_at DESC LIMIT 100', [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

// ==========================================
// IPC HANDLERS: MATRICIAMENTO
// ==========================================

ipcMain.handle('get-matriciamento-meetings', (event) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM matriciamento_meetings ORDER BY id DESC', [], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('create-matriciamento-meeting', (event, { month, year, date, professionals }) => {
  return new Promise((resolve, reject) => {
    // Regra de negócio: reunião não pode ser agendada para data anterior à do sistema.
    // Validado também no servidor (não confiar só no front). Comparação ISO YYYY-MM-DD é lexicográfica.
    const today = new Date().toISOString().split('T')[0];
    if (!date || date < today) {
      return reject(new Error('A data da reunião não pode ser anterior a hoje.'));
    }
    db.run('INSERT INTO matriciamento_meetings (month, year, date, professionals) VALUES (?, ?, ?, ?)', [month, year, date, professionals], function(err) {
      if (err) reject(err); else resolve({ success: true, id: this.lastID });
    });
  });
});

ipcMain.handle('finalize-matriciamento-meeting', (event, { id }) => {
  return new Promise((resolve, reject) => {
    db.run('UPDATE matriciamento_meetings SET status = "Finalizado" WHERE id = ?', [id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

ipcMain.handle('get-matriciamento-decisions', (event, { meeting_id }) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM matriciamento_decisions WHERE meeting_id = ? ORDER BY id DESC', [meeting_id], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('save-matriciamento-decision', (event, { meeting_id, patient_id, decision_text }) => {
  const timestamp = new Date().toISOString();
  return new Promise((resolve, reject) => {
    db.get('SELECT id FROM matriciamento_decisions WHERE meeting_id = ? AND patient_id = ?', [meeting_id, patient_id], (err, row) => {
      if (err) {
        reject(err);
        return;
      }
      if (row) {
        db.run('UPDATE matriciamento_decisions SET decision_text = ?, timestamp = ? WHERE id = ?', [decision_text, timestamp, row.id], function(err2) {
          if (err2) reject(err2); else resolve({ success: true });
        });
      } else {
        db.run('INSERT INTO matriciamento_decisions (meeting_id, patient_id, decision_text, timestamp) VALUES (?, ?, ?, ?)', [meeting_id, patient_id, decision_text, timestamp], function(err2) {
          if (err2) reject(err2); else resolve({ success: true, id: this.lastID });
        });
      }
    });
  });
});

ipcMain.handle('get-next-matriciamento-meeting', (event) => {
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM matriciamento_meetings WHERE status = 'Em Andamento' ORDER BY date ASC LIMIT 1", [], (err, row) => {
      if (err) reject(err); else resolve(row || null);
    });
  });
});

ipcMain.handle('get-matriciamento-submissions', (event, { meeting_id }) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM matriciamento_submissions WHERE meeting_id = ?', [meeting_id], (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('submit-matriciamento-sector', (event, { meeting_id, sector }) => {
  const timestamp = new Date().toISOString();
  return new Promise((resolve, reject) => {
    db.run('INSERT OR REPLACE INTO matriciamento_submissions (meeting_id, sector, timestamp) VALUES (?, ?, ?)', [meeting_id, sector, timestamp], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});


// IPC for HR Collaborators
ipcMain.handle('get-collaborators', () => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM collaborators', (err, rows) => {
      if (err) reject(err);
      else {
        resolve(rows.map(r => ({
          id: r.id,
          name: r.name,
          role: r.role,
          department: r.department,
          status: r.status,
          phone: r.phone,
          email: r.email,
          // Colunas dedicadas de remuneração (fonte da verdade p/ folha/relatórios)
          contract_type: r.contract_type || '',
          base_salary: r.base_salary || 0,
          admission_date: r.admission_date || '',
          transport_allowance: r.transport_allowance || 0,
          unhealthiness_bonus: r.unhealthiness_bonus || 0,
          night_shift_bonus: r.night_shift_bonus || 0,
          fixed_bonus: r.fixed_bonus || 0,
          bank_code: r.bank_code || '',
          agency: r.agency || '',
          account_number: r.account_number || '',
          account_type: r.account_type || '',
          pix_key: r.pix_key || '',
          photo_base64: r.photo_base64 || '',
          formData: JSON.parse(r.form_data || '{}'),
          hasLogin: !!r.password_hash,
          modulosAcesso: JSON.parse(r.modulos_acesso || '[]'),
          hasArquivoPin: !!r.pin_arquivo,
        })));
      }
    });
  });
});

// Fechadura digital do Arquivo Permanente — segundo fator. Valida contra o
// pin_arquivo do usuário da SESSÃO server-side (nunca aceita um id vindo do
// front), então a checagem não pode ser burlada trocando o payload.
ipcMain.handle('validate-arquivo-pin', (event, pin) => {
  return new Promise((resolve, reject) => {
    if (!getActiveSession()) return reject(new Error('Sessão inválida — refaça o login.'));
    db.get('SELECT pin_arquivo FROM collaborators WHERE id = ?', [getActiveSession().id], (err, row) => {
      if (err) return reject(err);
      const ok = !!row?.pin_arquivo && String(pin || '').trim() === row.pin_arquivo;
      if (ok) {
        recordAudit('archive_pin_unlock', getActiveSession().id, getActiveSession().name, 'archive_pin', null, null);
        resolve({ success: true });
      } else {
        recordAudit('archive_pin_failed', getActiveSession().id, getActiveSession().name, 'archive_pin', null, null);
        resolve({ success: false });
      }
    });
  });
});

// --- Módulo Financeiro: AP/AR/Folha/Dashboard leem e gravam exclusivamente no
// motor transacional (fin_transacoes) — única fonte de verdade. Os status legados
// 'Pendente/Pago/Baixado/Estornado' (AP) e 'PENDENTE/PAGO/ATRASADO/GLOSADO/CANCELADO'
// (AR) são traduzidos de/para o ciclo PREVISTO/EFETIVADO/CONCILIADO/ESTORNADO/GLOSADO.
const FIN_CATEGORIA_FOLHA = 'Despesa com Folha de Pagamento';
const FIN_CATEGORIA_AP_MANUAL = 'Despesa de Infraestrutura';
const FIN_CATEGORIA_AR_MANUAL = 'Receita de Internação';

function finGetContaPadraoId() {
  return new Promise((resolve, reject) => {
    db.get(`SELECT id FROM fin_contas ORDER BY id ASC LIMIT 1`, [], (err, row) => err ? reject(err) : resolve(row ? row.id : null));
  });
}
function finGetCategoriaId(nome) {
  return new Promise((resolve, reject) => {
    db.get(`SELECT id FROM fin_categorias WHERE nome = ?`, [nome], (err, row) => err ? reject(err) : resolve(row ? row.id : null));
  });
}
// AP: PREVISTO→Pendente, EFETIVADO/CONCILIADO→Pago, ESTORNADO→Estornado
const AP_STATUS_TO_LEGACY = { PREVISTO: 'Pendente', EFETIVADO: 'Pago', CONCILIADO: 'Pago', ESTORNADO: 'Estornado' };
const AP_STATUS_FROM_LEGACY = { Pendente: 'PREVISTO', Pago: 'EFETIVADO', Baixado: 'EFETIVADO', Estornado: 'ESTORNADO' };

// --- Módulo Financeiro §4: geração automática de folha / honorários ---
// Lê colaboradores ativos e gera transações SAIDA em fin_transacoes por competência (YYYY-MM).
// Idempotência por competência:
//   • inexistente          → INSERT (status PREVISTO)
//   • existe e PREVISTO    → UPSERT (atualiza valores; ajustes de RH refletem)
//   • existe e selado      → IGNORA (EFETIVADO/CONCILIADO/ESTORNADO não são tocados)
ipcMain.handle('fin-gerar-folha', (event, { competencia, dry_run = false } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!/^\d{4}-\d{2}$/.test(competencia || '')) {
      return reject(new Error("Competência inválida. Use 'YYYY-MM'."));
    }
    // Vencimento padrão: dia 05 do mês seguinte à competência
    const [y, m] = competencia.split('-').map(Number);
    const venc = new Date(y, m, 5); // m (1-based) já aponta p/ o mês seguinte em Date(0-based)
    const vencimento = `${venc.getFullYear()}-${String(venc.getMonth() + 1).padStart(2, '0')}-05`;
    const batchId = `FOLHA-${competencia}`; // agrupa o lote p/ filtro/estorno em bloco

    const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));
    const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));

    // Só quem é remunerado via folha/honorário e está ativo
    db.all(
      `SELECT id, name, contract_type, base_salary, transport_allowance,
              unhealthiness_bonus, night_shift_bonus, fixed_bonus
         FROM collaborators
        WHERE status = 'Ativo' AND contract_type IN ('CLT','PJ','Autônomo','Estágio')`,
      [], async (err, rows) => {
        if (err) return reject(err);
        // items = espelho do que seria/foi lançado; alimenta o preview (dry-run) e o resultado final
        const items = [];
        const summary = { competencia, batchId, dryRun: !!dry_run, inserted: 0, updated: 0, skipped: 0, total: (rows || []).length };
        try {
          const contaId = await finGetContaPadraoId();
          const categoriaId = await finGetCategoriaId(FIN_CATEGORIA_FOLHA);
          for (const c of rows) {
            const valor = (c.base_salary || 0) + (c.transport_allowance || 0) + (c.unhealthiness_bonus || 0)
              + (c.night_shift_bonus || 0) + (c.fixed_bonus || 0);
            const descricao = c.contract_type === 'CLT'
              ? `Folha CLT — ${c.name}`
              : `Honorário ${c.contract_type} — ${c.name}`;
            // Composição visível (memória de cálculo do espelho contábil)
            const composicao = {
              base_salary: c.base_salary || 0,
              transport_allowance: c.transport_allowance || 0,
              unhealthiness_bonus: c.unhealthiness_bonus || 0,
              night_shift_bonus: c.night_shift_bonus || 0,
              fixed_bonus: c.fixed_bonus || 0,
            };
            const item = { collaborator_id: c.id, name: c.name, contract_type: c.contract_type, descricao, valor, vencimento, composicao };

            if (valor <= 0) {
              item.action = 'skip'; item.reason = 'Sem valor a pagar';
              items.push(item); summary.skipped++; continue;
            }

            const existing = await get(
              `SELECT id, status FROM fin_transacoes
                WHERE origem = 'folha' AND data_competencia = ? AND entidade_tipo = 'COLABORADOR' AND entidade_id = ?`,
              [competencia, c.id]
            );

            if (!existing) {
              item.action = 'insert';
              if (!dry_run) {
                await run(
                  `INSERT INTO fin_transacoes
                     (conta_id, categoria_id, entidade_tipo, entidade_id, tipo, valor, data_competencia, data_vencimento, status, origem, batch_id, observacoes, created_by)
                   VALUES (?, ?, 'COLABORADOR', ?, 'SAIDA', ?, ?, ?, 'PREVISTO', 'folha', ?, ?, ?)`,
                  [contaId, categoriaId, c.id, valor, competencia, vencimento, batchId, descricao, getActiveSession()?.id || null]
                );
              }
              summary.inserted++;
            } else if (existing.status === 'PREVISTO') {
              // Upsert: ajuste de última hora no RH reflete no financeiro
              item.action = 'update'; item.lancamento_id = existing.id;
              if (!dry_run) {
                await run(
                  `UPDATE fin_transacoes
                      SET valor = ?, data_vencimento = ?, batch_id = ?, observacoes = ?, updated_at = datetime('now','localtime')
                    WHERE id = ?`,
                  [valor, vencimento, batchId, descricao, existing.id]
                );
              }
              summary.updated++;
            } else {
              // Selado (EFETIVADO/CONCILIADO/ESTORNADO) — não altera
              item.action = 'skip'; item.reason = `Selado (${AP_STATUS_TO_LEGACY[existing.status] || existing.status})`; item.lancamento_id = existing.id;
              summary.skipped++;
            }
            items.push(item);
          }
          // Audita só a persistência real; dry-run não gera log
          if (!dry_run && getActiveSession()) {
            recordAudit('fin_folha_generate', getActiveSession().id, getActiveSession().name, 'fin_transacoes', null, summary);
          }
          resolve({ ...summary, items });
        } catch (e) {
          reject(e);
        }
      }
    );
  });
});

// Lista lotes de folha existentes (p/ filtro na view de Contas a Pagar)
ipcMain.handle('fin-list-batches', () => {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT batch_id, data_competencia AS competencia,
              COUNT(*) AS qtd,
              SUM(valor) AS total,
              SUM(CASE WHEN status='PREVISTO' THEN 1 ELSE 0 END) AS pendentes
         FROM fin_transacoes
        WHERE origem='folha' AND batch_id IS NOT NULL
        GROUP BY batch_id
        ORDER BY competencia DESC`,
      [], (err, rows) => err ? reject(err) : resolve(rows || [])
    );
  });
});

// Resolve o nome de exibição da entidade polimórfica (Paciente/Colaborador/
// Fornecedor/Sócio) num único LEFT JOIN por tabela — cada linha só bate em uma.
const FIN_ENTIDADE_JOIN = `
                 LEFT JOIN patients pac ON pac.id = t.entidade_id AND t.entidade_tipo = 'PACIENTE'
                 LEFT JOIN collaborators col ON col.id = t.entidade_id AND t.entidade_tipo = 'COLABORADOR'
                 LEFT JOIN fin_fornecedores forn ON forn.id = t.entidade_id AND t.entidade_tipo = 'FORNECEDOR'
                 LEFT JOIN fin_socios soc ON soc.id = t.entidade_id AND t.entidade_tipo = 'SOCIO'`;
const FIN_ENTIDADE_NOME = `COALESCE(pac.name, col.name, forn.nome, soc.nome)`;

// Contas a Pagar — listagem filtrável (por lote, status, competência)
ipcMain.handle('fin-list-ap', (event, { batch_id, status, competencia } = {}) => {
  return new Promise((resolve, reject) => {
    let sql = `SELECT t.id, COALESCE(t.observacoes, cat.nome) AS descricao, t.valor,
                      t.conta_id, t.categoria_id, t.entidade_tipo, t.entidade_id,
                      t.data_vencimento AS vencimento, t.data_competencia AS competencia,
                      t.status AS status_raw, t.batch_id, conta.nome AS conta_nome, cat.nome AS categoria_nome,
                      ${FIN_ENTIDADE_NOME} AS entidade_nome, col.name AS collaborator_name
                 FROM fin_transacoes t
                 LEFT JOIN fin_contas conta ON conta.id = t.conta_id
                 LEFT JOIN fin_categorias cat ON cat.id = t.categoria_id
                 ${FIN_ENTIDADE_JOIN}
                WHERE t.tipo = 'SAIDA'`;
    const p = [];
    if (batch_id) { sql += ' AND t.batch_id = ?'; p.push(batch_id); }
    if (status) { sql += ' AND t.status = ?'; p.push(AP_STATUS_FROM_LEGACY[status] || status); }
    if (competencia) { sql += ' AND t.data_competencia = ?'; p.push(competencia); }
    sql += ' ORDER BY t.data_vencimento ASC, t.id ASC';
    db.all(sql, p, (err, rows) => err ? reject(err) : resolve((rows || []).map(r => ({
      ...r, status: AP_STATUS_TO_LEGACY[r.status_raw] || r.status_raw,
    }))));
  });
});

// Estorno em LOTE — cancela os lançamentos PREVISTO de um batch. Lançamentos
// selados (EFETIVADO/CONCILIADO) NÃO são tocados. motivo_estorno é OBRIGATÓRIO e
// vai para o audit_log (rastreio jurídico/administrativo).
ipcMain.handle('fin-estornar-lote', (event, { batch_id, motivo_estorno } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!batch_id) return reject(new Error('batch_id é obrigatório.'));
    if (!motivo_estorno || !String(motivo_estorno).trim()) {
      return reject(new Error('Motivo do estorno é obrigatório.'));
    }
    if (!getActiveSession()) return reject(new Error('Sessão expirada. Faça login novamente.'));
    const motivo = String(motivo_estorno).trim();

    db.all(
      `SELECT id, status, conta_id FROM fin_transacoes WHERE batch_id = ? AND tipo='SAIDA'`,
      [batch_id], (err, rows) => {
        if (err) return reject(err);
        const alvos = (rows || []).filter(r => r.status === 'PREVISTO').map(r => r.id);
        const selados = (rows || []).filter(r => r.status !== 'PREVISTO').length;
        const contas = [...new Set((rows || []).map(r => r.conta_id))];
        if (alvos.length === 0) {
          return resolve({ batch_id, estornados: 0, selados, message: 'Nenhum lançamento pendente para estornar.' });
        }
        const placeholders = alvos.map(() => '?').join(',');
        db.run(
          `UPDATE fin_transacoes
              SET status='ESTORNADO', observacoes = COALESCE(observacoes || ' | ', '') || ?, updated_at=datetime('now','localtime')
            WHERE id IN (${placeholders})`,
          [`ESTORNO: ${motivo}`, ...alvos], async function (uErr) {
            if (uErr) return reject(uErr);
            await Promise.all(contas.map(cid => recalcularSaldoConta(cid).catch(() => {})));
            // Motivo gravado no audit — 1 registro por lançamento p/ rastreio individual
            alvos.forEach(id => recordAudit('fin_estorno_lote', getActiveSession().id, getActiveSession().name, 'fin_transacoes', id,
              { batch_id, motivo, before: { status: 'PREVISTO' }, after: { status: 'ESTORNADO', motivo } }));
            resolve({ batch_id, estornados: alvos.length, selados, motivo });
          }
        );
      }
    );
  });
});

// Deriva o status de exibição (AR) de uma transação: ATRASADO é sempre calculado
// pela data, nunca persistido — evita status desatualizado quando o vencimento passa.
function finDeriveArStatus(row, hoje) {
  if (row.status_raw === 'ESTORNADO') return 'CANCELADO';
  if (row.status_raw === 'GLOSADO') return 'GLOSADO';
  if (row.status_raw === 'EFETIVADO' || row.status_raw === 'CONCILIADO') return 'PAGO';
  return (row.data_vencimento && row.data_vencimento < hoje) ? 'ATRASADO' : 'PENDENTE';
}

// Dashboard Financeiro (view-only) — dados 100% reais, lidos exclusivamente de
// fin_transacoes. DESPESA = tipo SAIDA (não estornada). RECEITA = tipo ENTRADA (não cancelada).
// Agrupa por mês usando a competência; se ausente, cai no mês do vencimento.
// --- Visão Estratégica da Diretoria: KPIs de período + DRE automatizada ---
// Regime de caixa (mesma convenção de recalcularSaldoConta): só EFETIVADO e
// CONCILIADO contam como dinheiro que realmente entrou/saiu.
ipcMain.handle('fin-get-dashboard-kpis', (event, { dataInicio, dataFim } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    const inicio = dataInicio || '1900-01-01';
    const fim = dataFim || '2999-12-31';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
      return reject(new Error('Período inválido — use datas no formato YYYY-MM-DD.'));
    }
    const hoje = new Date().toISOString().split('T')[0];
    const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));
    const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, rows) => e ? rej(e) : res(rows || [])));

    (async () => {
      const totalRecebido = (await get(
        `SELECT COALESCE(SUM(valor),0) AS v FROM fin_transacoes WHERE tipo='ENTRADA' AND status IN ('EFETIVADO','CONCILIADO') AND data_pagamento BETWEEN ? AND ?`,
        [inicio, fim]
      ))?.v || 0;
      const totalPago = (await get(
        `SELECT COALESCE(SUM(valor),0) AS v FROM fin_transacoes WHERE tipo='SAIDA' AND status IN ('EFETIVADO','CONCILIADO') AND data_pagamento BETWEEN ? AND ?`,
        [inicio, fim]
      ))?.v || 0;
      const previsaoRecebimento = (await get(
        `SELECT COALESCE(SUM(valor),0) AS v FROM fin_transacoes WHERE tipo='ENTRADA' AND status='PREVISTO' AND data_vencimento BETWEEN ? AND ?`,
        [inicio, fim]
      ))?.v || 0;
      const inadimplenciaRow = await get(
        `SELECT COALESCE(SUM(valor),0) AS v, COUNT(*) AS n FROM fin_transacoes WHERE tipo='ENTRADA' AND status='PREVISTO' AND data_vencimento < ?`,
        [hoje]
      );
      const inadimplenciaValor = inadimplenciaRow?.v || 0;
      const inadimplenciaQtd = inadimplenciaRow?.n || 0;

      // Fluxo para o gráfico: por dia se o período for curto (≤31 dias), por mês
      // se for longo — evita um gráfico ilegível de 365 barras.
      const dias = diasEntre(inicio, fim);
      const agrupPorDia = dias <= 31;
      const chaveData = agrupPorDia ? `data_pagamento` : `strftime('%Y-%m', data_pagamento)`;
      const linhas = await all(
        `SELECT ${chaveData} AS chave, tipo, COALESCE(SUM(valor),0) AS total
           FROM fin_transacoes
          WHERE status IN ('EFETIVADO','CONCILIADO') AND data_pagamento BETWEEN ? AND ?
          GROUP BY chave, tipo
          ORDER BY chave ASC`,
        [inicio, fim]
      );
      const porChave = {};
      linhas.forEach(l => {
        if (!l.chave) return;
        if (!porChave[l.chave]) porChave[l.chave] = { label: l.chave, entradas: 0, saidas: 0 };
        if (l.tipo === 'ENTRADA') porChave[l.chave].entradas = l.total;
        else porChave[l.chave].saidas = l.total;
      });
      const fluxo = Object.values(porChave).sort((a, b) => a.label.localeCompare(b.label));

      resolve({
        periodo: { dataInicio: inicio, dataFim: fim },
        totalRecebido, totalPago,
        saldo: totalRecebido - totalPago,
        previsaoRecebimento,
        inadimplenciaValor, inadimplenciaQtd,
        fluxo,
      });
    })().catch(reject);
  });
});

// DRE simplificada — Receita Bruta (recebido) menos Impostos/Deduções (categorias
// de despesa marcadas como imposto/taxa) = Receita Líquida; menos Custos
// Operacionais (demais categorias de despesa) = Lucro/Prejuízo Líquido. Não
// inventa alíquota: se não houver categoria de imposto cadastrada, o valor fica
// zero em vez de estimado.
ipcMain.handle('fin-get-dre', (event, { dataInicio, dataFim } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    const inicio = dataInicio || '1900-01-01';
    const fim = dataFim || '2999-12-31';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
      return reject(new Error('Período inválido — use datas no formato YYYY-MM-DD.'));
    }
    const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));
    const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, rows) => e ? rej(e) : res(rows || [])));
    const IMPOSTO_REGEX = '%imposto%';
    const IMPOSTO_REGEX2 = '%taxa%';

    (async () => {
      const receitaBruta = (await get(
        `SELECT COALESCE(SUM(valor),0) AS v FROM fin_transacoes WHERE tipo='ENTRADA' AND status IN ('EFETIVADO','CONCILIADO') AND data_pagamento BETWEEN ? AND ?`,
        [inicio, fim]
      ))?.v || 0;

      const impostos = (await get(
        `SELECT COALESCE(SUM(t.valor),0) AS v
           FROM fin_transacoes t JOIN fin_categorias cat ON cat.id = t.categoria_id
          WHERE t.tipo='SAIDA' AND t.status IN ('EFETIVADO','CONCILIADO') AND t.data_pagamento BETWEEN ? AND ?
            AND (LOWER(cat.nome) LIKE ? OR LOWER(cat.nome) LIKE ?)`,
        [inicio, fim, IMPOSTO_REGEX, IMPOSTO_REGEX2]
      ))?.v || 0;

      const custosPorCategoria = await all(
        `SELECT COALESCE(cat.nome, 'Sem categoria') AS categoria, COALESCE(SUM(t.valor),0) AS valor
           FROM fin_transacoes t LEFT JOIN fin_categorias cat ON cat.id = t.categoria_id
          WHERE t.tipo='SAIDA' AND t.status IN ('EFETIVADO','CONCILIADO') AND t.data_pagamento BETWEEN ? AND ?
            AND NOT (cat.nome IS NOT NULL AND (LOWER(cat.nome) LIKE ? OR LOWER(cat.nome) LIKE ?))
          GROUP BY categoria
          ORDER BY valor DESC`,
        [inicio, fim, IMPOSTO_REGEX, IMPOSTO_REGEX2]
      );

      const receitaLiquida = receitaBruta - impostos;
      const custosOperacionaisTotal = custosPorCategoria.reduce((s, c) => s + (c.valor || 0), 0);
      const lucroLiquido = receitaLiquida - custosOperacionaisTotal;

      resolve({
        periodo: { dataInicio: inicio, dataFim: fim },
        receitaBruta, impostos, receitaLiquida,
        custosPorCategoria, custosOperacionaisTotal,
        lucroLiquido,
      });
    })().catch(reject);
  });
});

ipcMain.handle('fin-get-dashboard', (event, { ano } = {}) => {
  return new Promise((resolve, reject) => {
    const year = String(ano || new Date().getFullYear());
    const hoje = new Date().toISOString().split('T')[0];
    const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, rows) => e ? rej(e) : res(rows || [])));

    (async () => {
      try {
        // Chave de mês: competência 'YYYY-MM' ou, na falta, o vencimento
        const despRows = await all(
          `SELECT substr(COALESCE(data_competencia, substr(data_vencimento,1,7)),6,2) AS mes, SUM(valor) AS total
             FROM fin_transacoes
            WHERE tipo='SAIDA' AND status != 'ESTORNADO'
              AND substr(COALESCE(data_competencia, substr(data_vencimento,1,7)),1,4) = ?
            GROUP BY mes`, [year]);
        const recRows = await all(
          `SELECT substr(COALESCE(data_competencia, substr(data_vencimento,1,7)),6,2) AS mes, SUM(valor) AS esperado
             FROM fin_transacoes
            WHERE tipo='ENTRADA' AND status != 'ESTORNADO'
              AND substr(COALESCE(data_competencia, substr(data_vencimento,1,7)),1,4) = ?
            GROUP BY mes`, [year]);

        const despesaMes = Array(12).fill(0);
        despRows.forEach(r => { const i = parseInt(r.mes, 10) - 1; if (i >= 0 && i < 12) despesaMes[i] = r.total || 0; });
        const receitaMes = Array(12).fill(0);
        recRows.forEach(r => { const i = parseInt(r.mes, 10) - 1; if (i >= 0 && i < 12) receitaMes[i] = r.esperado || 0; });

        const mensal = MESES.map((label, i) => ({ label, receita: receitaMes[i], despesa: despesaMes[i] }));
        const receita = receitaMes.reduce((s, v) => s + v, 0);
        const despesa = despesaMes.reduce((s, v) => s + v, 0);
        const resultado = receita - despesa;

        let acc = 0;
        const caixa = mensal.map(m => { acc += (m.receita - m.despesa); return { label: m.label, value: Math.round(acc * 100) / 100 }; });

        // Distribuição real do Contas a Receber por status (donut) + inadimplência/glosa
        const arRows = await all(
          `SELECT valor, status AS status_raw, data_vencimento FROM fin_transacoes WHERE tipo='ENTRADA' AND status != 'ESTORNADO'`);
        const arStatus = {};
        arRows.forEach(r => {
          const st = finDeriveArStatus(r, hoje);
          if (!arStatus[st]) arStatus[st] = { status: st, qtd: 0, val: 0 };
          arStatus[st].qtd++; arStatus[st].val += (r.valor || 0);
        });
        const arList = Object.values(arStatus);
        const totalAR = arList.reduce((s, r) => s + (r.val || 0), 0);
        const valOf = st => arList.filter(r => st.includes(r.status)).reduce((s, r) => s + (r.val || 0), 0);
        const inadimplenciaPct = totalAR > 0 ? (valOf(['ATRASADO']) / totalAR) * 100 : 0;
        const glosaPct = totalAR > 0 ? (valOf(['GLOSADO']) / totalAR) * 100 : 0;

        const glosas = arList.map(r => ({ status: r.status, qtd: r.qtd }));
        // "Composição do AR": participação (%) de cada status pendente/atrasado/glosado
        const inadimplencia = ['PENDENTE', 'ATRASADO', 'GLOSADO']
          .map(st => ({ convenio: st, pct: totalAR > 0 ? (valOf([st]) / totalAR) * 100 : 0 }))
          .filter(x => x.pct > 0);

        resolve({ kpis: { receita, despesa, resultado, inadimplenciaPct, glosaPct }, mensal, caixa, glosas, inadimplencia });
      } catch (e) { reject(e); }
    })();
  });
});

// Convênios ativos (com a diária global) p/ o select de Nova Internação
ipcMain.handle('fin-list-convenios', () => {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT id, nome, ans, valor_diaria_global, data_reajuste_anual, status
         FROM fin_convenios WHERE status = 'Ativo' ORDER BY nome ASC`,
      [], (err, rows) => err ? reject(err) : resolve(rows || [])
    );
  });
});

// Nova Internação — gatilho financeiro. Persiste, numa transação:
//   1) Paciente (patients)
//   2) Responsável Financeiro (fin_responsaveis) — obrigatório no PARTICULAR
//   3) Contrato de internação (fin_contratos_internacao)
// PARTICULAR: valor_base = mensalidade informada. CONVENIO: valor_base = diária
// global do convênio (buscada no servidor, não confia no valor da tela).
ipcMain.handle('create-internacao', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const { patient, modalidade, convenio_id, valor_mensalidade, dia_vencimento, responsavel } = data;
    if (!patient || !patient.name || !String(patient.name).trim()) return reject(new Error('Nome do paciente é obrigatório.'));
    if (modalidade !== 'PARTICULAR' && modalidade !== 'CONVENIO') return reject(new Error('Modalidade inválida.'));

    // Validação de KYC do responsável (obrigatório no particular)
    if (modalidade === 'PARTICULAR') {
      const req = ['nome', 'cpf', 'email', 'celular', 'cep', 'logradouro', 'numero', 'bairro', 'cidade', 'estado'];
      const faltando = req.filter(k => !responsavel || !String(responsavel[k] || '').trim());
      if (faltando.length) return reject(new Error(`Responsável Financeiro: campos obrigatórios ausentes (${faltando.join(', ')}).`));
    }

    const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
    const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));

    (async () => {
      await run('BEGIN');
      try {
        // 1) Paciente
        const today = new Date().toISOString().split('T')[0];
        const pRes = await run(
          `INSERT INTO patients (name, date, status, birth_date, sex, cpf, modality)
           VALUES (?, ?, 'Internado', ?, ?, ?, ?)`,
          [String(patient.name).trim(), today, patient.birth_date || null, patient.sex || null,
           patient.cpf || null, modalidade === 'CONVENIO' ? 'Plano de Saúde' : 'Particular']
        );
        const patientId = pRes.lastID;

        // 2) Responsável Financeiro (só particular)
        let responsavelId = null;
        if (modalidade === 'PARTICULAR') {
          const r = responsavel;
          const rRes = await run(
            `INSERT INTO fin_responsaveis (nome, cpf, email, celular, cep, logradouro, numero, bairro, cidade, estado)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [r.nome.trim(), r.cpf.trim(), r.email.trim(), r.celular.trim(), r.cep.trim(),
             r.logradouro.trim(), r.numero.trim(), r.bairro.trim(), r.cidade.trim(), r.estado.trim()]
          );
          responsavelId = rRes.lastID;
        }

        // 3) valor_base conforme a modalidade
        let valorBase = 0;
        let convId = null;
        if (modalidade === 'PARTICULAR') {
          valorBase = parseMoney(valor_mensalidade);
          if (valorBase <= 0) throw new Error('Valor da mensalidade é obrigatório no particular.');
        } else {
          if (!convenio_id) throw new Error('Selecione o convênio.');
          const conv = await get('SELECT valor_diaria_global FROM fin_convenios WHERE id = ?', [convenio_id]);
          if (!conv) throw new Error('Convênio não encontrado.');
          valorBase = conv.valor_diaria_global || 0;
          convId = convenio_id;
        }

        // 4) Contrato de internação
        const cRes = await run(
          `INSERT INTO fin_contratos_internacao
             (admission_id, patient_id, responsavel_financeiro_id, modalidade, convenio_id, valor_base, dia_vencimento, status)
           VALUES (NULL, ?, ?, ?, ?, ?, ?, 'Ativo')`,
          [patientId, responsavelId, modalidade, convId, valorBase, dia_vencimento || null]
        );

        await run('COMMIT');
        if (getActiveSession()) recordAudit('internacao_create', getActiveSession().id, getActiveSession().name, 'fin_contratos_internacao', cRes.lastID, { patientId, modalidade, valorBase });
        resolve({ success: true, patientId, responsavelId, contratoId: cRes.lastID });
      } catch (e) {
        await run('ROLLBACK').catch(() => {});
        reject(e);
      }
    })();
  });
});

// Nova Admissão (Stepper de 5 etapas) — gatilho único de commit. Todo o rascunho
// (paciente + responsável legal + faturamento + tipo de internação + pacote
// assinado) vive no cliente; só grava no banco aqui, numa única transação, ao
// concluir a Etapa 5 com o PDF assinado anexado — nenhum registro "órfão" fica
// no banco se o usuário abandonar o wizard no meio do caminho.
ipcMain.handle('create-admissao-completa', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const { patient, modalidade, convenio_id, valor_mensalidade, dia_vencimento, tipo_internacao, responsavel, pacote, leito_id } = data;
    if (!patient || !patient.name || !String(patient.name).trim()) return reject(new Error('Nome do paciente é obrigatório.'));
    if (modalidade !== 'PARTICULAR' && modalidade !== 'CONVENIO') return reject(new Error('Modalidade inválida.'));
    if (tipo_internacao !== 'VOLUNTARIA' && tipo_internacao !== 'INVOLUNTARIA') return reject(new Error('Tipo de internação inválido.'));
    if (!leito_id) return reject(new Error('Designação de Leito é obrigatória.'));

    // Responsável Legal — sempre obrigatório (essencial p/ internação involuntária).
    const legalReq = ['resp_name', 'resp_cpf', 'resp_parentesco', 'resp_phone'];
    const legalFaltando = legalReq.filter(k => !patient || !String(patient[k] || '').trim());
    if (legalFaltando.length) return reject(new Error(`Responsável Legal: campos obrigatórios ausentes (${legalFaltando.join(', ')}).`));

    // Validação de KYC do responsável financeiro (obrigatório no particular)
    if (modalidade === 'PARTICULAR') {
      const req = ['nome', 'cpf', 'email', 'celular', 'cep', 'logradouro', 'numero', 'bairro', 'cidade', 'estado'];
      const faltando = req.filter(k => !responsavel || !String(responsavel[k] || '').trim());
      if (faltando.length) return reject(new Error(`Responsável Financeiro: campos obrigatórios ausentes (${faltando.join(', ')}).`));
    }

    if (!pacote || !pacote.arquivo_url || !pacote.arquivo_tipo) {
      return reject(new Error('Pacote de admissão assinado é obrigatório para concluir a admissão.'));
    }

    const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
    const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));

    (async () => {
      await run('BEGIN');
      try {
        // 1) Paciente — já nasce Internado (gatilho é o próprio commit da admissão)
        const today = new Date().toISOString().split('T')[0];
        const pRes = await run(
          `INSERT INTO patients (name, date, status, birth_date, sex, cpf, modality,
             resp_name, resp_cpf, resp_rg, resp_phone, resp_parentesco)
           VALUES (?, ?, 'Internado', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [String(patient.name).trim(), today, patient.birth_date || null, patient.sex || null,
           patient.cpf || null, modalidade === 'CONVENIO' ? 'Plano de Saúde' : 'Particular',
           patient.resp_name.trim(), patient.resp_cpf.trim(), patient.resp_rg || null,
           patient.resp_phone.trim(), patient.resp_parentesco.trim()]
        );
        const patientId = pRes.lastID;

        // 2) Responsável Financeiro (só particular)
        let responsavelId = null;
        if (modalidade === 'PARTICULAR') {
          const r = responsavel;
          const rRes = await run(
            `INSERT INTO fin_responsaveis (nome, cpf, email, celular, cep, logradouro, numero, bairro, cidade, estado)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [r.nome.trim(), r.cpf.trim(), r.email.trim(), r.celular.trim(), r.cep.trim(),
             r.logradouro.trim(), r.numero.trim(), r.bairro.trim(), r.cidade.trim(), r.estado.trim()]
          );
          responsavelId = rRes.lastID;
        }

        // 3) valor_base conforme a modalidade
        let valorBase = 0;
        let convId = null;
        if (modalidade === 'PARTICULAR') {
          valorBase = parseMoney(valor_mensalidade);
          if (valorBase <= 0) throw new Error('Valor da mensalidade é obrigatório no particular.');
        } else {
          if (!convenio_id) throw new Error('Selecione o convênio.');
          const conv = await get('SELECT valor_diaria_global FROM fin_convenios WHERE id = ?', [convenio_id]);
          if (!conv) throw new Error('Convênio não encontrado.');
          valorBase = conv.valor_diaria_global || 0;
          convId = convenio_id;
        }

        // 4) Contrato de internação
        const cRes = await run(
          `INSERT INTO fin_contratos_internacao
             (admission_id, patient_id, responsavel_financeiro_id, modalidade, convenio_id, valor_base, dia_vencimento, tipo_internacao, status)
           VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, 'Ativo')`,
          [patientId, responsavelId, modalidade, convId, valorBase, dia_vencimento || null, tipo_internacao]
        );

        // 5) Automação Financeira — primeira parcela em Contas a Receber (só Particular;
        // Convênio fatura pelo portal da operadora, fora deste sistema).
        let transacaoId = null;
        if (modalidade === 'PARTICULAR') {
          const contaId = await finGetContaPadraoId();
          if (!contaId) throw new Error('Nenhuma conta bancária cadastrada — configure o Financeiro antes de admitir pacientes particulares.');
          const categoriaId = await finGetCategoriaId(FIN_CATEGORIA_AR_MANUAL);
          const diaVenc = Number(dia_vencimento) || 5;
          const now = new Date();
          let vencAno = now.getFullYear(), vencMes = now.getMonth(); // 0-based
          if (now.getDate() >= diaVenc) { vencMes += 1; if (vencMes > 11) { vencMes = 0; vencAno += 1; } }
          const dataVencimento = `${vencAno}-${String(vencMes + 1).padStart(2, '0')}-${String(diaVenc).padStart(2, '0')}`;
          const dataCompetencia = `${vencAno}-${String(vencMes + 1).padStart(2, '0')}`;
          const tRes = await run(
            `INSERT INTO fin_transacoes (conta_id, categoria_id, entidade_tipo, entidade_id, tipo, valor, data_competencia, data_vencimento, status, origem, observacoes)
             VALUES (?, ?, 'PACIENTE', ?, 'ENTRADA', ?, ?, ?, 'PREVISTO', 'contrato', ?)`,
            [contaId, categoriaId, patientId, valorBase, dataCompetencia, dataVencimento, `Mensalidade Internação — ${String(patient.name).trim()}`]
          );
          transacaoId = tRes.lastID;
        }

        // 6) Designação de Leito — só ocupa se estiver LIVRE; caso contrário a admissão
        // inteira sofre ROLLBACK (não gera paciente internado sem cama).
        const leito = await get('SELECT status FROM beds WHERE id = ?', [leito_id]);
        if (!leito || leito.status !== 'LIVRE') throw new Error('Leito indisponível — selecione outro.');
        await run(`UPDATE beds SET patient_id = ?, status = 'OCUPADO' WHERE id = ?`, [patientId, leito_id]);

        // 7) Pacote assinado — anexado à ficha do paciente
        const docRes = await run(
          `INSERT INTO patient_documents (patient_id, type, created_at, data) VALUES (?, 'pacote_admissao_assinado', ?, ?)`,
          [patientId, new Date().toISOString(), pacote.arquivo_url]
        );

        // 8) Espelho no Arquivo Permanente (sys_dossie_documentos)
        const session = getActiveSession();
        await run(
          `INSERT INTO sys_dossie_documentos
            (origem, setor_alvo, colaborador_id, nome_documento, arquivo_nome, arquivo_tipo, arquivo_url, data_validade, usuario_id, usuario_nome)
           VALUES ('OPERACIONAL', 'ADMINISTRATIVO', NULL, ?, ?, ?, ?, NULL, ?, ?)`,
          [`Pacote de Admissão — ${String(patient.name).trim()}`, pacote.arquivo_nome || 'pacote-admissao.pdf',
           pacote.arquivo_tipo, pacote.arquivo_url, session ? session.id : null, session ? session.name : null]
        );

        await run('COMMIT');
        if (session) recordAudit('admissao_completa_create', session.id, session.name, 'patients', patientId, { modalidade, tipo_internacao, valorBase, leitoId: leito_id });
        resolve({ success: true, patientId, responsavelId, contratoId: cRes.lastID, documentoId: docRes.lastID, transacaoId, leitoId: leito_id });
      } catch (e) {
        await run('ROLLBACK').catch(() => {});
        reject(e);
      }
    })();
  });
});

// Contas a Pagar — novo lançamento manual (despesa avulsa), padrão Nibo: conta
// bancária + categoria + entidade (opcional) são explícitos, vindos da tela.
ipcMain.handle('fin-create-lancamento', async (event, data = {}) => {
  const rbacErr = checkModuleAccess('FINANCEIRO');
  if (rbacErr) throw new Error(rbacErr);
  const descricao = String(data.descricao || '').trim();
  const valor = parseMoney(data.valor);
  if (!descricao) throw new Error('Descrição é obrigatória.');
  if (valor <= 0) throw new Error('Valor deve ser maior que zero.');
  if (!data.conta_id) throw new Error('Conta bancária é obrigatória.');
  const categoriaId = data.categoria_id || await finGetCategoriaId(FIN_CATEGORIA_AP_MANUAL);
  const entidadeTipo = ['PACIENTE', 'COLABORADOR', 'FORNECEDOR', 'SOCIO'].includes(data.entidade_tipo) ? data.entidade_tipo : null;
  return new Promise((resolve, reject) => {
    db.run(
      `INSERT INTO fin_transacoes
         (conta_id, categoria_id, entidade_tipo, entidade_id, tipo, valor, data_vencimento, data_competencia, status, origem, observacoes, created_by)
       VALUES (?, ?, ?, ?, 'SAIDA', ?, ?, ?, 'PREVISTO', 'manual', ?, ?)`,
      [data.conta_id, categoriaId, entidadeTipo, entidadeTipo ? (data.entidade_id || null) : null,
       valor, data.vencimento || null, data.competencia || null, descricao, getActiveSession()?.id || null],
      function (err) {
        if (err) return reject(err);
        if (getActiveSession()) recordAudit('fin_lancamento_create', getActiveSession().id, getActiveSession().name, 'fin_transacoes', this.lastID, { descricao, valor });
        resolve({ success: true, id: this.lastID });
      }
    );
  });
});

// Contas a Receber — listagem
ipcMain.handle('fin-list-ar', (event, { status } = {}) => {
  return new Promise((resolve, reject) => {
    const hoje = new Date().toISOString().split('T')[0];
    let sql = `SELECT t.id, COALESCE(t.observacoes, cat.nome) AS descricao, t.data_competencia AS competencia,
                      t.conta_id, t.categoria_id, t.entidade_tipo, t.entidade_id,
                      t.valor AS valor_esperado, t.status AS status_raw, t.data_vencimento, t.data_pagamento,
                      conta.nome AS conta_nome, cat.nome AS categoria_nome,
                      ${FIN_ENTIDADE_NOME} AS entidade_nome, pac.name AS patient_name, c.modalidade
                 FROM fin_transacoes t
                 LEFT JOIN fin_contas conta ON conta.id = t.conta_id
                 LEFT JOIN fin_contratos_internacao c ON c.patient_id = t.entidade_id AND t.entidade_tipo = 'PACIENTE'
                 LEFT JOIN fin_categorias cat ON cat.id = t.categoria_id
                 ${FIN_ENTIDADE_JOIN}
                WHERE t.tipo = 'ENTRADA'`;
    db.all(sql, [], (err, rows) => {
      if (err) return reject(err);
      let out = (rows || []).map(r => ({
        ...r,
        status: finDeriveArStatus(r, hoje),
        valor_recebido: (r.status_raw === 'EFETIVADO' || r.status_raw === 'CONCILIADO') ? r.valor_esperado : 0,
      }));
      if (status) out = out.filter(r => r.status === status);
      out.sort((a, b) => (a.data_vencimento || '').localeCompare(b.data_vencimento || '') || a.id - b.id);
      resolve(out);
    });
  });
});

// Contas a Receber — nova cobrança manual (opcionalmente atrelada a um contrato).
// Registra e controla a ENTRADA do dinheiro — não emite fatura/nota; o faturamento
// junto ao convênio acontece no portal da operadora, fora deste sistema.
ipcMain.handle('fin-create-recebimento', async (event, data = {}) => {
  const rbacErr = checkModuleAccess('FINANCEIRO');
  if (rbacErr) throw new Error(rbacErr);
  const descricao = String(data.descricao || '').trim();
  const valor = parseMoney(data.valor_esperado);
  if (!descricao) throw new Error('Descrição é obrigatória.');
  if (valor <= 0) throw new Error('Valor esperado deve ser maior que zero.');
  if (!data.conta_id) throw new Error('Conta bancária é obrigatória.');
  const categoriaId = data.categoria_id || await finGetCategoriaId(FIN_CATEGORIA_AR_MANUAL);
  let entidadeTipo = ['PACIENTE', 'COLABORADOR', 'FORNECEDOR', 'SOCIO'].includes(data.entidade_tipo) ? data.entidade_tipo : null;
  let entidadeId = entidadeTipo ? (data.entidade_id || null) : null;
  // Cobrança nascida de um contrato de internação: entidade é sempre o paciente do contrato
  if (data.contrato_id) {
    const patientId = await new Promise((res, rej) => db.get('SELECT patient_id FROM fin_contratos_internacao WHERE id = ?', [data.contrato_id], (e, r) => e ? rej(e) : res(r ? r.patient_id : null)));
    if (patientId) { entidadeTipo = 'PACIENTE'; entidadeId = patientId; }
  }
  return new Promise((resolve, reject) => {
    db.run(
      `INSERT INTO fin_transacoes (conta_id, categoria_id, entidade_tipo, entidade_id, tipo, valor, data_competencia, data_vencimento, status, origem, observacoes)
       VALUES (?, ?, ?, ?, 'ENTRADA', ?, ?, ?, 'PREVISTO', 'manual', ?)`,
      [data.conta_id, categoriaId, entidadeTipo, entidadeId, valor, data.competencia || null, data.data_vencimento || null, descricao],
      function (err) {
        if (err) return reject(err);
        if (getActiveSession()) recordAudit('fin_recebimento_create', getActiveSession().id, getActiveSession().name, 'fin_transacoes', this.lastID, { descricao, valor });
        resolve({ success: true, id: this.lastID });
      }
    );
  });
});

// Contas a Receber — registrar pagamento (baixa). Só afeta cobranças PREVISTO (PENDENTE/ATRASADO).
ipcMain.handle('fin-receber-pagamento', (event, { id, data_pagamento } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!id) return reject(new Error('Cobrança inválida.'));
    const data = data_pagamento || new Date().toISOString().split('T')[0];
    db.get('SELECT conta_id, status FROM fin_transacoes WHERE id = ? AND tipo = \'ENTRADA\'', [id], (gErr, row) => {
      if (gErr) return reject(gErr);
      if (!row || row.status !== 'PREVISTO') return reject(new Error('Cobrança não está pendente (já paga/cancelada?).'));
      db.run(
        `UPDATE fin_transacoes SET status='EFETIVADO', data_pagamento=?, updated_at=datetime('now','localtime') WHERE id=?`,
        [data, id],
        async function (err) {
          if (err) return reject(err);
          await recalcularSaldoConta(row.conta_id).catch(() => {});
          if (getActiveSession()) recordAudit('fin_recebimento_pago', getActiveSession().id, getActiveSession().name, 'fin_transacoes', id, { data_pagamento: data });
          resolve({ success: true });
        }
      );
    });
  });
});

// Ponto — gravação em lote (grid do mês). Upsert por (colaborador, dia).
ipcMain.handle('save-time-records-bulk', (event, { collaborator_id, records } = {}) => {
  return new Promise((resolve, reject) => {
    if (!collaborator_id || !Array.isArray(records)) return reject(new Error('Dados inválidos.'));
    const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
    (async () => {
      try {
        let saved = 0;
        for (const r of records) {
          if (!r.date) continue;
          await run(
            `INSERT INTO time_records (collaborator_id, date, entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night, total_hours, status, notes, record_type, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(collaborator_id, date) DO UPDATE SET
               entry_morning=excluded.entry_morning, exit_morning=excluded.exit_morning,
               entry_afternoon=excluded.entry_afternoon, exit_afternoon=excluded.exit_afternoon,
               entry_night=excluded.entry_night, exit_night=excluded.exit_night,
               total_hours=excluded.total_hours, status=excluded.status,
               notes=excluded.notes, record_type=excluded.record_type, updated_at=datetime('now')
             WHERE time_records.archived = 0`,
            [collaborator_id, r.date, r.entry_morning || null, r.exit_morning || null, r.entry_afternoon || null,
             r.exit_afternoon || null, r.entry_night || null, r.exit_night || null, r.total_hours || null,
             r.status || 'Pendente', r.notes || null, r.record_type || 'TRABALHO']
          );
          saved++;
        }
        if (getActiveSession()) recordAudit('ponto_bulk_save', getActiveSession().id, getActiveSession().name, 'time_records', collaborator_id, { count: saved });
        resolve({ success: true, saved });
      } catch (e) { reject(e); }
    })();
  });
});

// Ponto — Férias: bulk insert de todos os dias do mês vigente como FERIAS.
ipcMain.handle('register-ferias-month', (event, { collaborator_id, month, year } = {}) => {
  return new Promise((resolve, reject) => {
    if (!collaborator_id || !month || !year) return reject(new Error('Colaborador, mês e ano são obrigatórios.'));
    const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
    const dias = new Date(year, month, 0).getDate(); // nº de dias do mês
    (async () => {
      try {
        for (let d = 1; d <= dias; d++) {
          const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          await run(
            `INSERT INTO time_records (collaborator_id, date, status, record_type, updated_at)
             VALUES (?, ?, 'Férias', 'FERIAS', datetime('now'))
             ON CONFLICT(collaborator_id, date) DO UPDATE SET status='Férias', record_type='FERIAS', updated_at=datetime('now')`,
            [collaborator_id, date]
          );
        }
        if (getActiveSession()) recordAudit('ponto_ferias_month', getActiveSession().id, getActiveSession().name, 'time_records', collaborator_id, { month, year, dias });
        resolve({ success: true, dias });
      } catch (e) { reject(e); }
    })();
  });
});

// Ponto — Fechar mês: sela (archived=1) todos os registros do colaborador no mês,
// impedindo novas edições (o UPSERT do grid só altera archived=0). Os registros
// selados somem da tela do RH e passam a viver no Arquivo Morto.
ipcMain.handle('close-month-ponto', (event, { collaborator_id, month, year } = {}) => {
  return new Promise((resolve, reject) => {
    if (!collaborator_id || !month || !year) return reject(new Error('Colaborador, mês e ano são obrigatórios.'));
    const mm = String(month).padStart(2, '0');
    db.run(
      `UPDATE time_records SET archived = 1, status = 'Fechado', updated_at = datetime('now')
        WHERE collaborator_id = ? AND strftime('%m', date) = ? AND strftime('%Y', date) = ?`,
      [collaborator_id, mm, String(year)],
      function (err) {
        if (err) return reject(err);
        if (getActiveSession()) recordAudit('ponto_close_month', getActiveSession().id, getActiveSession().name, 'time_records', collaborator_id, { month, year, afetados: this.changes });
        resolve({ success: true, afetados: this.changes });
      }
    );
  });
});

// ════════════════════════════════════════════════════════════════════════
// ERP FINANCEIRO — Motor Transacional (fin_contas / fin_categorias /
// fin_fornecedores / fin_socios / fin_transacoes)
// ════════════════════════════════════════════════════════════════════════

// Recalcula saldo_atual de UMA conta a partir do livro razão — nunca aceita
// escrita direta no saldo. Soma apenas EFETIVADO/CONCILIADO (PREVISTO e
// ESTORNADO não movem caixa).
function recalcularSaldoConta(contaId) {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT c.saldo_inicial,
              COALESCE(SUM(CASE WHEN t.tipo='ENTRADA' THEN t.valor WHEN t.tipo='SAIDA' THEN -t.valor ELSE 0 END), 0) AS mov
         FROM fin_contas c
         LEFT JOIN fin_transacoes t ON t.conta_id = c.id AND t.status IN ('EFETIVADO','CONCILIADO')
        WHERE c.id = ?
        GROUP BY c.id`,
      [contaId],
      (err, row) => {
        if (err) return reject(err);
        const saldo = (row?.saldo_inicial || 0) + (row?.mov || 0);
        db.run('UPDATE fin_contas SET saldo_atual = ? WHERE id = ?', [saldo, contaId], (e2) => e2 ? reject(e2) : resolve(saldo));
      }
    );
  });
}

// --- Contas (bancos / caixinhas) ---
ipcMain.handle('fin-list-contas', () => new Promise((resolve, reject) => {
  db.all('SELECT * FROM fin_contas ORDER BY nome ASC', [], (err, rows) => err ? reject(err) : resolve(rows || []));
}));

ipcMain.handle('fin-create-conta', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    const nome = String(data.nome || '').trim();
    if (!nome) return reject(new Error('Nome da conta é obrigatório.'));
    if (!['BANCO', 'CAIXINHA_FISICO'].includes(data.tipo)) return reject(new Error('Tipo de conta inválido.'));
    const saldoInicial = parseMoney(data.saldo_inicial);
    db.run(
      `INSERT INTO fin_contas (nome, tipo, saldo_inicial, saldo_atual, status) VALUES (?, ?, ?, ?, 'Ativo')`,
      [nome, data.tipo, saldoInicial, saldoInicial],
      function (err) {
        if (err) return reject(err);
        if (getActiveSession()) recordAudit('fin_conta_create', getActiveSession().id, getActiveSession().name, 'fin_contas', this.lastID, { nome, tipo: data.tipo });
        resolve({ success: true, id: this.lastID });
      }
    );
  });
});

ipcMain.handle('fin-update-conta', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!data.id) return reject(new Error('Conta inválida.'));
    const nome = String(data.nome || '').trim();
    if (!nome) return reject(new Error('Nome da conta é obrigatório.'));
    db.get('SELECT nome, tipo, status FROM fin_contas WHERE id = ?', [data.id], (gErr, before) => {
      if (gErr) return reject(gErr);
      // saldo_atual NUNCA é editável aqui — só via recalcularSaldoConta
      db.run(
        `UPDATE fin_contas SET nome=?, tipo=?, status=? WHERE id=?`,
        [nome, data.tipo, data.status || 'Ativo', data.id],
        function (err) {
          if (err) return reject(err);
          if (getActiveSession()) recordAudit('fin_conta_update', getActiveSession().id, getActiveSession().name, 'fin_contas', data.id,
            { nome, before, after: { nome, tipo: data.tipo, status: data.status || 'Ativo' } });
          resolve({ success: true });
        }
      );
    });
  });
});

// --- Plano de Contas (categorias) ---
ipcMain.handle('fin-list-categorias', () => new Promise((resolve, reject) => {
  db.all('SELECT * FROM fin_categorias ORDER BY tipo ASC, nome ASC', [], (err, rows) => err ? reject(err) : resolve(rows || []));
}));

ipcMain.handle('fin-create-categoria', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    const nome = String(data.nome || '').trim();
    if (!nome) return reject(new Error('Nome da categoria é obrigatório.'));
    if (!['RECEITA', 'DESPESA'].includes(data.tipo)) return reject(new Error('Tipo de categoria inválido.'));
    db.run(
      `INSERT INTO fin_categorias (nome, tipo, centro_custo, status) VALUES (?, ?, ?, 'Ativo')`,
      [nome, data.tipo, data.centro_custo || null],
      function (err) {
        if (err) return reject(err);
        if (getActiveSession()) recordAudit('fin_categoria_create', getActiveSession().id, getActiveSession().name, 'fin_categorias', this.lastID, { nome, tipo: data.tipo });
        resolve({ success: true, id: this.lastID });
      }
    );
  });
});

ipcMain.handle('fin-update-categoria', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!data.id) return reject(new Error('Categoria inválida.'));
    const nome = String(data.nome || '').trim();
    if (!nome) return reject(new Error('Nome da categoria é obrigatório.'));
    db.get('SELECT nome, tipo, centro_custo, status FROM fin_categorias WHERE id = ?', [data.id], (gErr, before) => {
      if (gErr) return reject(gErr);
      db.run(
        `UPDATE fin_categorias SET nome=?, tipo=?, centro_custo=?, status=? WHERE id=?`,
        [nome, data.tipo, data.centro_custo || null, data.status || 'Ativo', data.id],
        function (err) {
          if (err) return reject(err);
          if (getActiveSession()) recordAudit('fin_categoria_update', getActiveSession().id, getActiveSession().name, 'fin_categorias', data.id,
            { nome, before, after: { nome, tipo: data.tipo, centro_custo: data.centro_custo || null, status: data.status || 'Ativo' } });
          resolve({ success: true });
        }
      );
    });
  });
});

// --- Contatos: Fornecedores ---
const CONTATO_FIELDS = ['nome', 'documento', 'tipo_documento', 'email', 'telefone',
  'bank_code', 'agency', 'account_number', 'account_type', 'pix_key',
  'cep', 'logradouro', 'numero', 'bairro', 'cidade', 'estado'];

function upsertContato(table, data, isUpdate) {
  return new Promise((resolve, reject) => {
    const nome = String(data.nome || '').trim();
    if (!nome) return reject(new Error('Nome é obrigatório.'));
    const vals = CONTATO_FIELDS.map(f => data[f] ?? null);
    if (isUpdate) {
      if (!data.id) return reject(new Error('Registro inválido.'));
      const setSql = CONTATO_FIELDS.map(f => `${f}=?`).join(', ');
      db.run(`UPDATE ${table} SET ${setSql}, status=? WHERE id=?`,
        [...vals, data.status || 'Ativo', data.id],
        function (err) { err ? reject(err) : resolve({ success: true }); });
    } else {
      const cols = CONTATO_FIELDS.join(', ');
      const ph = CONTATO_FIELDS.map(() => '?').join(', ');
      db.run(`INSERT INTO ${table} (${cols}, status) VALUES (${ph}, 'Ativo')`,
        vals,
        function (err) { err ? reject(err) : resolve({ success: true, id: this.lastID }); });
    }
  });
}

ipcMain.handle('fin-list-fornecedores', () => new Promise((resolve, reject) => {
  db.all('SELECT * FROM fin_fornecedores ORDER BY nome ASC', [], (err, rows) => err ? reject(err) : resolve(rows || []));
}));
ipcMain.handle('fin-create-fornecedor', async (event, data = {}) => {
  const rbacErr = checkModuleAccess('FINANCEIRO');
  if (rbacErr) throw new Error(rbacErr);
  const res = await upsertContato('fin_fornecedores', data, false);
  if (getActiveSession()) recordAudit('fin_fornecedor_create', getActiveSession().id, getActiveSession().name, 'fin_fornecedores', res.id, { nome: data.nome });
  return res;
});
ipcMain.handle('fin-update-fornecedor', async (event, data = {}) => {
  const rbacErr = checkModuleAccess('FINANCEIRO');
  if (rbacErr) throw new Error(rbacErr);
  const res = await upsertContato('fin_fornecedores', data, true);
  if (getActiveSession()) recordAudit('fin_fornecedor_update', getActiveSession().id, getActiveSession().name, 'fin_fornecedores', data.id, { nome: data.nome });
  return res;
});

// --- Contatos: Sócios ---
ipcMain.handle('fin-list-socios', () => new Promise((resolve, reject) => {
  db.all('SELECT * FROM fin_socios ORDER BY nome ASC', [], (err, rows) => err ? reject(err) : resolve(rows || []));
}));
ipcMain.handle('fin-create-socio', async (event, data = {}) => {
  const rbacErr = checkModuleAccess('FINANCEIRO');
  if (rbacErr) throw new Error(rbacErr);
  const res = await upsertContato('fin_socios', { ...data }, false);
  if (res.id && data.participacao_pct != null) {
    await new Promise((res2, rej2) => db.run('UPDATE fin_socios SET participacao_pct=? WHERE id=?', [parseMoney(data.participacao_pct), res.id], e => e ? rej2(e) : res2()));
  }
  if (getActiveSession()) recordAudit('fin_socio_create', getActiveSession().id, getActiveSession().name, 'fin_socios', res.id, { nome: data.nome });
  return res;
});
ipcMain.handle('fin-update-socio', async (event, data = {}) => {
  const rbacErr = checkModuleAccess('FINANCEIRO');
  if (rbacErr) throw new Error(rbacErr);
  const res = await upsertContato('fin_socios', data, true);
  if (data.id && data.participacao_pct != null) {
    await new Promise((res2, rej2) => db.run('UPDATE fin_socios SET participacao_pct=? WHERE id=?', [parseMoney(data.participacao_pct), data.id], e => e ? rej2(e) : res2()));
  }
  if (getActiveSession()) recordAudit('fin_socio_update', getActiveSession().id, getActiveSession().name, 'fin_socios', data.id, { nome: data.nome });
  return res;
});

// --- Livro Razão: fin_transacoes (SEM endpoint de DELETE — imutável) ---
ipcMain.handle('fin-list-transacoes', (event, { conta_id, status, entidade_tipo } = {}) => {
  return new Promise((resolve, reject) => {
    let sql = `SELECT t.*, c.nome AS conta_nome, cat.nome AS categoria_nome
                 FROM fin_transacoes t
                 LEFT JOIN fin_contas c ON c.id = t.conta_id
                 LEFT JOIN fin_categorias cat ON cat.id = t.categoria_id
                WHERE 1=1`;
    const p = [];
    if (conta_id) { sql += ' AND t.conta_id = ?'; p.push(conta_id); }
    if (status) { sql += ' AND t.status = ?'; p.push(status); }
    if (entidade_tipo) { sql += ' AND t.entidade_tipo = ?'; p.push(entidade_tipo); }
    sql += ' ORDER BY COALESCE(t.data_vencimento, t.data_competencia) DESC, t.id DESC';
    db.all(sql, p, (err, rows) => err ? reject(err) : resolve(rows || []));
  });
});

ipcMain.handle('fin-create-transacao', (event, data = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    const valor = parseMoney(data.valor);
    if (!data.conta_id) return reject(new Error('Conta é obrigatória.'));
    if (!['ENTRADA', 'SAIDA'].includes(data.tipo)) return reject(new Error('Tipo de transação inválido.'));
    if (valor <= 0) return reject(new Error('Valor deve ser maior que zero.'));
    const status = data.status && ['PREVISTO', 'EFETIVADO'].includes(data.status) ? data.status : 'PREVISTO';
    db.run(
      `INSERT INTO fin_transacoes
         (conta_id, categoria_id, entidade_tipo, entidade_id, tipo, valor,
          data_competencia, data_vencimento, data_pagamento, status, observacoes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.conta_id, data.categoria_id || null, data.entidade_tipo || null, data.entidade_id || null,
       data.tipo, valor, data.data_competencia || null, data.data_vencimento || null,
       status === 'EFETIVADO' ? (data.data_pagamento || new Date().toISOString().split('T')[0]) : null,
       status, data.observacoes || null, getActiveSession()?.id || null],
      async function (err) {
        if (err) return reject(err);
        const id = this.lastID;
        if (status === 'EFETIVADO') await recalcularSaldoConta(data.conta_id).catch(() => {});
        if (getActiveSession()) recordAudit('fin_transacao_create', getActiveSession().id, getActiveSession().name, 'fin_transacoes', id, { conta_id: data.conta_id, tipo: data.tipo, valor, status });
        resolve({ success: true, id });
      }
    );
  });
});

// Efetiva uma transação PREVISTO → EFETIVADO (define data_pagamento) e recalcula o saldo.
ipcMain.handle('fin-efetivar-transacao', (event, { id, data_pagamento } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!id) return reject(new Error('Transação inválida.'));
    db.get('SELECT conta_id, status FROM fin_transacoes WHERE id = ?', [id], async (err, row) => {
      if (err) return reject(err);
      if (!row) return reject(new Error('Transação não encontrada.'));
      if (row.status !== 'PREVISTO') return reject(new Error(`Transação não está PREVISTO (atual: ${row.status}).`));
      const dp = data_pagamento || new Date().toISOString().split('T')[0];
      db.run(`UPDATE fin_transacoes SET status='EFETIVADO', data_pagamento=?, updated_at=datetime('now','localtime') WHERE id=?`,
        [dp, id], async (e2) => {
          if (e2) return reject(e2);
          await recalcularSaldoConta(row.conta_id).catch(() => {});
          if (getActiveSession()) recordAudit('fin_transacao_efetivar', getActiveSession().id, getActiveSession().name, 'fin_transacoes', id, { data_pagamento: dp });
          resolve({ success: true });
        });
    });
  });
});

// REGRA DE OURO: não existe DELETE de transação. A única correção possível é o
// estorno — sela o registro original como ESTORNADO (não apaga, não reaproveita)
// e recalcula o saldo da conta. motivo é OBRIGATÓRIO e vai para o audit_log.
ipcMain.handle('fin-estornar-transacao', (event, { id, motivo } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!id) return reject(new Error('Transação inválida.'));
    if (!motivo || !String(motivo).trim()) return reject(new Error('Motivo do estorno é obrigatório.'));
    db.get('SELECT * FROM fin_transacoes WHERE id = ?', [id], (err, row) => {
      if (err) return reject(err);
      if (!row) return reject(new Error('Transação não encontrada.'));
      if (row.status === 'ESTORNADO') return reject(new Error('Transação já estornada.'));
      db.run(`UPDATE fin_transacoes SET status='ESTORNADO', observacoes = COALESCE(observacoes || ' | ', '') || ?, updated_at=datetime('now','localtime') WHERE id=?`,
        [`ESTORNO: ${motivo.trim()}`, id], async (e2) => {
          if (e2) return reject(e2);
          await recalcularSaldoConta(row.conta_id).catch(() => {});
          recordAudit('fin_transacao_estorno', getActiveSession().id, getActiveSession().name, 'fin_transacoes', id,
            { motivo: motivo.trim(), before: { status: row.status }, after: { status: 'ESTORNADO', motivo: motivo.trim() } });
          resolve({ success: true });
        });
    });
  });
});

// --- Conciliação Bancária ---
// Parser simples de extrato OFX (SGML — muitos bancos BR não fecham as tags
// STMTTRN) ou CSV (data;valor;tipo;descrição). Não persiste nada: é só leitura
// + análise de match; a gravação real só acontece em fin-conciliar-transacoes.
function parseExtratoOFX(conteudo) {
  const transacoes = [];
  const blocos = conteudo.split(/<STMTTRN>/i).slice(1);
  for (const bloco of blocos) {
    const trecho = bloco.split(/<\/STMTTRN>|<STMTTRN>/i)[0];
    const pega = (tag) => {
      const m = trecho.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i'));
      return m ? m[1].trim() : '';
    };
    const trnType = pega('TRNTYPE').toUpperCase();
    const dtPosted = pega('DTPOSTED'); // YYYYMMDD[hhmmss][.xxx][gmt offset]
    const trnAmt = parseFloat(pega('TRNAMT').replace(',', '.'));
    const memo = pega('MEMO') || pega('NAME') || '';
    if (!dtPosted || isNaN(trnAmt)) continue;
    const ano = dtPosted.slice(0, 4), mes = dtPosted.slice(4, 6), dia = dtPosted.slice(6, 8);
    transacoes.push({
      data: `${ano}-${mes}-${dia}`,
      valor: Math.abs(trnAmt),
      tipo: trnAmt >= 0 ? 'Crédito' : 'Débito',
      descricao: memo || (trnType === 'CREDIT' ? 'Crédito' : 'Débito'),
    });
  }
  return transacoes;
}

function parseExtratoCSV(conteudo) {
  const transacoes = [];
  const linhas = conteudo.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const linha of linhas) {
    const sep = linha.includes(';') ? ';' : ',';
    const partes = linha.split(sep).map(p => p.trim());
    if (partes.length < 3) continue;
    const [dataRaw, valorRaw, tipoRaw, ...descPartes] = partes;
    // Detecta e pula linha de cabeçalho (primeira coluna não parece data)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataRaw) && !/^\d{2}\/\d{2}\/\d{4}$/.test(dataRaw)) continue;
    const data = dataRaw.includes('/')
      ? dataRaw.split('/').reverse().join('-')
      : dataRaw;
    const valor = Math.abs(parseMoney(valorRaw));
    if (!valor) continue;
    const tipoNorm = /d[eé]bito|sa[íi]da/i.test(tipoRaw) ? 'Débito' : 'Crédito';
    transacoes.push({ data, valor, tipo: tipoNorm, descricao: descPartes.join(sep) || tipoRaw });
  }
  return transacoes;
}

function parseExtrato(conteudo) {
  if (/<OFX>|<STMTTRN>/i.test(conteudo)) return parseExtratoOFX(conteudo);
  return parseExtratoCSV(conteudo);
}

function diasEntre(dataA, dataB) {
  const a = new Date(dataA + 'T00:00:00');
  const b = new Date(dataB + 'T00:00:00');
  return Math.round(Math.abs(a - b) / 86400000);
}

ipcMain.handle('fin-upload-extrato', (event, { conteudo } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!conteudo || !String(conteudo).trim()) return reject(new Error('Conteúdo do extrato vazio.'));
    let transacoesExtrato;
    try {
      transacoesExtrato = parseExtrato(String(conteudo));
    } catch (e) {
      return reject(new Error('Falha ao interpretar o extrato: ' + e.message));
    }
    if (!transacoesExtrato.length) return reject(new Error('Nenhuma transação reconhecida no arquivo (formato OFX/CSV não identificado).'));

    // Candidatos: lançamentos ainda abertos ou já pagos, mas não conciliados —
    // o extrato é quem confirma que "aconteceu de verdade" no banco.
    db.all(
      `SELECT t.*, c.nome AS conta_nome, cat.nome AS categoria_nome
         FROM fin_transacoes t
         LEFT JOIN fin_contas c ON c.id = t.conta_id
         LEFT JOIN fin_categorias cat ON cat.id = t.categoria_id
        WHERE t.status IN ('PREVISTO','EFETIVADO')`,
      [],
      (err, candidatos) => {
        if (err) return reject(err);
        const usados = new Set();
        const resultado = transacoesExtrato.map((mov) => {
          const tipoSistema = mov.tipo === 'Crédito' ? 'ENTRADA' : 'SAIDA';
          let melhor = null;
          let melhorDiff = Infinity;
          for (const c of candidatos) {
            if (usados.has(c.id)) continue;
            if (c.tipo !== tipoSistema) continue;
            if (Math.abs(Number(c.valor) - mov.valor) > 0.01) continue;
            const dataRef = c.data_pagamento || c.data_vencimento || c.data_competencia;
            if (!dataRef) continue;
            const diff = diasEntre(dataRef.slice(0, 10), mov.data);
            if (diff <= 3 && diff < melhorDiff) { melhor = c; melhorDiff = diff; }
          }
          if (melhor) usados.add(melhor.id);
          return {
            ...mov,
            autoMatched: !!melhor,
            matchedTransacaoId: melhor ? melhor.id : null,
            matchedTransacao: melhor || null,
          };
        });
        resolve({ transacoes: resultado });
      }
    );
  });
});

ipcMain.handle('fin-conciliar-transacoes', (event, { ids } = {}) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('FINANCEIRO');
    if (rbacErr) return reject(new Error(rbacErr));
    const lista = Array.isArray(ids) ? [...new Set(ids.filter(Boolean))] : [];
    if (!lista.length) return reject(new Error('Nenhuma transação selecionada para conciliar.'));
    const placeholders = lista.map(() => '?').join(',');
    db.all(`SELECT * FROM fin_transacoes WHERE id IN (${placeholders})`, lista, (err, rows) => {
      if (err) return reject(err);
      const pendentes = rows.filter(r => r.status !== 'CONCILIADO');
      const jaConciliadas = rows.length - pendentes.length;
      if (!pendentes.length) return reject(new Error('Todas as transações selecionadas já estão conciliadas.'));

      const hoje = new Date().toISOString().split('T')[0];
      const contasAfetadas = new Set();
      let restantes = pendentes.length;
      let falhou = null;

      pendentes.forEach((row) => {
        db.run(
          `UPDATE fin_transacoes SET status='CONCILIADO', data_pagamento = COALESCE(data_pagamento, ?), updated_at=datetime('now','localtime') WHERE id = ?`,
          [hoje, row.id],
          (e2) => {
            if (e2) { falhou = falhou || e2; }
            else if (getActiveSession()) {
              recordAudit('fin_transacao_conciliar', getActiveSession().id, getActiveSession().name, 'fin_transacoes', row.id,
                { before: { status: row.status }, after: { status: 'CONCILIADO' } });
            }
            contasAfetadas.add(row.conta_id);
            restantes -= 1;
            if (restantes === 0) {
              if (falhou) return reject(falhou);
              Promise.all([...contasAfetadas].map(cid => recalcularSaldoConta(cid).catch(() => {})))
                .then(() => resolve({ success: true, conciliados: pendentes.length, jaConciliadas }));
            }
          }
        );
      });
    });
  });
});

// --- Escalas / Plantões (RH) ---
ipcMain.handle('get-work-schedules', () => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM work_schedules ORDER BY name ASC', (err, rows) => {
      if (err) reject(err); else resolve(rows || []);
    });
  });
});

ipcMain.handle('create-work-schedule', (event, { name, description, type }) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('RH');
    if (rbacErr) return reject(new Error(rbacErr));
    if (!name || !String(name).trim()) return reject(new Error('Nome da escala é obrigatório.'));
    db.run(
      'INSERT INTO work_schedules (name, description, type, created_at) VALUES (?, ?, ?, ?)',
      [String(name).trim(), description || null, type || null, new Date().toISOString()],
      function (err) {
        if (err) reject(err);
        else {
          if (getActiveSession()) recordAudit('work_schedule_create', getActiveSession().id, getActiveSession().name, 'work_schedule', this.lastID, { name });
          resolve({ success: true, id: this.lastID });
        }
      }
    );
  });
});

ipcMain.handle('delete-work-schedule', (event, id) => {
  return new Promise((resolve, reject) => {
    const rbacErr = checkModuleAccess('RH');
    if (rbacErr) return reject(new Error(rbacErr));
    db.run('DELETE FROM work_schedules WHERE id = ?', [id], function (err) {
      if (err) reject(err);
      else {
        if (getActiveSession()) recordAudit('work_schedule_delete', getActiveSession().id, getActiveSession().name, 'work_schedule', id, null);
        resolve({ success: true });
      }
    });
  });
});

ipcMain.handle('create-collaborator', (event, data) => {
  return new Promise((resolve) => {
    // Contrato: este handler NUNCA rejeita a Promise (evita erro engolido pela
    // ponte IPC) — toda falha, SQL ou de runtime, vira { success:false, error }
    // e cabe ao front decidir como avisar o usuário.
    const fail = (err) => {
      console.error('create-collaborator falhou:', err);
      resolve({ success: false, error: err?.message || String(err) });
    };
    const rbacErr = checkModuleAccess('RH');
    if (rbacErr) return fail(new Error(rbacErr));
    try {
      const login = data?.formData?.systemLogin;
      const plain = data?.plainPassword;

      const doInsert = (pin) => {
        try {
          const hashed = plain ? hashPassword(plain) : null;
          const c = sanitizeCollabPay(data);
          const modulosJson = login ? JSON.stringify(computeModulosAcesso(data.department)) : null;
          const stmt = db.prepare(
            `INSERT INTO collaborators
              (name, role, department, status, phone, email, form_data, password_hash,
               contract_type, base_salary, admission_date, transport_allowance,
               unhealthiness_bonus, night_shift_bonus, fixed_bonus,
               bank_code, agency, account_number, account_type, pix_key, photo_base64,
               modulos_acesso, pin_arquivo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          stmt.run(
            [data.name, data.role, data.department, data.status, data.phone, data.email, c.formJson, hashed,
             c.contract_type, c.base_salary, c.admission_date, c.transport_allowance,
             c.unhealthiness_bonus, c.night_shift_bonus, c.fixed_bonus,
             c.bank_code, c.agency, c.account_number, c.account_type, c.pix_key, data.photo_base64 || null,
             modulosJson, pin || null],
            function (err) {
              stmt.finalize();
              if (err) return fail(err);
              try {
                const newId = this.lastID;
                if (getActiveSession()) {
                  recordAudit('collaborator_create', getActiveSession().id, getActiveSession().name, 'collaborator', newId, { login });
                }
                resolve({ success: true, id: newId, pin_arquivo: pin || undefined });
              } catch (e) { fail(e); }
            }
          );
        } catch (e) { fail(e); }
      };

      const proceed = () => {
        if (login) {
          generateUniqueArchivePin((err, pin) => {
            if (err) return fail(err);
            doInsert(pin);
          });
        } else {
          doInsert(null);
        }
      };

      if (login) {
        db.get(
          "SELECT id FROM collaborators WHERE json_extract(form_data, '$.systemLogin') = ?",
          [login],
          (err, row) => {
            if (err) return fail(err);
            if (row) return fail(new Error(`Login "${login}" já está em uso`));
            proceed();
          }
        );
      } else {
        proceed();
      }
    } catch (e) { fail(e); }
  });
});

ipcMain.handle('get-clinica-dados', () => {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM clinica_dados ORDER BY id DESC LIMIT 1', [], (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
});

ipcMain.handle('save-clinica-dados', (event, dados) => {
  return new Promise((resolve, reject) => {
    db.get('SELECT id FROM clinica_dados LIMIT 1', [], (err, row) => {
      if (err) return reject(err);
      if (row) {
        db.run('UPDATE clinica_dados SET nome=?, cnpj=?, razao_social=?, endereco=?, telefone=?, responsavel_admin=?, crm_responsavel=? WHERE id=?', 
          [dados.nome, dados.cnpj, dados.razao_social, dados.endereco, dados.telefone, dados.responsavel_admin, dados.crm_responsavel, row.id], function(err) {
          if (err) reject(err);
          else resolve({ success: true });
        });
      } else {
        db.run('INSERT INTO clinica_dados (nome, cnpj, razao_social, endereco, telefone, responsavel_admin, crm_responsavel) VALUES (?, ?, ?, ?, ?, ?, ?)', 
          [dados.nome, dados.cnpj, dados.razao_social, dados.endereco, dados.telefone, dados.responsavel_admin, dados.crm_responsavel], function(err) {
          if (err) reject(err);
          else resolve({ success: true });
        });
      }
    });
  });
});

ipcMain.handle('update-collaborator', (event, data) => {
  return new Promise((resolve) => {
    // Mesmo contrato de create-collaborator: nunca rejeita, sempre resolve com
    // { success:false, error } em caso de falha (SQL ou runtime).
    const fail = (err) => {
      console.error('update-collaborator falhou:', err);
      resolve({ success: false, error: err?.message || String(err) });
    };
    const rbacErr = checkModuleAccess('RH');
    if (rbacErr) return fail(new Error(rbacErr));
    try {
      const login = data?.formData?.systemLogin;
      const plain = data?.plainPassword;
      let beforeRow = null;
      const doUpdate = (pin) => {
        try {
          const c = sanitizeCollabPay(data);
          // modulos_acesso recalculado a cada save a partir do Setor atual (mantém a
          // matriz em sincronia se o colaborador mudar de setor); some sem login.
          const modulosJson = login ? JSON.stringify(computeModulosAcesso(data.department)) : JSON.stringify([]);
          const payCols = `contract_type=?, base_salary=?, admission_date=?, transport_allowance=?, unhealthiness_bonus=?, night_shift_bonus=?, fixed_bonus=?, bank_code=?, agency=?, account_number=?, account_type=?, pix_key=?, photo_base64=?, modulos_acesso=?, pin_arquivo=?`;
          const payVals = [c.contract_type, c.base_salary, c.admission_date, c.transport_allowance, c.unhealthiness_bonus, c.night_shift_bonus, c.fixed_bonus, c.bank_code, c.agency, c.account_number, c.account_type, c.pix_key, data.photo_base64 || null, modulosJson, pin || null];
          const after = { name: data.name, role: data.role, department: data.department, status: data.status, base_salary: c.base_salary };
          if (plain) {
            const hashed = hashPassword(plain);
            const stmt = db.prepare(
              `UPDATE collaborators SET name=?, role=?, department=?, status=?, phone=?, email=?, form_data=?, ${payCols}, password_hash=? WHERE id=?`
            );
            stmt.run(
              [data.name, data.role, data.department, data.status, data.phone, data.email, c.formJson, ...payVals, hashed, data.id],
              function (err) {
                stmt.finalize();
                if (err) return fail(err);
                try {
                  if (getActiveSession()) {
                    recordAudit('collaborator_update', getActiveSession().id, getActiveSession().name, 'collaborator', data.id, { login, passwordChanged: true, before: beforeRow, after });
                  }
                  syncActiveSessionsForCollaborator(data.id, { name: data.name, role: data.role, department: data.department, photo_base64: data.photo_base64 || null });
                  resolve({ success: true, pin_arquivo: pin || undefined });
                } catch (e) { fail(e); }
              }
            );
          } else {
            const stmt = db.prepare(
              `UPDATE collaborators SET name=?, role=?, department=?, status=?, phone=?, email=?, form_data=?, ${payCols} WHERE id=?`
            );
            stmt.run(
              [data.name, data.role, data.department, data.status, data.phone, data.email, c.formJson, ...payVals, data.id],
              function (err) {
                stmt.finalize();
                if (err) return fail(err);
                try {
                  if (getActiveSession()) {
                    recordAudit('collaborator_update', getActiveSession().id, getActiveSession().name, 'collaborator', data.id, { login, before: beforeRow, after });
                  }
                  syncActiveSessionsForCollaborator(data.id, { name: data.name, role: data.role, department: data.department, photo_base64: data.photo_base64 || null });
                  resolve({ success: true, pin_arquivo: pin || undefined });
                } catch (e) { fail(e); }
              }
            );
          }
        } catch (e) { fail(e); }
      };
      const withBeforeRow = (next) => {
        db.get('SELECT name, role, department, status, base_salary, pin_arquivo FROM collaborators WHERE id = ?', [data.id], (gErr, row) => {
          if (gErr) return fail(gErr);
          beforeRow = row || null;
          // Só gera PIN novo se o colaborador está ganhando acesso agora e ainda não
          // tinha um (nunca gera de novo por cima de um PIN já entregue).
          if (login && !beforeRow?.pin_arquivo) {
            generateUniqueArchivePin((pinErr, pin) => {
              if (pinErr) return fail(pinErr);
              next(pin);
            });
          } else {
            next(beforeRow?.pin_arquivo || null);
          }
        });
      };

      if (login) {
        db.get(
          "SELECT id FROM collaborators WHERE json_extract(form_data, '$.systemLogin') = ? AND id != ?",
          [login, data.id],
          (err, row) => {
            if (err) return fail(err);
            if (row) return fail(new Error(`Login "${login}" já está em uso por outro colaborador`));
            withBeforeRow(doUpdate);
          }
        );
      } else {
        withBeforeRow(doUpdate);
      }
    } catch (e) { fail(e); }
  });
});


// Salvar um documento
ipcMain.handle('save-document', (event, { patient_id, type, data }) => {
  return new Promise((resolve, reject) => {
    const created_at = new Date().toISOString();
    db.run(
      `INSERT INTO patient_documents (patient_id, type, created_at, data) VALUES (?, ?, ?, ?)`,
      [patient_id, type, created_at, JSON.stringify(data)],
      function (err) {
        if (err) reject(err);
        else resolve({ success: true, id: this.lastID });
      }
    );
  });
});

// Auditoria: consulta de logs (somente Diretor)
ipcMain.handle('audit-log-query', (event, { limit = 200, action, userId, resourceType, since } = {}) => {
  return new Promise((resolve, reject) => {
    if (!getActiveSession() || getActiveSession().role !== 'Diretor') {
      return reject(new Error('Acesso negado: apenas Diretor pode consultar auditoria'));
    }
    const conditions = ['1=1'];
    const params = [];
    if (action) { conditions.push('action = ?'); params.push(action); }
    if (userId) { conditions.push('user_id = ?'); params.push(userId); }
    if (resourceType) { conditions.push('resource_type = ?'); params.push(resourceType); }
    if (since) { conditions.push('timestamp >= ?'); params.push(since); }
    const sql = `SELECT * FROM audit_log WHERE ${conditions.join(' AND ')} ORDER BY id DESC LIMIT ?`;
    params.push(Math.min(limit, 1000));
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
});

// Motor de Auditoria Global — consulta a sys_auditoria (view "Monitoria › Auditoria
// Global"). Somente leitura: não existe endpoint de update/delete para esta tabela
// em nenhum lugar do sistema. Acesso restrito a Diretor (dado sensível de LGPD).
ipcMain.handle('sys-auditoria-query', (event, { dataInicio, dataFim, usuarioId, modulo, limit = 500 } = {}) => {
  return new Promise((resolve, reject) => {
    if (!getActiveSession() || getActiveSession().role !== 'Diretor') {
      return reject(new Error('Acesso negado: apenas Diretor pode consultar a Auditoria Global.'));
    }
    const conditions = ['1=1'];
    const params = [];
    if (dataInicio) { conditions.push('data_hora >= ?'); params.push(`${dataInicio} 00:00:00`); }
    if (dataFim) { conditions.push('data_hora <= ?'); params.push(`${dataFim} 23:59:59`); }
    if (usuarioId) { conditions.push('usuario_id = ?'); params.push(usuarioId); }
    if (modulo) { conditions.push('modulo = ?'); params.push(modulo); }
    const sql = `SELECT * FROM sys_auditoria WHERE ${conditions.join(' AND ')} ORDER BY id DESC LIMIT ?`;
    params.push(Math.min(limit, 2000));
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve((rows || []).map(r => ({
        ...r,
        dados_antigos: r.dados_antigos ? JSON.parse(r.dados_antigos) : null,
        dados_novos: r.dados_novos ? JSON.parse(r.dados_novos) : null,
      })));
    });
  });
});

// Lista de usuários distintos já auditados — alimenta o filtro "Colaborador" sem
// depender de ir buscar todos os colaboradores (inclui contas já desativadas).
ipcMain.handle('sys-auditoria-usuarios', () => {
  return new Promise((resolve, reject) => {
    if (!getActiveSession() || getActiveSession().role !== 'Diretor') {
      return reject(new Error('Acesso negado.'));
    }
    db.all(
      `SELECT DISTINCT usuario_id, usuario_nome FROM sys_auditoria WHERE usuario_id IS NOT NULL ORDER BY usuario_nome ASC`,
      [], (err, rows) => err ? reject(err) : resolve(rows || [])
    );
  });
});

// Buscar documentos do paciente
ipcMain.handle('get-patient-documents', (event, patient_id) => {
  return new Promise((resolve, reject) => {
    db.all(`SELECT * FROM patient_documents WHERE patient_id = ? ORDER BY created_at DESC`, [patient_id], (err, rows) => {
      if (err) reject(err);
      else {
        // Parse data JSON for ease of use
        const docs = rows.map(r => {
          let parsedData = {};
          try {
             parsedData = JSON.parse(r.data);
          } catch(e) {
             console.error('Failed to parse doc data', e);
             parsedData = { error: 'Invalid data format' };
          }
          return { ...r, data: parsedData };
        });
        resolve({ success: true, data: docs });
      }
    });
  });
});

// ============================================================
// CONTROLE DE PONTO
// ============================================================

ipcMain.handle('get-time-records', (event, { collaboratorId, month, year } = {}) => {
  return new Promise((resolve, reject) => {
    let sql = `SELECT tr.*, c.name as collaborator_name, c.role as collaborator_role
               FROM time_records tr
               JOIN collaborators c ON tr.collaborator_id = c.id WHERE 1=1`;
    const params = [];
    if (collaboratorId) { sql += ' AND tr.collaborator_id = ?'; params.push(collaboratorId); }
    if (month && year) {
      sql += " AND strftime('%m', tr.date) = ? AND strftime('%Y', tr.date) = ?";
      params.push(String(month).padStart(2, '0'), String(year));
    }
    sql += ' ORDER BY tr.date ASC';
    db.all(sql, params, (err, rows) => {
      if (err) reject(err); else resolve(rows);
    });
  });
});

ipcMain.handle('save-time-record', (event, data) => {
  return new Promise((resolve, reject) => {
    const { id, collaborator_id, date, entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night, status, notes } = data;
    const hours = calcHours(entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night);
    if (id) {
      db.run(
        `UPDATE time_records SET entry_morning=?, exit_morning=?, entry_afternoon=?, exit_afternoon=?, entry_night=?, exit_night=?, total_hours=?, status=?, notes=?, updated_at=datetime('now') WHERE id=?`,
        [entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night, hours, status || 'Pendente', notes, id],
        function(err) {
          if (err) reject(err);
          else { recordAudit('ponto_edit', getActiveSession()?.id, getActiveSession()?.name, 'time_record', id, { collaborator_id, date }); resolve({ success: true }); }
        }
      );
    } else {
      db.run(
        `INSERT INTO time_records (collaborator_id, date, entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night, total_hours, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [collaborator_id, date, entry_morning, exit_morning, entry_afternoon, exit_afternoon, entry_night, exit_night, hours, status || 'Pendente', notes],
        function(err) {
          if (err) reject(err);
          else { recordAudit('ponto_create', getActiveSession()?.id, getActiveSession()?.name, 'time_record', this.lastID, { collaborator_id, date }); resolve({ id: this.lastID }); }
        }
      );
    }
  });
});

ipcMain.handle('finalize-month-ponto', (event, { collaborator_id, month, year, collaborator_name, records }) => {
  return new Promise((resolve, reject) => {
    if (!getActiveSession() || (getActiveSession().role !== 'Diretor' && getActiveSession().role !== 'RH')) {
      return reject(new Error('Apenas Diretor ou RH pode validar o ponto.'));
    }
    // Atualiza status de todos os registros do mês para Validado
    const sql = `UPDATE time_records SET status='Validado', updated_at=datetime('now') WHERE collaborator_id=? AND strftime('%m', date)=? AND strftime('%Y', date)=?`;
    db.run(sql, [collaborator_id, String(month).padStart(2, '0'), String(year)], function(err) {
      if (err) reject(err);
      else { recordAudit('ponto_finalize_month', getActiveSession().id, getActiveSession().name, 'time_record', null, { collaborator_id, month, year }); resolve({ success: true }); }
    });
  });
});

ipcMain.handle('upload-signed-ponto', (event, { collaborator_id, month, year, file_name, file_data, file_type }) => {
  return new Promise((resolve, reject) => {
    if (!getActiveSession() || (getActiveSession().role !== 'Diretor' && getActiveSession().role !== 'RH')) {
      return reject(new Error('Apenas Diretor ou RH pode arquivar documento assinado.'));
    }
    // Salva o arquivo na primeira linha do período (marcador) como signed
    db.get(
      `SELECT id FROM time_records WHERE collaborator_id=? AND strftime('%m', date)=? AND strftime('%Y', date)=? ORDER BY date ASC LIMIT 1`,
      [collaborator_id, String(month).padStart(2, '0'), String(year)],
      (err, row) => {
        if (err) return reject(err);
        if (!row) return reject(new Error('Nenhum registro de ponto encontrado para esse período.'));
        db.run(
          `UPDATE time_records SET signed_file_name=?, signed_file_data=?, signed_file_type=?, signed_at=datetime('now'), signed_by=? WHERE id=?`,
          [file_name, file_data, file_type, getActiveSession().name, row.id],
          function(err2) {
            if (err2) return reject(err2);
            recordAudit('ponto_signed_upload', getActiveSession().id, getActiveSession().name, 'time_record', row.id, { collaborator_id, month, year, file_name });
            resolve({ success: true });
          }
        );
      }
    );
  });
});

ipcMain.handle('delete-time-record', (event, id) => {
  return new Promise((resolve, reject) => {
    db.run('DELETE FROM time_records WHERE id = ?', [id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

// ============================================================
// JUSTIFICATIVAS DE PONTO
// ============================================================

ipcMain.handle('get-ponto-justifications', (event, { collaboratorId } = {}) => {
  return new Promise((resolve, reject) => {
    let sql = 'SELECT j.*, c.name as collaborator_name FROM ponto_justifications j JOIN collaborators c ON j.collaborator_id = c.id WHERE 1=1';
    const params = [];
    if (collaboratorId) { sql += ' AND j.collaborator_id = ?'; params.push(collaboratorId); }
    sql += ' ORDER BY j.date DESC, j.id DESC';
    db.all(sql, params, (err, rows) => { if (err) reject(err); else resolve(rows); });
  });
});

ipcMain.handle('save-ponto-justification', (event, data) => {
  return new Promise((resolve, reject) => {
    const { id, collaborator_id, date, type, reason, created_by } = data;
    if (id) {
      db.run('UPDATE ponto_justifications SET type=?, reason=?, approved=0 WHERE id=?', [type, reason, id], function(err) {
        if (err) reject(err); else resolve({ success: true });
      });
    } else {
      db.run(
        'INSERT INTO ponto_justifications (collaborator_id, date, type, reason, created_by) VALUES (?, ?, ?, ?, ?)',
        [collaborator_id, date, type, reason, created_by],
        function(err) {
          if (err) reject(err); else resolve({ id: this.lastID });
        }
      );
    }
  });
});

ipcMain.handle('approve-ponto-justification', (event, { id, approved_by }) => {
  return new Promise((resolve, reject) => {
    db.run("UPDATE ponto_justifications SET approved=1, approved_by=?, approved_at=datetime('now') WHERE id=?", [approved_by, id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

ipcMain.handle('delete-ponto-justification', (event, id) => {
  return new Promise((resolve, reject) => {
    db.run('DELETE FROM ponto_justifications WHERE id = ?', [id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

// ============================================================
// ATESTADOS MÉDICOS
// ============================================================

ipcMain.handle('get-medical-certificates', (event, { collaboratorId } = {}) => {
  return new Promise((resolve, reject) => {
    let sql = 'SELECT * FROM medical_certificates WHERE 1=1';
    const params = [];
    if (collaboratorId) { sql += ' AND collaborator_id = ?'; params.push(collaboratorId); }
    sql += ' ORDER BY date DESC';
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows.map(r => ({ ...r, file_data: r.file_data ? `data:${r.file_type};base64,${r.file_data}` : null })));
    });
  });
});

ipcMain.handle('save-medical-certificate', (event, data) => {
  return new Promise((resolve, reject) => {
    const { id, collaborator_id, date, start_date, end_date, diagnosis, crm, doctor_name, file_name, file_data, file_type, notes } = data;
    if (id) {
      const updates = file_data
        ? 'start_date=?, end_date=?, diagnosis=?, crm=?, doctor_name=?, file_name=?, file_data=?, file_type=?, notes=?'
        : 'start_date=?, end_date=?, diagnosis=?, crm=?, doctor_name=?, notes=?';
      const params = file_data
        ? [start_date, end_date, diagnosis, crm, doctor_name, file_name, file_data, file_type, notes, id]
        : [start_date, end_date, diagnosis, crm, doctor_name, notes, id];
      db.run(`UPDATE medical_certificates SET ${updates} WHERE id=?`, params, function(err) {
        if (err) reject(err); else { recordAudit('cert_edit', getActiveSession()?.id, getActiveSession()?.name, 'medical_cert', id, { collaborator_id }); resolve({ success: true }); }
      });
    } else {
      db.run(
        'INSERT INTO medical_certificates (collaborator_id, date, start_date, end_date, diagnosis, crm, doctor_name, file_name, file_data, file_type, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [collaborator_id, date, start_date, end_date, diagnosis, crm, doctor_name, file_name, file_data || null, file_type || null, notes],
        function(err) {
          if (err) reject(err); else { recordAudit('cert_create', getActiveSession()?.id, getActiveSession()?.name, 'medical_cert', this.lastID, { collaborator_id }); resolve({ id: this.lastID }); }
        }
      );
    }
  });
});

ipcMain.handle('approve-medical-certificate', (event, { id, approved_by }) => {
  return new Promise((resolve, reject) => {
    db.run('UPDATE medical_certificates SET approved=1, approved_by=? WHERE id=?', [approved_by, id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

ipcMain.handle('delete-medical-certificate', (event, id) => {
  return new Promise((resolve, reject) => {
    db.run('DELETE FROM medical_certificates WHERE id = ?', [id], function(err) {
      if (err) reject(err); else resolve({ success: true });
    });
  });
});

// Utilitário de cálculo de horas
function calcHours(em, xm, ea, xa, en, xn) {
  const toMin = t => {
    if (!t) return 0;
    const [h, m] = t.split(':').map(Number);
    return h * 60 + (m || 0);
  };
  const periods = [
    [toMin(em), toMin(xm)],
    [toMin(ea), toMin(xa)],
    [toMin(en), toMin(xn)],
  ];
  const totalMin = periods.reduce((acc, [s, e]) => {
    if (!s || !e || e <= s) return acc;
    return acc + (e - s);
  }, 0);
  return Math.round((totalMin / 60) * 100) / 100;
}
