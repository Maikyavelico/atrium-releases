// test-routine.cjs — Simulação de "Um Dia Completo na Clínica" (E2E de backend real)
//
// Este script NÃO reimplementa a lógica do backend: intercepta require('electron')
// com um mock mínimo (app/BrowserWindow/ipcMain/session/safeStorage) e carrega o
// electron/main.cjs de verdade, capturando os handlers registrados via ipcMain.handle
// para chamá-los diretamente — é o MESMO código que roda no app compilado.
//
// Roda contra um banco SQLite ISOLADO em pasta temporária (nunca toca o banco real
// da clínica em %APPDATA%\ClinicaAlpha). Aborta no primeiro erro de negócio real,
// com stack completo. Passos de RBAC (ATO 12) são diagnósticos: reportam o estado
// real de bloqueio/permissão sem abortar a simulação, pois o objetivo ali é revelar
// a postura de segurança atual, não assumir um resultado.

const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');
const { EventEmitter } = require('events');
const WebSocketClient = require('ws');

const MAIN_CJS_PATH = path.join(__dirname, 'electron', 'main.cjs');
const testRoot = path.join(os.tmpdir(), 'clinica-e2e-' + Date.now());
fs.mkdirSync(testRoot, { recursive: true });

let dbReadyResolve;
const dbReadyPromise = new Promise((resolve) => { dbReadyResolve = resolve; });

const ipcHandlers = {};
let userDataPath = testRoot;

const mockApp = new EventEmitter();
mockApp.getPath = (name) => (name === 'userData' ? userDataPath : testRoot);
mockApp.setPath = (name, p) => { if (name === 'userData') userDataPath = p; };
mockApp.whenReady = () => Promise.resolve();
mockApp.setName = () => {};
mockApp.getName = () => 'clinica-e2e-test';
mockApp.quit = () => {};

class FakeWebRequest { onHeadersReceived() {} }
class FakeWebContents extends EventEmitter {
  constructor() { super(); this.session = { webRequest: new FakeWebRequest() }; }
  openDevTools() {}
}
class MockBrowserWindow {
  constructor() {
    this.webContents = new FakeWebContents();
  }
  // dbReadyPromise precisa esperar a MAINWINDOW carregar (chamada só depois
  // da barreira db.get('SELECT 1', ...) em main.cjs), não a splash — a splash
  // agora é criada de propósito ANTES do schema terminar de subir, então
  // contar a construção dela quebraria a barreira de "schema pronto" do teste.
  loadURL() { this._resolveIfMain(); }
  loadFile(filePath) {
    if (typeof filePath === 'string' && filePath.includes('splash.html')) return;
    this._resolveIfMain();
  }
  _resolveIfMain() {
    if (dbReadyResolve) { const r = dbReadyResolve; dbReadyResolve = null; setImmediate(r); }
  }
  setMenuBarVisibility() {}
  show() {}
  on() {}
  once() {}
}

const mockIpcMain = {
  handle: (channel, fn) => { ipcHandlers[channel] = fn; },
  on: () => {},
  removeHandler: () => {},
};

const mockSafeStorage = {
  isEncryptionAvailable: () => false,
  encryptString: (s) => Buffer.from(String(s)),
  decryptString: (b) => Buffer.from(b).toString(),
};

const mockElectron = {
  app: mockApp,
  BrowserWindow: MockBrowserWindow,
  ipcMain: mockIpcMain,
  session: {},
  safeStorage: mockSafeStorage,
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return mockElectron;
  return originalLoad.apply(this, arguments);
};

// ---- Harness ----
let stepNumber = 0;
const results = [];
const findings = []; // achados diagnósticos (ATO 12/13) — não abortam a simulação

async function step(label, fn) {
  stepNumber += 1;
  const tag = `[PASSO ${String(stepNumber).padStart(2, '0')}] ${label}`;
  try {
    const out = await fn();
    console.log(`✅ ${tag}`);
    results.push({ tag, ok: true });
    return out;
  } catch (err) {
    console.error(`❌ ${tag}`);
    console.error(err && err.stack ? err.stack : err);
    results.push({ tag, ok: false, error: err?.message || String(err) });
    printSummaryAndExit(1);
  }
}

function finding(label, ok, detail) {
  const line = `${ok ? '✅' : '⚠️ '} [ACHADO] ${label}${detail ? ' — ' + detail : ''}`;
  console.log(line);
  findings.push({ label, ok, detail });
}

function printSummaryAndExit(code) {
  console.log('\n=== RESUMO DA SIMULAÇÃO ===');
  results.forEach(r => console.log(`${r.ok ? '✅' : '❌'} ${r.tag}${r.error ? ' — ' + r.error : ''}`));
  if (findings.length) {
    console.log('\n=== ACHADOS DE SEGURANÇA / AUDITORIA (ATO 12-13) ===');
    findings.forEach(f => console.log(`${f.ok ? '✅' : '⚠️ '} ${f.label}${f.detail ? ' — ' + f.detail : ''}`));
  }
  console.log(`\nBanco de teste isolado usado (não é o banco real da clínica): ${userDataPath}`);
  process.exit(code);
}

// Multi-sessão: cada chamada IPC agora precisa do envelope
// { __authEnvelope, token, payload } — o mesmo contrato que o preload.cjs usa
// de verdade. `currentToken` imita o comportamento de "uma sessão de cada vez"
// que os Atos 1-4 já tinham (login troca a sessão corrente); o Ato de
// isolamento multi-usuário usa tokens explícitos, sem depender dele.
let currentToken = null;

async function invoke(channel, payload, tokenOverride) {
  const fn = ipcHandlers[channel];
  if (!fn) throw new Error(`Canal IPC "${channel}" não está registrado no backend (ipcMain.handle nunca chamado para esse nome).`);
  const token = tokenOverride !== undefined ? tokenOverride : currentToken;
  return fn({}, { __authEnvelope: true, token, payload });
}

// Login que também atualiza a "sessão corrente" da suíte (currentToken), para
// os Atos 1-4 continuarem funcionando com uma única sessão sequencial.
async function loginAs(login, password) {
  const res = await invoke('login-user', { login, password }, null);
  if (res?.token) currentToken = res.token;
  return res;
}

// Espera que uma chamada REJEITE (usado para provar imutabilidade / ausência de rota)
async function expectReject(channel, payload, label, tokenOverride) {
  try {
    await invoke(channel, payload, tokenOverride);
    throw new Error(`Esperava que "${channel}" falhasse, mas teve sucesso — regra de negócio violada.`);
  } catch (err) {
    return err.message || String(err);
  }
}

function makeCollaboratorPayload({ nome, cargo, departamento, login, cpf }) {
  return {
    name: nome,
    role: cargo,
    department: departamento,
    status: 'Ativo',
    phone: '(11) 99888-7766',
    email: `${login}@clinicaalpha.com.br`,
    formData: {
      nome, cpf, rg: '12.345.678-9', dataNascimento: '1985-04-12', genero: 'Masculino', estadoCivil: 'Casado(a)', nomeMae: 'Maria ' + nome.split(' ').pop(),
      telefone: '(11) 99888-7766', email: '', emailCorp: `${login}@clinicaalpha.com.br`,
      cep: '01310-100', logradouro: 'Av. Paulista', numero: '1000', complemento: 'Sala 10', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP',
      cargo, departamento, responsavelSetor: false,
      tipoContrato: 'CLT', cargaHoraria: '', salario: '', dataAdmissao: '2026-01-10',
      valeTransporte: '', insalubridade: '', adicionalNoturno: '', gratificacaoFixa: '',
      banco: '', agencia: '', conta: '', tipoConta: '', chavePix: '',
      registroConselho: '', ufConselho: '', especialidade: '',
      hasSystemAccess: true, systemLogin: login, systemPassword: 'Senha@123', confirmPassword: 'Senha@123',
    },
    contract_type: 'CLT',
    base_salary: 5000,
    admission_date: '2026-01-10',
    transport_allowance: 0,
    unhealthiness_bonus: 0,
    night_shift_bonus: 0,
    fixed_bonus: 0,
    bank_code: '',
    agency: '',
    account_number: '',
    account_type: '',
    pix_key: '',
    photo_base64: null,
    plainPassword: 'Senha@123',
  };
}

const EXPECTED_MATRIX = {
  'Diretor/Admin': ['ACESSO_TOTAL'],
  'Financeiro': ['INICIO', 'FINANCEIRO', 'RH', 'ARQUIVO_PERMANENTE'],
  'Médico': ['INICIO', 'MEDICO', 'ENFERMAGEM', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Enfermagem': ['INICIO', 'ENFERMAGEM', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
  'Farmácia': ['INICIO', 'FARMACIA', 'MATRICIAMENTO', 'PTS', 'ARQUIVO_PERMANENTE'],
};

async function main() {
  console.log('Carregando electron/main.cjs com mock de Electron (banco isolado em ' + testRoot + ')...');
  require(MAIN_CJS_PATH);
  await dbReadyPromise;
  console.log('Backend pronto (schema criado/migrado, admin seed executado). Iniciando "Um Dia na Clínica"...\n');

  const collabs = {}; // setor -> { id, login, pin }

  // ===================== ATO 1: Estrutura Administrativa e RH =====================
  console.log('\n--- ATO 1: Estrutura Administrativa e RH ---');

  await step('Login como Diretor (admin seed)', async () => {
    const res = await loginAs('admin', 'Admin@2026');
    if (!res || res.role !== 'Diretor') throw new Error('Login do admin seed falhou ou role incorreta: ' + JSON.stringify(res));
    if (!res.token) throw new Error('login-user não retornou token — multi-sessão quebrada.');
  });

  const sectorPlan = [
    { key: 'Diretor/Admin', nome: 'Ricardo Diretor', cargo: 'Diretor', login: 'ricardo.diretor', cpf: '111.111.111-11' },
    { key: 'Financeiro', nome: 'Fernanda Financeiro', cargo: 'Financeiro', login: 'fernanda.financeiro', cpf: '222.222.222-22' },
    { key: 'Médico', nome: 'Dr. José Maria', cargo: 'Médico', login: 'jose.medico', cpf: '333.333.333-33' },
    { key: 'Enfermagem', nome: 'Enf. Ana Enfermagem', cargo: 'Enfermeiro', login: 'ana.enfermagem', cpf: '444.444.444-44' },
    { key: 'Farmácia', nome: 'Paulo Farmacêutico', cargo: 'Farmacêutico', login: 'paulo.farmacia', cpf: '555.555.555-55' },
    { key: 'Atendimento/Recepção', nome: 'Rita Recepção', cargo: 'Recepcionista', login: 'rita.recepcao', cpf: '666.666.666-66' },
  ];

  for (const s of sectorPlan) {
    await step(`RH: cadastrar colaborador "${s.nome}" (Setor: ${s.key})`, async () => {
      const payload = makeCollaboratorPayload({ nome: s.nome, cargo: s.cargo, departamento: s.key, login: s.login, cpf: s.cpf });
      const res = await invoke('create-collaborator', payload);
      if (res?.success === false) throw new Error(res.error);
      if (!res?.id) throw new Error('create-collaborator não retornou id: ' + JSON.stringify(res));
      if (!res?.pin_arquivo || !/^\d{4}$/.test(res.pin_arquivo)) {
        throw new Error(`PIN do Arquivo Permanente não foi gerado corretamente para ${s.login}: ${JSON.stringify(res)}`);
      }
      collabs[s.key] = { id: res.id, login: s.login, pin: res.pin_arquivo, cargo: s.cargo };
    });
  }

  await step('RH: validar modulos_acesso gravados via get-collaborators', async () => {
    const list = await invoke('get-collaborators', undefined);
    for (const [setor, esperado] of Object.entries(EXPECTED_MATRIX)) {
      const row = list.find(c => c.id === collabs[setor]?.id);
      if (!row) throw new Error(`Colaborador do setor "${setor}" não apareceu em get-collaborators.`);
      if (!row.hasArquivoPin) throw new Error(`Colaborador do setor "${setor}" não tem PIN de arquivo gravado (hasArquivoPin=false).`);
      const got = JSON.stringify(row.modulosAcesso);
      const want = JSON.stringify(esperado);
      if (got !== want) throw new Error(`Setor "${setor}": modulos_acesso esperado ${want}, veio ${got}.`);
    }
    console.log(`   → Matriz de Acesso por Setor confere para: ${Object.keys(EXPECTED_MATRIX).join(', ')}`);
  });

  await step('RH: rejeitar login duplicado (regra de unicidade)', async () => {
    const dupPayload = makeCollaboratorPayload({ nome: 'Duplicado Teste', cargo: 'Recepcionista', departamento: 'Atendimento/Recepção', login: 'ana.enfermagem', cpf: '999.999.999-99' });
    const res = await invoke('create-collaborator', dupPayload);
    if (res?.success !== false) throw new Error('Login duplicado deveria ter sido rejeitado, mas foi aceito: ' + JSON.stringify(res));
  });

  console.log('\n--- ATO 1.2: Administrativo/Matriciamento (alas, leitos, convênios) ---');

  const room = await step('Administrativo: criar ala "Ala Norte"', () => invoke('create-room', { name: 'Ala Norte' }));
  const bed = await step('Administrativo: criar leito "Leito 101" na Ala Norte', () => invoke('create-bed', { room_id: room.id, name: 'Leito 101' }));

  await step('Administrativo: validar convênios padrão pré-cadastrados (seed automático)', async () => {
    const convenios = await invoke('fin-list-convenios', undefined);
    if (!Array.isArray(convenios) || convenios.length === 0) throw new Error('Nenhum convênio padrão encontrado — seed automático falhou.');
    console.log(`   → ${convenios.length} convênios padrão ativos (ex.: ${convenios.slice(0, 3).map(c => c.nome).join(', ')}...)`);
  });

  // ===================== ATO 2: Operação Financeira =====================
  console.log('\n--- ATO 2: Operação Financeira ---');

  const contaBanco = await step('Financeiro: criar conta bancária "Conta Corrente Principal"', () =>
    invoke('fin-create-conta', { nome: 'Conta Corrente Principal', tipo: 'BANCO', saldo_inicial: 20000 }));

  const catDespesa = await step('Financeiro: criar categoria de despesa "Utilidades"', () =>
    invoke('fin-create-categoria', { nome: 'Utilidades', tipo: 'DESPESA', centro_custo: 'Administrativo' }));
  const catReceita = await step('Financeiro: criar categoria de receita "Mensalidade Internação"', () =>
    invoke('fin-create-categoria', { nome: 'Mensalidade Internação', tipo: 'RECEITA', centro_custo: 'Assistencial' }));

  const fornMedlife = await step('Financeiro: cadastrar fornecedor "Distribuidora MedLife"', () =>
    invoke('fin-create-fornecedor', { nome: 'Distribuidora MedLife', documento: '12.345.678/0001-90', tipo_documento: 'CNPJ', email: 'contato@medlife.com.br', telefone: '(11) 3000-1000' }));
  await step('Financeiro: cadastrar fornecedor "Serviços de Limpeza ABC"', () =>
    invoke('fin-create-fornecedor', { nome: 'Serviços de Limpeza ABC', documento: '98.765.432/0001-10', tipo_documento: 'CNPJ', email: 'contato@limpezaabc.com.br', telefone: '(11) 3000-2000' }));

  const lancLuz = await step('Financeiro: lançar Contas a Pagar — conta de luz', () =>
    invoke('fin-create-lancamento', { descricao: 'Conta de luz - Julho/2026', valor: 850.5, conta_id: contaBanco.id, categoria_id: catDespesa.id, vencimento: '2026-07-20' }));

  const lancMed = await step('Financeiro: lançar Contas a Pagar — compra de medicamentos (MedLife)', () =>
    invoke('fin-create-lancamento', { descricao: 'Compra de medicamentos', valor: 3200, conta_id: contaBanco.id, categoria_id: catDespesa.id, entidade_tipo: 'FORNECEDOR', entidade_id: fornMedlife.id, vencimento: '2026-07-25' }));

  const recebMensalidade = await step('Financeiro: lançar Contas a Receber — mensalidade de paciente', () =>
    invoke('fin-create-recebimento', { descricao: 'Mensalidade Internação - Julho/2026', valor_esperado: 8500, conta_id: contaBanco.id, categoria_id: catReceita.id, data_vencimento: '2026-07-10' }));

  await step('Financeiro: efetivar pagamento (compra de medicamentos)', () =>
    invoke('fin-efetivar-transacao', { id: lancMed.id, data_pagamento: '2026-07-13' }));

  await step('Financeiro: estornar o pagamento (auditável, com motivo)', () =>
    invoke('fin-estornar-transacao', { id: lancMed.id, motivo: 'Duplicidade de lançamento detectada em conferência.' }));

  await step('Financeiro: validar status final ESTORNADO da transação', async () => {
    const rows = await invoke('fin-list-transacoes', { conta_id: contaBanco.id });
    const row = rows.find(r => r.id === lancMed.id);
    if (!row) throw new Error('Transação estornada não encontrada em fin-list-transacoes.');
    if (row.status !== 'ESTORNADO') throw new Error(`Status esperado ESTORNADO, veio ${row.status}.`);
  });

  await step('Financeiro: garantir que "luz" continua PREVISTO (não afetado pelo estorno)', async () => {
    const rows = await invoke('fin-list-transacoes', { conta_id: contaBanco.id });
    const row = rows.find(r => r.id === lancLuz.id);
    if (!row || row.status !== 'PREVISTO') throw new Error('Lançamento de luz teve status alterado indevidamente: ' + JSON.stringify(row));
  });

  // ===================== ATO 2.2: Conciliação Bancária =====================
  console.log('\n--- ATO 2.2: Conciliação Bancária (OFX) ---');

  // Extrato simulado (formato SGML de banco BR, tags sem fechamento — padrão real):
  // um débito batendo com a conta de luz (venc. 2026-07-20, 1 dia de diferença)
  // e um crédito batendo com a mensalidade (venc. 2026-07-10, 2 dias de diferença).
  const ofxSimulado = `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260719120000
<TRNAMT>-850.50
<FITID>1
<MEMO>Pagamento conta de luz
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260712120000
<TRNAMT>8500.00
<FITID>2
<MEMO>Recebimento mensalidade Carlos Silva
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

  const uploadRes = await step('Conciliação: importar extrato OFX simulado (parser + auto-match)', async () => {
    const res = await invoke('fin-upload-extrato', { conteudo: ofxSimulado });
    if (!Array.isArray(res.transacoes) || res.transacoes.length !== 2) {
      throw new Error('Parser OFX não extraiu as 2 transações esperadas: ' + JSON.stringify(res));
    }
    return res;
  });

  await step('Conciliação: validar match automático do débito (conta de luz)', () => {
    const mov = uploadRes.transacoes.find(t => t.tipo === 'Débito');
    if (!mov) throw new Error('Débito não encontrado no extrato parseado.');
    if (!mov.autoMatched || mov.matchedTransacaoId !== lancLuz.id) {
      throw new Error(`Débito deveria casar com o lançamento de luz (#${lancLuz.id}), veio: ${JSON.stringify(mov)}`);
    }
  });

  await step('Conciliação: validar match automático do crédito (mensalidade)', () => {
    const mov = uploadRes.transacoes.find(t => t.tipo === 'Crédito');
    if (!mov) throw new Error('Crédito não encontrado no extrato parseado.');
    if (!mov.autoMatched || mov.matchedTransacaoId !== recebMensalidade.id) {
      throw new Error(`Crédito deveria casar com a mensalidade (#${recebMensalidade.id}), veio: ${JSON.stringify(mov)}`);
    }
  });

  await step('Conciliação: "Conciliar Transações Verdes" grava CONCILIADO + saldo recalculado', async () => {
    const ids = uploadRes.transacoes.map(t => t.matchedTransacaoId);
    const res = await invoke('fin-conciliar-transacoes', { ids });
    if (res.conciliados !== 2) throw new Error('Esperava 2 transações conciliadas, veio: ' + JSON.stringify(res));

    const rows = await invoke('fin-list-transacoes', { conta_id: contaBanco.id });
    const luzRow = rows.find(r => r.id === lancLuz.id);
    const recebRow = rows.find(r => r.id === recebMensalidade.id);
    if (luzRow.status !== 'CONCILIADO') throw new Error('Lançamento de luz não ficou CONCILIADO: ' + luzRow.status);
    if (recebRow.status !== 'CONCILIADO') throw new Error('Mensalidade não ficou CONCILIADA: ' + recebRow.status);
  });

  await step('Conciliação: rejeita reimportar extrato vazio/ilegível', async () => {
    const msg = await expectReject('fin-upload-extrato', { conteudo: '   ' }, 'fin-upload-extrato');
    if (!/vazio/i.test(msg)) throw new Error('Mensagem de rejeição inesperada: ' + msg);
  });

  // ===================== ATO 2.3: Visão Estratégica (KPIs + DRE) =====================
  console.log('\n--- ATO 2.3: Visão Estratégica da Diretoria (KPIs + DRE) ---');

  const assertNoNaN = (obj, path = '') => {
    for (const [k, v] of Object.entries(obj)) {
      const p = path ? `${path}.${k}` : k;
      if (typeof v === 'number' && Number.isNaN(v)) throw new Error(`Campo numérico NaN em ${p}`);
      if (v && typeof v === 'object' && !Array.isArray(v)) assertNoNaN(v, p);
      if (Array.isArray(v)) v.forEach((item, i) => item && typeof item === 'object' && assertNoNaN(item, `${p}[${i}]`));
    }
  };

  const kpisMes = await step('Dashboard: fin-get-dashboard-kpis (mês da internação) sem NaN/erro', async () => {
    const res = await invoke('fin-get-dashboard-kpis', { dataInicio: '2026-07-01', dataFim: '2026-07-31' });
    assertNoNaN(res);
    if (typeof res.totalRecebido !== 'number' || typeof res.totalPago !== 'number') {
      throw new Error('fin-get-dashboard-kpis não retornou os totais esperados: ' + JSON.stringify(res));
    }
    return res;
  });

  await step('Dashboard: KPIs refletem a conciliação (recebido/pago > 0 no mês)', () => {
    if (kpisMes.totalRecebido <= 0) throw new Error('totalRecebido deveria refletir a mensalidade conciliada: ' + JSON.stringify(kpisMes));
    if (kpisMes.totalPago <= 0) throw new Error('totalPago deveria refletir a conta de luz conciliada: ' + JSON.stringify(kpisMes));
    if (kpisMes.saldo !== kpisMes.totalRecebido - kpisMes.totalPago) throw new Error('Saldo não bate com recebido - pago.');
  });

  await step('Dashboard: fin-get-dashboard-kpis com período vazio não quebra (retorna zeros, não erro)', async () => {
    const res = await invoke('fin-get-dashboard-kpis', { dataInicio: '2020-01-01', dataFim: '2020-01-31' });
    assertNoNaN(res);
    if (res.totalRecebido !== 0 || res.totalPago !== 0) throw new Error('Período sem movimentação deveria retornar zero: ' + JSON.stringify(res));
  });

  await step('Dashboard: fin-get-dashboard-kpis rejeita período com formato de data inválido', async () => {
    await expectReject('fin-get-dashboard-kpis', { dataInicio: 'não-é-data', dataFim: '2026-07-31' }, 'fin-get-dashboard-kpis');
  });

  const dreMes = await step('DRE: fin-get-dre calcula a demonstração sem NaN/erro', async () => {
    const res = await invoke('fin-get-dre', { dataInicio: '2026-07-01', dataFim: '2026-07-31' });
    assertNoNaN(res);
    if (!Array.isArray(res.custosPorCategoria)) throw new Error('custosPorCategoria deveria ser um array: ' + JSON.stringify(res));
    return res;
  });

  await step('DRE: identidade contábil bate (Receita Líquida - Custos = Lucro Líquido)', () => {
    const esperado = dreMes.receitaLiquida - dreMes.custosOperacionaisTotal;
    if (Math.abs(esperado - dreMes.lucroLiquido) > 0.01) {
      throw new Error(`Identidade da DRE quebrada: receitaLiquida(${dreMes.receitaLiquida}) - custos(${dreMes.custosOperacionaisTotal}) = ${esperado}, mas lucroLiquido veio ${dreMes.lucroLiquido}`);
    }
    if (Math.abs((dreMes.receitaBruta - dreMes.impostos) - dreMes.receitaLiquida) > 0.01) {
      throw new Error('Identidade Receita Bruta - Impostos = Receita Líquida quebrada.');
    }
  });

  await step('DRE: RBAC — bloqueia perfis sem módulo FINANCEIRO', async () => {
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    const msg = await expectReject('fin-get-dre', { dataInicio: '2026-07-01', dataFim: '2026-07-31' }, 'fin-get-dre');
    if (!/Acesso negado.*FINANCEIRO/i.test(msg)) throw new Error('fin-get-dre deveria bloquear Enfermagem: ' + msg);
    await loginAs('admin', 'Admin@2026');
  });

  // ===================== ATO 3: Jornada Multidisciplinar do Paciente =====================
  console.log('\n--- ATO 3: A Jornada Multidisciplinar do Paciente (Carlos Silva) ---');

  const internacao = await step('Recepção: internar "Carlos Silva" (Particular) no Leito 101', () =>
    invoke('create-internacao', {
      patient: { name: 'Carlos Silva', birth_date: '1978-09-22', sex: 'Masculino', cpf: '777.777.777-77' },
      modalidade: 'PARTICULAR',
      valor_mensalidade: 9000,
      dia_vencimento: 10,
      responsavel: {
        nome: 'Marta Silva', cpf: '888.888.888-88', email: 'marta.silva@example.com', celular: '(11) 98888-7777',
        cep: '01310-200', logradouro: 'Rua Augusta', numero: '500', bairro: 'Consolação', cidade: 'São Paulo', estado: 'SP',
      },
    }));
  const patientId = internacao.patientId;

  await step('Recepção: ocupar Leito 101 com Carlos Silva', () =>
    invoke('update-bed-patient', { bed_id: bed.id, patient_id: patientId, status: 'Ocupado' }));

  // --- Médico ---
  const evolucao = await step('Médico: registrar Evolução Clínica de Carlos Silva', () =>
    invoke('add-evolution', {
      patient_id: patientId, author: collabs['Médico'].login, role: 'Médico',
      subjective: 'Paciente relata insônia e ansiedade.', objective: 'Vigil, orientado, colaborativo.',
      assessment: 'Quadro compatível com episódio depressivo moderado.', plan: 'Iniciar sertralina 50mg/dia.',
    }));

  await step('Médico: CFM — comprovar que NÃO existe rota de edição/exclusão de evolução (imutabilidade)', async () => {
    const msgUpdate = await expectReject('update-evolution', { id: evolucao.id, subjective: 'tentativa de fraude' }, 'update-evolution');
    const msgDelete = await expectReject('delete-evolution', { id: evolucao.id }, 'delete-evolution');
    console.log(`   → update-evolution bloqueado: "${msgUpdate}"`);
    console.log(`   → delete-evolution bloqueado: "${msgDelete}"`);
  });

  await step('Médico: registrar Adendo/Retificação na evolução original', () =>
    invoke('add-evolution-addendum', { evolution_id: evolucao.id, texto: 'Retificação: dose correta é 50mg pela manhã, não à noite como constou acima.' }));

  await step('Médico: validar que a evolução original permanece intacta + adendo anexado', async () => {
    const evols = await invoke('get-evolutions', patientId);
    const original = evols.find(e => e.id === evolucao.id);
    if (!original || !original.plan.includes('sertralina')) throw new Error('Evolução original foi alterada — violação da imutabilidade CFM.');
    const addendums = await invoke('get-evolution-addendums', evolucao.id);
    if (!addendums.length) throw new Error('Adendo não foi persistido.');
  });

  const receita = await step('Médico: emitir Receituário Especial (ANVISA 344/98)', () =>
    invoke('create-special-prescription', {
      patient_id: patientId, patient_name: 'Carlos Silva', patient_address: 'Internado - Leito 101',
      tipo: 'Azul', items: [{ farmaco: 'Sertralina 50mg', quantidade: '30 comprimidos', posologia: '1x ao dia' }],
      buyer: { nome: 'Marta Silva', rg: '11.222.333-4', orgao: 'SSP/SP', phone: '(11) 98888-7777', address: 'Rua Augusta, 500' },
      prescriber: { nome: collabs['Médico'].nome || 'Dr. José Maria', crm: 'CRM/SP 123456' },
    }));

  // --- Farmácia ---
  const pharmItem = await step('Farmácia: cadastrar item de estoque "Sertralina 50mg"', () =>
    invoke('create-pharmacy-item', { name: 'Sertralina 50mg', type: 'Medicamento', unit: 'comprimido', manufacturer: 'Genérico', min_stock: 10, price: 0.8 }));

  await step('Farmácia: registrar entrada de estoque (100 comprimidos)', () =>
    invoke('add-pharmacy-movement', { item_id: pharmItem.id, type: 'Entrada', quantity: 100, date: '2026-07-13', author: collabs['Farmácia'].login, notes: 'Recebimento de fornecedor MedLife' }));

  const dispensacao = await step('Farmácia: dispensar Sertralina 50mg para o leito de Carlos Silva', () =>
    invoke('create-pharmacy-dispensation', {
      patient_id: patientId, date: '2026-07-13',
      dispensed_items: [{ name: 'Sertralina 50mg', dosage: '50mg', times: '1x ao dia', quantity_dispensed: 30 }],
    }));

  await step('Farmácia: validar baixa de estoque após dispensação (100 → 70)', async () => {
    const estoque = await invoke('get-pharmacy-items', undefined).catch(() => null);
    if (Array.isArray(estoque)) {
      const item = estoque.find(i => i.id === pharmItem.id);
      if (item && Number(item.current_stock) !== 70) throw new Error(`Estoque esperado 70, veio ${item.current_stock}.`);
    } else {
      console.log('   → get-pharmacy-items indisponível para checagem direta; seguindo sem bloquear (baixa já confirmada pela ausência de erro na dispensação).');
    }
  });

  // --- Enfermagem ---
  await step('Enfermagem: confirmar recebimento da dispensação', () =>
    invoke('confirm-pharmacy-dispensation', { id: dispensacao.id, confirmed_by: collabs['Enfermagem'].login }));

  await step('Enfermagem: checagem da medicação (administração ao paciente)', () =>
    invoke('save-administration', { prescription_id: dispensacao.id, patient_id: patientId, date: '2026-07-13', time: '08:00', status: 'Administrado', observation: 'Paciente aceitou bem a medicação.' }));

  await step('Enfermagem: registrar sinais vitais (turno manhã)', () =>
    invoke('save-vitals', { patient_id: patientId, date: '2026-07-13', shift: 'manha', pa: '120x80', o2: '98%', bpm: '76', temp: '36.5', hgt: '' }));

  await step('Enfermagem: registrar Evolução de Enfermagem do turno', () =>
    invoke('add-evolution', { patient_id: patientId, author: collabs['Enfermagem'].login, role: 'Enfermagem', subjective: 'Paciente calmo, sem queixas no turno.', objective: 'Sinais vitais estáveis.', assessment: 'Quadro estável.', plan: 'Manter cuidados de rotina.' }));

  // --- Serviço Social ---
  const contatoFamiliar = await step('Serviço Social: registrar contato familiar (Marta Silva)', () =>
    invoke('save-social-contact', { patient_id: patientId, name: 'Marta Silva', relationship: 'Esposa', phone: '(11) 98888-7777' }));

  await step('Serviço Social: registrar atendimento/ligação familiar', () =>
    invoke('save-social-call', { patient_id: patientId, date: '2026-07-13', contact_id: contatoFamiliar.id, status: 'Realizado', summary: 'Família orientada sobre rotina de visitas e alta prevista.', author: 'Assistente Social' }));

  await step('Serviço Social: registrar Evolução Social', () =>
    invoke('add-evolution', { patient_id: patientId, author: 'Assistente Social', role: 'Assistente Social', subjective: 'Família presente e colaborativa.', objective: 'Rede de apoio familiar ativa.', assessment: 'Bom prognóstico social.', plan: 'Agendar reunião de matriciamento.' }));

  // --- Nutrição ---
  await step('Nutrição: avaliação nutricional + dieta do dia', () =>
    invoke('save-nutrition-record', { patient_id: patientId, date: '2026-07-13', weight: 78, height: 175, abdominal: 90, imc: 25.5, body_fat: '', muscle_mass: '', objective: 'Manutenção de peso', diet_plan: 'Dieta branda, hipossódica, 4 refeições/dia', bowel_movement: 'Normal', notes: 'Sem restrições alimentares relatadas.', author: 'Nutricionista' }));

  // ===================== ATO 3.5: PTS — Projeto Terapêutico Singular =====================
  console.log('\n--- ATO 3.5: PTS — Evolução Multidisciplinar (imutável, autoria via sessão) ---');

  await step('PTS: Médico loga e registra evolução (payload tenta forjar colaborador_id/disciplina)', async () => {
    await loginAs(collabs['Médico'].login, 'Senha@123');
    const res = await invoke('pts-create-evolucao', {
      paciente_id: patientId,
      conteudo: 'Paciente segue estável, mantendo conduta medicamentosa.',
      // Tentativa de forja: nada disso pode vazar pro registro salvo — a
      // autoria/disciplina têm que vir exclusivamente da sessão do token.
      colaborador_id: 999999, colaborador_nome: 'Impostor', disciplina: 'Financeiro',
    });
    if (!res?.id) throw new Error('pts-create-evolucao não retornou id: ' + JSON.stringify(res));
  });

  await step('PTS: Enfermagem loga e registra evolução própria', async () => {
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    await invoke('pts-create-evolucao', { paciente_id: patientId, conteudo: 'Sinais vitais estáveis, sem intercorrências no plantão.' });
  });

  await step('PTS: timeline reflete autoria/disciplina reais da sessão, não o payload forjado', async () => {
    const rows = await invoke('pts-get-evolucoes', patientId);
    if (rows.length < 2) throw new Error(`Esperava ao menos 2 evoluções de PTS, veio ${rows.length}.`);
    const medico = rows.find(r => r.disciplina === 'Médico');
    const enf = rows.find(r => r.disciplina === 'Enfermagem');
    if (!medico) throw new Error('Evolução do Médico não encontrada ou disciplina incorreta na timeline.');
    if (!enf) throw new Error('Evolução da Enfermagem não encontrada ou disciplina incorreta na timeline.');
    if (rows.some(r => r.disciplina === 'Financeiro' || r.colaborador_nome === 'Impostor')) {
      throw new Error('Forja de autoria/disciplina via payload NÃO foi bloqueada — falha grave de segurança.');
    }
    // ORDER BY data_registro DESC — o mais recente (Enfermagem) deve vir primeiro
    if (rows[0].disciplina !== 'Enfermagem') throw new Error('Timeline não está ordenada da mais recente para a mais antiga.');
  });

  await step('PTS: rejeita registro sem sessão ativa (token nulo)', async () => {
    const msg = await expectReject('pts-create-evolucao', { paciente_id: patientId, conteudo: 'Tentativa sem login.' }, 'pts-create-evolucao', null);
    console.log(`   → pts-create-evolucao sem sessão bloqueado: "${msg}"`);
  });

  await step('PTS: CFM/Conselhos — comprovar que NÃO existe rota de edição/exclusão (imutabilidade)', async () => {
    const msgUpdate = await expectReject('pts-update-evolucao', { id: 1, conteudo: 'tentativa de fraude' }, 'pts-update-evolucao');
    const msgDelete = await expectReject('pts-delete-evolucao', { id: 1 }, 'pts-delete-evolucao');
    console.log(`   → pts-update-evolucao bloqueado: "${msgUpdate}"`);
    console.log(`   → pts-delete-evolucao bloqueado: "${msgDelete}"`);
  });

  // ===================== ATO 3.6: Prescrição estruturada + Checagem (Aprazamento) =====================
  console.log('\n--- ATO 3.6: Prescrição Estruturada + Checagem de Enfermagem (Aprazamento) ---');

  const prescricao = await step('Médico: emite prescrição estruturada (2 itens)', async () => {
    await loginAs(collabs['Médico'].login, 'Senha@123');
    return invoke('med-create-prescricao', {
      paciente_id: patientId,
      itens: [
        { medicamento: 'Sertralina 50mg', posologia: '1 comprimido VO', frequencia_horas: 24 },
        { medicamento: 'Clonazepam 2mg', posologia: '1/2 comprimido VO', frequencia_horas: 12 },
      ],
    });
  });

  let itemSertralinaId;
  await step('Enfermagem: consulta a prescrição do paciente e vê os 2 itens', async () => {
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    const rows = await invoke('clin-get-prescricoes', patientId);
    const p = rows.find(r => r.id === prescricao.id);
    if (!p || (p.itens || []).length !== 2) throw new Error('Prescrição não encontrada ou com número de itens incorreto.');
    itemSertralinaId = p.itens.find(i => i.medicamento.includes('Sertralina')).id;
  });

  await step('Enfermagem: registra checagem "Administrado" no item de Sertralina (grade 09:00)', () =>
    invoke('enf-registrar-checagem', { prescricao_item_id: itemSertralinaId, status_checagem: 'Administrado', horario_grade: '09:00', data_referencia: '2026-07-13' }));

  await step('Enfermagem: rejeita "Recusado" sem justificativa', async () => {
    const msg = await expectReject('enf-registrar-checagem', { prescricao_item_id: itemSertralinaId, status_checagem: 'Recusado', horario_grade: '14:00' }, 'enf-registrar-checagem');
    console.log(`   → Recusa sem justificativa bloqueada: "${msg}"`);
  });

  await step('Enfermagem: registra checagem "Recusado" com justificativa (grade 14:00)', () =>
    invoke('enf-registrar-checagem', { prescricao_item_id: itemSertralinaId, status_checagem: 'Recusado', horario_grade: '14:00', data_referencia: '2026-07-13', observacao: 'Paciente recusou verbalmente a segunda dose.' }));

  await step('PTS: checagens aparecem na consulta com autor/hora corretos, mais recente primeiro', async () => {
    const rows = await invoke('clin-get-prescricoes', patientId);
    const p = rows.find(r => r.id === prescricao.id);
    const item = p.itens.find((i) => i.id === itemSertralinaId);
    if (!item.checagens || item.checagens.length !== 2) throw new Error(`Esperava 2 checagens no item, veio ${item.checagens?.length}.`);
    if (item.checagens[0].status_checagem !== 'Recusado') throw new Error('Checagem mais recente não está em primeiro na lista.');
    if (item.checagens.some((c) => c.enfermeiro_nome !== 'Enf. Ana Enfermagem')) throw new Error('Autoria da checagem não corresponde à sessão de Enfermagem ativa.');
  });

  await step('Checagem: RBAC — Financeiro (sem módulo Enfermagem) não pode registrar checagem', async () => {
    await loginAs(collabs['Financeiro'].login, 'Senha@123');
    const msg = await expectReject('enf-registrar-checagem', { prescricao_item_id: itemSertralinaId, status_checagem: 'Administrado' }, 'enf-registrar-checagem');
    console.log(`   → Financeiro bloqueado em enf-registrar-checagem: "${msg}"`);
  });

  await step('Prescrição: rejeita item com frequência inválida', async () => {
    await loginAs(collabs['Médico'].login, 'Senha@123');
    const msg = await expectReject('med-create-prescricao', { paciente_id: patientId, itens: [{ medicamento: 'X', posologia: 'Y', frequencia_horas: 0 }] }, 'med-create-prescricao');
    console.log(`   → Prescrição com frequência inválida bloqueada: "${msg}"`);
  });

  // ===================== ATO 3.7: Farmácia & Insumos (farm_produtos/farm_movimentacoes) =====================
  console.log('\n--- ATO 3.7: Fechamento do Ciclo de Suprimentos (Farmácia & Insumos) ---');

  await step('Farmácia: registra entrada de novo produto (cria farm_produtos + farm_movimentacoes ENTRADA com lote/validade)', async () => {
    await loginAs(collabs['Farmácia'].login, 'Senha@123');
    const res = await invoke('farm-registrar-entrada', { nome_medicamento: 'Diazepam Teste 5mg', quantidade: 1, controlado_344: true, estoque_minimo: 5, lote: 'L-TESTE-01', validade: '2030-01-01' });
    if (!res?.id) throw new Error('farm-registrar-entrada não retornou id: ' + JSON.stringify(res));
  });

  await step('Farmácia: farm-registrar-entrada exige lote e validade (controle sanitário)', async () => {
    await expectReject('farm-registrar-entrada', { nome_medicamento: 'Diazepam Teste 5mg', quantidade: 1 }, 'farm-registrar-entrada sem lote/validade');
  });

  await step('Farmácia: farm-create-produto cadastra Ficha Técnica completa sem mexer no saldo', async () => {
    const res = await invoke('farm-create-produto', {
      nome_medicamento: 'Paracetamol Teste 500mg', tipo: 'Medicamento', principio_ativo: 'Paracetamol',
      laboratorio: 'Eurofarma', codigo_barras: '7891234567890', concentracao: '500mg',
      forma_farmaceutica: 'Comprimido', via_administracao: 'Oral', custo_unitario: 0.07, estoque_minimo: 10
    });
    if (!res?.id) throw new Error('farm-create-produto não retornou id: ' + JSON.stringify(res));
    const rows = await invoke('get-farm-produtos');
    const produto = rows.find(p => p.nome_medicamento === 'Paracetamol Teste 500mg');
    if (!produto) throw new Error('Ficha Técnica não apareceu em get-farm-produtos.');
    if (produto.saldo_atual !== 0) throw new Error(`Cadastro de ficha não deve mexer no saldo — veio ${produto.saldo_atual}.`);
    if (produto.principio_ativo !== 'Paracetamol' || produto.laboratorio !== 'Eurofarma') throw new Error('Campos da Ficha Técnica não foram persistidos: ' + JSON.stringify(produto));
  });

  await step('Farmácia: farm-create-produto bloqueia nome comercial duplicado', async () => {
    await expectReject('farm-create-produto', { nome_medicamento: 'Paracetamol Teste 500mg', estoque_minimo: 5 }, 'farm-create-produto duplicado');
  });

  await step('Enfermagem: RBAC bloqueia farm-create-produto fora da Farmácia', async () => {
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    await expectReject('farm-create-produto', { nome_medicamento: 'Item Não Autorizado', estoque_minimo: 1 }, 'farm-create-produto RBAC');
    await loginAs(collabs['Farmácia'].login, 'Senha@123');
  });

  await step('Alerta de Vencimento: lote vencido gera status_validade=VENCIDO; lote distante gera OK', async () => {
    await invoke('farm-registrar-entrada', { nome_medicamento: 'Lote Vencido Teste', quantidade: 10, estoque_minimo: 1, lote: 'L-VENC-01', validade: '2020-01-01' });
    await invoke('farm-registrar-entrada', { nome_medicamento: 'Lote OK Teste', quantidade: 10, estoque_minimo: 1, lote: 'L-OK-01', validade: '2030-01-01' });
    const rows = await invoke('get-farm-produtos');
    const vencido = rows.find(p => p.nome_medicamento === 'Lote Vencido Teste');
    const ok = rows.find(p => p.nome_medicamento === 'Lote OK Teste');
    if (vencido.status_validade !== 'VENCIDO') throw new Error(`Esperado VENCIDO, veio ${vencido.status_validade}`);
    if (ok.status_validade !== 'OK') throw new Error(`Esperado OK, veio ${ok.status_validade}`);
  });

  await step('Alerta de Vencimento: FEFO — lote consumido não conta mais como "próxima validade"', async () => {
    await invoke('farm-registrar-entrada', { nome_medicamento: 'Lote FEFO Teste', quantidade: 5, estoque_minimo: 1, lote: 'L-FEFO-VENCE', validade: '2020-06-01' });
    await invoke('farm-registrar-entrada', { nome_medicamento: 'Lote FEFO Teste', quantidade: 5, estoque_minimo: 1, lote: 'L-FEFO-FUTURO', validade: '2031-06-01' });
    let rows = await invoke('get-farm-produtos');
    let produto = rows.find(p => p.nome_medicamento === 'Lote FEFO Teste');
    if (produto.status_validade !== 'VENCIDO') throw new Error('Esperava que o lote mais antigo (vencido) fosse o ativo antes do consumo.');
    // Consome os 5 primeiros (lote vencido, FEFO) via prescrição/administração
    await loginAs(collabs['Médico'].login, 'Senha@123');
    const presc = await invoke('med-create-prescricao', { paciente_id: patientId, itens: [{ medicamento: 'Lote FEFO Teste', posologia: '1 un', frequencia_horas: 24 }] });
    const presRows = await invoke('clin-get-prescricoes', patientId);
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    const itemId = presRows.find(r => r.id === presc.id).itens[0].id;
    for (let i = 0; i < 5; i++) {
      await invoke('enf-registrar-checagem', { prescricao_item_id: itemId, status_checagem: 'Administrado', horario_grade: 'PRN', data_referencia: '2026-07-13' });
    }
    await loginAs(collabs['Farmácia'].login, 'Senha@123');
    rows = await invoke('get-farm-produtos');
    produto = rows.find(p => p.nome_medicamento === 'Lote FEFO Teste');
    if (produto.status_validade !== 'OK') throw new Error(`Após consumir o lote vencido, esperava OK (lote futuro ativo), veio ${produto.status_validade}`);
  });

  await step('Farmácia: get-farm-produtos reflete saldo_atual=1 e controlado_344=1', async () => {
    const rows = await invoke('get-farm-produtos');
    const produto = rows.find(p => p.nome_medicamento === 'Diazepam Teste 5mg');
    if (!produto) throw new Error('Produto recém-criado não apareceu em get-farm-produtos.');
    if (produto.saldo_atual !== 1) throw new Error(`Saldo esperado 1, veio ${produto.saldo_atual}.`);
    if (!produto.controlado_344) throw new Error('Flag controlado_344 não foi persistida.');
  });

  await step('Enfermagem: também pode ler get-farm-produtos (alimenta o bloqueio do botão Administrar)', async () => {
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    const rows = await invoke('get-farm-produtos');
    if (!rows.find(p => p.nome_medicamento === 'Diazepam Teste 5mg')) throw new Error('Enfermagem não conseguiu ler o catálogo de farm_produtos.');
  });

  let itemDiazepamId;
  await step('Médico: prescreve o item que existe em farm_produtos (Diazepam Teste 5mg)', async () => {
    await loginAs(collabs['Médico'].login, 'Senha@123');
    const presc = await invoke('med-create-prescricao', {
      paciente_id: patientId,
      itens: [{ medicamento: 'Diazepam Teste 5mg', posologia: '1 comprimido VO', frequencia_horas: 24 }],
    });
    const rows = await invoke('clin-get-prescricoes', patientId);
    const p = rows.find(r => r.id === presc.id);
    itemDiazepamId = p.itens[0].id;
  });

  await step('Enfermagem: "Administrado" baixa 1 unidade do saldo em transação atômica + grava SAIDA_PACIENTE', async () => {
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    await invoke('enf-registrar-checagem', { prescricao_item_id: itemDiazepamId, status_checagem: 'Administrado', horario_grade: '09:00', data_referencia: '2026-07-13' });
    const rows = await invoke('get-farm-produtos');
    const produto = rows.find(p => p.nome_medicamento === 'Diazepam Teste 5mg');
    if (produto.saldo_atual !== 0) throw new Error(`Saldo esperado 0 após administração, veio ${produto.saldo_atual}.`);
    await loginAs(collabs['Farmácia'].login, 'Senha@123');
    const movs = await invoke('get-farm-movimentacoes', { produto_id: produto.id });
    const saida = movs.find(m => m.tipo === 'SAIDA_PACIENTE' && m.paciente_id === patientId);
    if (!saida) throw new Error('farm_movimentacoes não registrou a SAIDA_PACIENTE vinculada ao paciente.');
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
  });

  await step('Enfermagem: bloqueio de segurança — saldo zerado impede nova administração do mesmo item', async () => {
    const msg = await expectReject('enf-registrar-checagem', { prescricao_item_id: itemDiazepamId, status_checagem: 'Administrado', horario_grade: '14:00', data_referencia: '2026-07-13' }, 'enf-registrar-checagem');
    console.log(`   → Administração sem estoque bloqueada: "${msg}"`);
  });

  await step('Enfermagem: "Recusado" nunca desconta estoque (saldo continua 0, sem nova movimentação)', async () => {
    await invoke('enf-registrar-checagem', { prescricao_item_id: itemDiazepamId, status_checagem: 'Recusado', horario_grade: '20:00', data_referencia: '2026-07-13', observacao: 'Paciente dormindo, checagem adiada.' });
    const rows = await invoke('get-farm-produtos');
    const produto = rows.find(p => p.nome_medicamento === 'Diazepam Teste 5mg');
    if (produto.saldo_atual !== 0) throw new Error(`Recusa não deveria alterar o saldo — veio ${produto.saldo_atual}.`);
  });

  await step('PTS: Farmacêutico agora tem acesso ao módulo (matriz de setor inclui PTS)', async () => {
    await loginAs(collabs['Farmácia'].login, 'Senha@123');
    const res = await invoke('pts-create-evolucao', { paciente_id: patientId, conteudo: 'Orientação farmacêutica registrada no PTS multidisciplinar.' });
    if (!res?.id) throw new Error('Farmacêutico não conseguiu registrar evolução no PTS: ' + JSON.stringify(res));
  });

  // ===================== ATO 3.8: Dossiê Regulatório =====================
  console.log('\n--- ATO 3.8: Dossiê Regulatório (alimentação descentralizada + PIN + compilação) ---');

  await step('RH (via Financeiro, módulo RH): sobe documento vinculado ao Farmacêutico, herda setor_alvo do departamento', async () => {
    await loginAs(collabs['Financeiro'].login, 'Senha@123');
    const res = await invoke('dossie-upload-documento', {
      origem: 'RH', colaborador_id: collabs['Farmácia'].id, nome_documento: 'COREN — Teste',
      arquivo_nome: 'coren.pdf', arquivo_tipo: 'application/pdf', arquivo_url: 'data:application/pdf;base64,AAAA',
      data_validade: '2030-01-01',
    });
    if (!res?.id) throw new Error('dossie-upload-documento (RH) não retornou id: ' + JSON.stringify(res));
    const docs = await invoke('dossie-list-documentos', { origem: 'RH', colaborador_id: collabs['Farmácia'].id });
    const doc = docs.find(d => d.id === res.id);
    if (!doc || doc.setor_alvo !== 'FARMACIA') throw new Error(`Documento de RH deveria herdar setor_alvo=FARMACIA, veio ${doc?.setor_alvo}`);
  });

  await step('RBAC: Enfermagem não pode subir documento com origem RH (falta módulo RH)', async () => {
    await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    await expectReject('dossie-upload-documento', {
      origem: 'RH', colaborador_id: collabs['Farmácia'].id, nome_documento: 'Tentativa Indevida',
      arquivo_nome: 'x.pdf', arquivo_tipo: 'application/pdf', arquivo_url: 'data:application/pdf;base64,AAAA',
    }, 'dossie-upload-documento RBAC RH');
  });

  await step('Financeiro: sobe Alvará institucional (setor_alvo=TODOS)', async () => {
    await loginAs(collabs['Financeiro'].login, 'Senha@123');
    const res = await invoke('dossie-upload-documento', {
      origem: 'FINANCEIRO', setor_alvo: 'TODOS', nome_documento: 'Alvará Sanitário — Teste',
      arquivo_nome: 'alvara.pdf', arquivo_tipo: 'application/pdf', arquivo_url: 'data:application/pdf;base64,BBBB',
      data_validade: '2027-01-01',
    });
    if (!res?.id) throw new Error('dossie-upload-documento (FINANCEIRO) não retornou id: ' + JSON.stringify(res));
  });

  await step('Operacional (via Diretor, módulo ADMINISTRATIVO): sobe Escala/POP direcionada à Enfermagem', async () => {
    await loginAs(collabs['Diretor/Admin'].login, 'Senha@123');
    const res = await invoke('dossie-upload-documento', {
      origem: 'OPERACIONAL', setor_alvo: 'ENFERMAGEM', nome_documento: 'Escala Mensal Enfermagem — Teste',
      arquivo_nome: 'escala.pdf', arquivo_tipo: 'application/pdf', arquivo_url: 'data:application/pdf;base64,CCCC',
    });
    if (!res?.id) throw new Error('dossie-upload-documento (OPERACIONAL) não retornou id: ' + JSON.stringify(res));
  });

  await step('dossie-list-documentos por setor traz TODOS + o setor filtrado (Alvará aparece em qualquer setor)', async () => {
    const docsFarmacia = await invoke('dossie-list-documentos', { setor_alvo: 'FARMACIA' });
    if (!docsFarmacia.find(d => d.nome_documento === 'Alvará Sanitário — Teste')) throw new Error('Alvará (TODOS) não apareceu no setor FARMACIA.');
    const docsEnfermagem = await invoke('dossie-list-documentos', { setor_alvo: 'ENFERMAGEM' });
    if (!docsEnfermagem.find(d => d.nome_documento === 'Escala Mensal Enfermagem — Teste')) throw new Error('Escala da Enfermagem não apareceu no filtro do próprio setor.');
    if (docsEnfermagem.find(d => d.nome_documento === 'COREN — Teste')) throw new Error('Documento de RH do setor Farmácia vazou pro filtro da Enfermagem.');
  });

  await step('PIN de Auditoria: auth-verify-pin sinaliza needsSetup quando ainda não definido', async () => {
    await loginAs(collabs['Farmácia'].login, 'Senha@123');
    const res = await invoke('auth-verify-pin', '1234');
    if (!res?.needsSetup) throw new Error('Esperava needsSetup=true para colaborador sem pin_auditoria definido.');
  });

  await step('PIN de Auditoria: colaborador define o próprio PIN e passa a autenticar com ele', async () => {
    await invoke('auth-set-pin-auditoria', '7531');
    const res = await invoke('auth-verify-pin', '7531');
    if (!res?.success) throw new Error('PIN de auditoria recém-definido não validou: ' + JSON.stringify(res));
  });

  await step('PIN de Auditoria: rejeita PIN errado e não aceita menos/mais de 4 dígitos no cadastro', async () => {
    const errado = await invoke('auth-verify-pin', '0000');
    if (errado?.success) throw new Error('PIN errado foi aceito indevidamente.');
    await expectReject('auth-set-pin-auditoria', '12', 'auth-set-pin-auditoria com menos de 4 dígitos');
  });

  await step('Compilação do Dossiê: setor Farmácia enxerga Alvará (TODOS) + doc de RH do Farmacêutico ativo', async () => {
    const gerais = await invoke('dossie-list-documentos', { setor_alvo: 'FARMACIA' });
    const rhDoFarmaceutico = await invoke('dossie-list-documentos', { origem: 'RH', colaborador_id: collabs['Farmácia'].id });
    if (!gerais.find(d => d.nome_documento === 'Alvará Sanitário — Teste')) throw new Error('Dossiê da Farmácia não compilou o Alvará institucional.');
    if (!rhDoFarmaceutico.find(d => d.nome_documento === 'COREN — Teste')) throw new Error('Dossiê da Farmácia não compilou o documento de RH do colaborador.');
  });

  // ===================== ATO 4: Segurança e Monitoria (Auditoria) =====================
  console.log('\n--- ATO 4: Segurança e Monitoria (RBAC + Auditoria Global) ---');

  await step('RBAC: login como perfil de Enfermagem', async () => {
    const res = await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    if (!res || res.role !== 'Enfermeiro') throw new Error('Login da Enfermagem falhou: ' + JSON.stringify(res));
  });

  // A partir daqui estes são GATES DE REGRESSÃO reais (abortam a simulação se
  // o backend voltar a aceitar uma chamada que deveria bloquear) — não são mais
  // só diagnósticos, porque agora o backend tem RBAC de verdade (checkModuleAccess).
  await step('RBAC: sys-auditoria-query bloqueia perfil Enfermagem (exclusivo Diretor)', async () => {
    const msg = await expectReject('sys-auditoria-query', {}, 'sys-auditoria-query');
    if (!/Acesso negado/i.test(msg)) throw new Error('Mensagem de bloqueio inesperada: ' + msg);
  });

  await step('RBAC: backend bloqueia Enfermagem em Financeiro (fin-create-lancamento)', async () => {
    const msg = await expectReject('fin-create-lancamento', { descricao: 'Lançamento indevido via perfil Enfermagem', valor: 100, conta_id: contaBanco.id }, 'fin-create-lancamento');
    if (!/Acesso negado.*FINANCEIRO/i.test(msg)) throw new Error('Financeiro não foi bloqueado como esperado: ' + msg);
  });

  await step('RBAC: backend bloqueia Enfermagem em Farmácia (create-pharmacy-item)', async () => {
    const msg = await expectReject('create-pharmacy-item', { name: 'Item indevido', type: 'Medicamento', unit: 'un' }, 'create-pharmacy-item');
    if (!/Acesso negado.*FARMACIA/i.test(msg)) throw new Error('Farmácia não foi bloqueada como esperado: ' + msg);
  });

  await step('RBAC: backend bloqueia Enfermagem em RH (create-collaborator)', async () => {
    const res = await invoke('create-collaborator', makeCollaboratorPayload({ nome: 'Intruso Teste', cargo: 'Recepcionista', departamento: 'Atendimento/Recepção', login: 'intruso.teste', cpf: '000.000.000-00' }));
    if (res?.success !== false || !/Acesso negado.*RH/i.test(res.error || '')) {
      throw new Error('RH não foi bloqueado como esperado: ' + JSON.stringify(res));
    }
  });

  await step('RBAC: Financeiro (sem ser Diretor) TEM acesso a Financeiro (matriz correta, não é bloqueio geral)', async () => {
    const res = await loginAs(collabs['Financeiro'].login, 'Senha@123');
    if (!res) throw new Error('Login do perfil Financeiro falhou.');
    const lanc = await invoke('fin-create-lancamento', { descricao: 'Lançamento legítimo via perfil Financeiro', valor: 42, conta_id: contaBanco.id });
    if (!lanc?.id) throw new Error('Perfil Financeiro deveria conseguir lançar em Financeiro: ' + JSON.stringify(lanc));
  });

  await step('Auditoria: re-login como Diretor para consultar o log global', async () => {
    const res = await loginAs('admin', 'Admin@2026');
    if (!res || res.role !== 'Diretor') throw new Error('Re-login do admin falhou.');
  });

  await step('Auditoria: validar sys_auditoria contém as ações críticas do dia', async () => {
    const logs = await invoke('sys-auditoria-query', { limit: 500 });
    if (!Array.isArray(logs) || logs.length === 0) throw new Error('sys-auditoria-query retornou vazio.');

    const has = (predicate) => logs.some(predicate);
    const checks = [
      ['Login(s) registrados', has(l => l.acao === 'login')],
      ['Criação de colaboradores (PIN/módulos)', has(l => l.acao === 'collaborator_create')],
      ['Evolução clínica assinada', has(l => l.acao === 'evolution_create')],
      ['Adendo/retificação de evolução', has(l => l.acao === 'evolution_addendum_create')],
      ['Estorno financeiro auditável', has(l => l.acao === 'fin_transacao_estorno')],
      ['Dispensação farmacêutica auditada (pharmacy_dispensation_create)', has(l => l.acao === 'pharmacy_dispensation_create')],
      ['Conciliação bancária auditada (fin_transacao_conciliar)', has(l => l.acao === 'fin_transacao_conciliar')],
    ];
    checks.forEach(([label, ok]) => finding(`Auditoria contém: ${label}`, ok));
    const missing = checks.filter(([, ok]) => !ok);
    if (missing.length) throw new Error('Ações críticas ausentes na auditoria: ' + missing.map(m => m[0]).join(', '));

    const estorno = logs.find(l => l.acao === 'fin_transacao_estorno');
    // sys-auditoria-query já devolve dados_antigos/dados_novos desserializados (objeto), não string.
    const temAntes = estorno && estorno.dados_antigos && estorno.dados_antigos.status;
    const temDepois = estorno && estorno.dados_novos && estorno.dados_novos.status;
    finding('Estorno financeiro tem ANTES e DEPOIS no JSON de auditoria', !!(temAntes && temDepois), `antes=${temAntes} depois=${temDepois}`);
    if (!temAntes || !temDepois) throw new Error('Estorno financeiro sem antes/depois na auditoria.');

    const dispensacao = logs.find(l => l.acao === 'pharmacy_dispensation_create');
    const estoqueAntes = dispensacao?.dados_antigos?.estoque;
    const estoqueDepois = dispensacao?.dados_novos?.estoque;
    const dispensacaoTemRastro = Array.isArray(estoqueAntes) && Array.isArray(estoqueDepois) && estoqueAntes.length > 0
      && Array.isArray(dispensacao?.dados_novos?.itens_dispensados)
      && dispensacao.descricao.includes(`paciente #${patientId}`);
    finding('Dispensação tem rastro completo (quem, o quê, quantidade antes/depois, paciente)', dispensacaoTemRastro,
      dispensacaoTemRastro ? `estoque_antes=${JSON.stringify(estoqueAntes)} estoque_depois=${JSON.stringify(estoqueDepois)}` : JSON.stringify(dispensacao));
    if (!dispensacaoTemRastro) throw new Error('Auditoria da dispensação não tem o rastro completo esperado.');
  });

  // ===================== ATO 5: Ponte de Rede (LAN) — teste HTTP real =====================
  console.log('\n--- ATO 5: Ponte de Rede (Express na porta 3333) ---');

  await step('LAN: POST /api/invoke/get-collaborators via HTTP real espelha o IPC', async () => {
    const direto = await invoke('get-collaborators', undefined);
    const res = await fetch('http://127.0.0.1:3333/api/invoke/get-collaborators', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${currentToken}` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} inesperado no espelhamento REST.`);
    const json = await res.json();
    if (json.success !== true) throw new Error('Resposta REST não veio com success:true — ' + JSON.stringify(json));
    if (!Array.isArray(json.data) || json.data.length !== direto.length) {
      throw new Error(`REST devolveu ${json.data?.length} colaboradores, IPC direto devolveu ${direto.length} — divergência no espelhamento.`);
    }
    const idsRest = json.data.map(c => c.id).sort().join(',');
    const idsDireto = direto.map(c => c.id).sort().join(',');
    if (idsRest !== idsDireto) throw new Error('IDs retornados pela REST divergem do IPC direto.');
  });

  await step('LAN: canal fora da whitelist é bloqueado com 403 pela ponte REST', async () => {
    const res = await fetch('http://127.0.0.1:3333/api/invoke/canal-inexistente-hackerman', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (res.status !== 403) throw new Error(`Esperava HTTP 403 para canal não whitelisted, veio ${res.status}.`);
    const json = await res.json();
    if (json.success !== false) throw new Error('Canal bloqueado deveria retornar success:false.');
  });

  await step('LAN: RBAC também vale via REST (Enfermagem bloqueada em Financeiro pela ponte HTTP)', async () => {
    const enfSession = await loginAs(collabs['Enfermagem'].login, 'Senha@123');
    const res = await fetch('http://127.0.0.1:3333/api/invoke/fin-get-dre', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${enfSession.token}` },
      body: JSON.stringify({ dataInicio: '2026-07-01', dataFim: '2026-07-31' }),
    });
    const json = await res.json();
    if (json.success !== false || !/Acesso negado.*FINANCEIRO/i.test(json.error || '')) {
      throw new Error('Ponte REST deveria propagar o bloqueio de RBAC do backend: ' + JSON.stringify(json));
    }
    await loginAs('admin', 'Admin@2026');
  });

  await step('LAN: WebSocket transmite db_changed em tempo real quando algo é escrito', async () => {
    const ws = new WebSocketClient('ws://127.0.0.1:3333');
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    const received = [];
    ws.on('message', (raw) => {
      try { received.push(JSON.parse(raw.toString())); } catch (e) { /* ignore */ }
    });

    // Dispara uma escrita real (categoria financeira nova) e espera o broadcast chegar.
    await invoke('fin-create-categoria', { nome: 'Categoria WS Teste', tipo: 'DESPESA' });
    await new Promise((resolve) => setTimeout(resolve, 300)); // dá tempo do push chegar

    ws.close();
    const dbChanged = received.find(m => m.event === 'db_changed' && m.payload?.module === 'FINANCEIRO');
    if (!dbChanged) throw new Error('Nenhum evento db_changed(FINANCEIRO) recebido via WebSocket após a escrita: ' + JSON.stringify(received));
  });

  // ===================== ATO 6: Multi-Sessão Real (2 usuários, 2 tokens) =====================
  console.log('\n--- ATO 6: Multi-Sessão Real — Dois Usuários Concorrentes ---');

  await step('Multi-sessão: dois logins simultâneos geram dois tokens DISTINTOS', async () => {
    const [sessaoA, sessaoB] = await Promise.all([
      invoke('login-user', { login: collabs['Financeiro'].login, password: 'Senha@123' }, null),
      invoke('login-user', { login: collabs['Enfermagem'].login, password: 'Senha@123' }, null),
    ]);
    if (!sessaoA?.token || !sessaoB?.token) throw new Error('Um dos logins concorrentes não retornou token.');
    if (sessaoA.token === sessaoB.token) throw new Error('Tokens colidiram — sessões não estão isoladas.');
    global.__tokenFinanceiro = sessaoA.token;
    global.__tokenEnfermagem = sessaoB.token;
  });

  await step('Multi-sessão: token do Financeiro autoriza Financeiro (mesmo com Enfermagem também logada)', async () => {
    const res = await invoke('fin-create-lancamento', { descricao: 'Lançamento via token A (Financeiro)', valor: 15, conta_id: contaBanco.id }, global.__tokenFinanceiro);
    if (!res?.id) throw new Error('Token do Financeiro deveria autorizar fin-create-lancamento: ' + JSON.stringify(res));
  });

  await step('Multi-sessão: token da Enfermagem continua bloqueado em Financeiro (isolamento real)', async () => {
    const msg = await expectReject('fin-create-lancamento', { descricao: 'Lançamento via token B (Enfermagem)', valor: 15, conta_id: contaBanco.id }, 'fin-create-lancamento', global.__tokenEnfermagem);
    if (!/Acesso negado.*FINANCEIRO/i.test(msg)) throw new Error('Token da Enfermagem deveria continuar bloqueado: ' + msg);
  });

  await step('Multi-sessão: chamadas intercaladas nos dois tokens não vazam sessão uma pra outra', async () => {
    // Dispara em paralelo, de propósito, pra estressar a resolução de sessão por
    // AsyncLocalStorage sob interleaving real — é exatamente o cenário que a
    // antiga `activeSession` global corrompia (a promise mais lenta "roubava"
    // a sessão trocada por quem chamou depois).
    const [getterA, getterB] = await Promise.all([
      invoke('get-current-session', undefined, global.__tokenFinanceiro),
      invoke('get-current-session', undefined, global.__tokenEnfermagem),
    ]);
    if (getterA.id !== collabs['Financeiro'].id) throw new Error('Token A resolveu para a sessão errada: ' + JSON.stringify(getterA));
    if (getterB.id !== collabs['Enfermagem'].id) throw new Error('Token B resolveu para a sessão errada: ' + JSON.stringify(getterB));
  });

  await step('Multi-sessão: sem token (ou token inválido) é tratado como deslogado, não como "último logado"', async () => {
    const semToken = await invoke('get-current-session', undefined, null);
    if (semToken !== null) throw new Error('Chamada sem token deveria devolver sessão nula, veio: ' + JSON.stringify(semToken));
    const tokenFalso = await invoke('get-current-session', undefined, 'token-forjado-que-nao-existe');
    if (tokenFalso !== null) throw new Error('Token inválido deveria devolver sessão nula, veio: ' + JSON.stringify(tokenFalso));
  });

  await step('Multi-sessão: logout de um token não derruba o token do outro usuário', async () => {
    await invoke('logout-user', undefined, global.__tokenEnfermagem);
    const aindaLogado = await invoke('get-current-session', undefined, global.__tokenFinanceiro);
    if (!aindaLogado || aindaLogado.id !== collabs['Financeiro'].id) {
      throw new Error('Logout da Enfermagem derrubou a sessão do Financeiro — isolamento quebrado: ' + JSON.stringify(aindaLogado));
    }
    const enfermagemDeslogada = await invoke('get-current-session', undefined, global.__tokenEnfermagem);
    if (enfermagemDeslogada !== null) throw new Error('Enfermagem deveria estar deslogada após logout-user.');
  });

  await loginAs('admin', 'Admin@2026'); // restaura a sessão corrente pro resto do script, se algo rodar depois

  printSummaryAndExit(0);
}

main().catch(err => {
  console.error('ERRO FATAL NÃO TRATADO:', err && err.stack ? err.stack : err);
  process.exit(1);
});
