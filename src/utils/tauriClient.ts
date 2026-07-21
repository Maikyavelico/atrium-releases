// Cliente usado como implementação de getIpc() (src/utils/ipc.ts) quando a UI
// está rodando dentro da webview do Tauri. Mesma assinatura de apiClient.ts —
// nenhuma página precisa saber qual runtime está por trás de getIpc().
//
// Migração incremental: só os canais já portados para comandos Rust (ver
// src-tauri/src/commands.rs) estão mapeados aqui. Chamar um canal ainda não
// portado lança um erro explícito em vez de falhar silenciosamente — assim
// fica óbvio, durante o desenvolvimento, qual módulo falta migrar.
import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';
import { check as checkForUpdate } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getAuthToken } from './authToken';

// Pub/sub minimalista para os eventos do updater nativo (Tauri), espelhando os
// canais que o Electron emitia via preload ('updater:available', 'updater:progress',
// 'updater:downloaded'). UpdaterNotification.tsx consome via getIpc().onUpdaterEvent
// sem saber qual runtime está por trás.
type UpdaterListener = (payload: unknown) => void;
const updaterListeners: Record<string, Set<UpdaterListener>> = {};

function emitUpdaterEvent(channel: string, payload?: unknown) {
  updaterListeners[channel]?.forEach((cb) => cb(payload));
}

function onUpdaterEvent(channel: string, callback: UpdaterListener) {
  const set = updaterListeners[channel] ?? (updaterListeners[channel] = new Set());
  set.add(callback);
  return () => set.delete(callback);
}

let updateCheckStarted = false;

// Dispara a checagem de atualização uma única vez por sessão do app. Silenciosa
// (sem diálogo nativo): a UI (UpdaterNotification.tsx) reage aos eventos emitidos
// aqui para mostrar a barra de progresso e o botão de reiniciar.
async function runUpdateCheck() {
  if (updateCheckStarted || !isTauri()) return;
  updateCheckStarted = true;
  try {
    const update = await checkForUpdate();
    if (!update?.available) return;
    emitUpdaterEvent('updater:available');
    let downloaded = 0;
    let total = 0;
    await update.downloadAndInstall((event) => {
      switch (event.event) {
        case 'Started':
          total = event.data.contentLength ?? 0;
          break;
        case 'Progress':
          downloaded += event.data.chunkLength;
          emitUpdaterEvent('updater:progress', { percent: total ? (downloaded / total) * 100 : 0 });
          break;
        case 'Finished':
          emitUpdaterEvent('updater:downloaded');
          break;
      }
    });
  } catch (err) {
    console.error('Falha ao verificar atualizações do ATRIUM:', err);
  }
}

if (isTauri()) {
  runUpdateCheck();
}

const CHANNEL_TO_COMMAND: Record<string, string> = {
  'login-user': 'login_user',
  'logout-user': 'logout_user',
  'get-current-session': 'get_current_session',
  'verify-my-password': 'verify_my_password',
  'get-clinica-dados': 'get_clinica_dados',
  'save-clinica-dados': 'save_clinica_dados',
  'get-patients': 'get_patients',
  'get-all-patients': 'get_all_patients',
  'get-patient-by-id': 'get_patient_by_id',
  'find-patients-by-cpf': 'find_patients_by_cpf',
  'add-patient': 'add_patient',
  'edit-patient': 'edit_patient',
  'update-patient-status': 'update_patient_status',
  'get-collaborators': 'get_collaborators',
  'create-collaborator': 'create_collaborator',
  'update-collaborator': 'update_collaborator',
  'get-medical-profile': 'get_medical_profile',
  'update-medical-profile': 'update_medical_profile',
  'get-medical-records': 'get_medical_records',
  'add-medical-record': 'add_medical_record',
  'get-evolutions': 'get_evolutions',
  'add-evolution': 'add_evolution',
  'get-evolution-addendums': 'get_evolution_addendums',
  'add-evolution-addendum': 'add_evolution_addendum',
  'get-archive-dossier': 'get_archive_dossier',
  'get-vitals': 'get_vitals',
  'save-vitals': 'save_vitals',
  'finalize-vitals': 'finalize_vitals',
  'get-prescriptions': 'get_prescriptions',
  'get-administrations': 'get_administrations',
  'save-administration': 'save_administration',
  'get-enfermagem-badges': 'get_enfermagem_badges',
  'get-trichotomies': 'get_trichotomies',
  'get-all-trichotomies': 'get_all_trichotomies',
  'add-trichotomy': 'add_trichotomy',
  'get-nursing-alerts': 'get_nursing_alerts',
  'add-nursing-alert': 'add_nursing_alert',
  'resolve-nursing-alert': 'resolve_nursing_alert',
  'get-farm-produtos': 'get_farm_produtos',
  'farm-create-produto': 'farm_create_produto',
  'get-farm-movimentacoes': 'get_farm_movimentacoes',
  'farm-registrar-entrada': 'farm_registrar_entrada',
  'get-farm-demandas': 'get_farm_demandas',
  'resolve-farm-demanda': 'resolve_farm_demanda',
  'get-special-prescriptions': 'get_special_prescriptions',
  'create-special-prescription': 'create_special_prescription',
  'get-active-prescriptions': 'get_active_prescriptions',
  'create-pharmacy-dispensation': 'create_pharmacy_dispensation',
  'get-pharmacy-dispensations': 'get_pharmacy_dispensations',
  'confirm-pharmacy-dispensation': 'confirm_pharmacy_dispensation',
  'get-pharmacy-requests': 'get_pharmacy_requests',
  'create-pharmacy-request': 'create_pharmacy_request',
  'update-pharmacy-request': 'update_pharmacy_request',
  'get-pharmacy-patient-report': 'get_pharmacy_patient_report',
  'get-time-records': 'get_time_records',
  'save-time-record': 'save_time_record',
  'save-time-records-bulk': 'save_time_records_bulk',
  'close-month-ponto': 'close_month_ponto',
  'finalize-month-ponto': 'finalize_month_ponto',
  'delete-time-record': 'delete_time_record',
  'get-ponto-justifications': 'get_ponto_justifications',
  'save-ponto-justification': 'save_ponto_justification',
  'approve-ponto-justification': 'approve_ponto_justification',
  'delete-ponto-justification': 'delete_ponto_justification',
  'get-medical-certificates': 'get_medical_certificates',
  'save-medical-certificate': 'save_medical_certificate',
  'approve-medical-certificate': 'approve_medical_certificate',
  'delete-medical-certificate': 'delete_medical_certificate',
  'get-work-schedules': 'get_work_schedules',
  'create-work-schedule': 'create_work_schedule',
  'delete-work-schedule': 'delete_work_schedule',
  'get-leitos-livres': 'get_leitos_livres',
  'fin-list-convenios': 'fin_list_convenios',
  'save-photo': 'save_photo',
  'create-admissao-completa': 'create_admissao_completa',
};

// Canais cujo comando Rust exige o token de sessão como argumento nomeado
// `token` (o Electron injetava isso automaticamente via __authEnvelope no
// preload; aqui é explícito porque não há equivalente ao AsyncLocalStorage
// do lado do processo Tauri para essas chamadas).
const CHANNELS_REQUIRING_TOKEN = new Set([
  'logout-user',
  'get-current-session',
  'verify-my-password',
  'create-collaborator',
  'update-collaborator',
  'add-evolution-addendum',
  'get-farm-produtos',
  'farm-create-produto',
  'get-farm-movimentacoes',
  'farm-registrar-entrada',
  'create-special-prescription',
  'create-pharmacy-dispensation',
  'confirm-pharmacy-dispensation',
]);

// Traduz o payload posicional usado nas chamadas existentes (getIpc()!.invoke(
// canal, payload)) para o objeto de argumentos nomeados que cada comando Rust
// espera — os nomes dos parâmetros em commands.rs.
const ARG_SHAPE: Record<string, (payload: any) => Record<string, unknown>> = {
  'login-user': (p) => ({ login: p?.login, password: p?.password }),
  'logout-user': () => ({}),
  'get-current-session': () => ({}),
  'verify-my-password': (p) => ({ password: p?.password }),
  'get-clinica-dados': () => ({}),
  'save-clinica-dados': (p) => ({ dados: p }),
  'get-patients': () => ({}),
  'get-all-patients': () => ({}),
  'get-patient-by-id': (p) => ({ id: typeof p === 'object' ? p?.id : p }),
  'find-patients-by-cpf': (p) => ({ cpf: typeof p === 'object' ? p?.cpf : p }),
  'add-patient': (p) => ({ patient: p }),
  'edit-patient': (p) => ({ patient: p }),
  'update-patient-status': (p) => ({ id: p?.id, status: p?.status, altaType: p?.alta_type ?? null }),
  'get-collaborators': () => ({}),
  'create-collaborator': (p) => ({
    input: {
      name: p?.name,
      role: p?.role,
      department: p?.department,
      status: p?.status,
      phone: p?.phone,
      email: p?.email,
      formData: p?.formData ?? {},
      plainPassword: p?.plainPassword ?? null,
      photoBase64: p?.photo_base64 ?? null,
      contractType: p?.contract_type ?? null,
      baseSalary: p?.base_salary ?? null,
      admissionDate: p?.admission_date ?? null,
      transportAllowance: p?.transport_allowance ?? null,
      unhealthinessBonus: p?.unhealthiness_bonus ?? null,
      nightShiftBonus: p?.night_shift_bonus ?? null,
      fixedBonus: p?.fixed_bonus ?? null,
      bankCode: p?.bank_code ?? null,
      agency: p?.agency ?? null,
      accountNumber: p?.account_number ?? null,
      accountType: p?.account_type ?? null,
      pixKey: p?.pix_key ?? null,
    },
  }),
  'update-collaborator': (p) => ({
    input: {
      id: p?.id,
      name: p?.name,
      role: p?.role,
      department: p?.department,
      status: p?.status,
      phone: p?.phone,
      email: p?.email,
      formData: p?.formData ?? {},
      plainPassword: p?.plainPassword ?? null,
      photoBase64: p?.photo_base64 ?? null,
      contractType: p?.contract_type ?? null,
      baseSalary: p?.base_salary ?? null,
      admissionDate: p?.admission_date ?? null,
      transportAllowance: p?.transport_allowance ?? null,
      unhealthinessBonus: p?.unhealthiness_bonus ?? null,
      nightShiftBonus: p?.night_shift_bonus ?? null,
      fixedBonus: p?.fixed_bonus ?? null,
      bankCode: p?.bank_code ?? null,
      agency: p?.agency ?? null,
      accountNumber: p?.account_number ?? null,
      accountType: p?.account_type ?? null,
      pixKey: p?.pix_key ?? null,
    },
  }),
  'get-medical-profile': (p) => ({ patientId: typeof p === 'object' ? p?.id : p }),
  'update-medical-profile': (p) => ({ profile: p }),
  'get-medical-records': (p) => ({ patientId: typeof p === 'object' ? p?.id : p }),
  'add-medical-record': (p) => ({ record: p }),
  'get-evolutions': (p) => ({ patientId: typeof p === 'object' ? p?.id : p }),
  'add-evolution': (p) => ({ ev: p }),
  'get-evolution-addendums': (p) => ({ evolutionId: typeof p === 'object' ? p?.id : p }),
  'add-evolution-addendum': (p) => ({ input: { evolutionId: p?.evolution_id, texto: p?.texto } }),
  'get-archive-dossier': (p) => ({ patientId: typeof p === 'object' ? p?.id : p }),
  'get-vitals': (p) => ({ date: p }),
  'save-vitals': (p) => ({
    vitals: {
      patientId: p?.patient_id,
      date: p?.date,
      shift: p?.shift,
      pa: p?.pa ?? null,
      o2: p?.o2 ?? null,
      bpm: p?.bpm ?? null,
      temp: p?.temp ?? null,
      hgt: p?.hgt ?? null,
    },
  }),
  'finalize-vitals': (p) => ({ patientId: p?.patient_id, date: p?.date }),
  'get-prescriptions': (p) => ({ patientId: typeof p === 'object' ? p?.id : p }),
  // Electron chamava com 2 args posicionais (patientId, date); invoke() aqui
  // vira um array [patientId, date] quando há mais de 1 argumento.
  'get-administrations': (p) => ({
    patientId: Array.isArray(p) ? p[0] : p,
    date: Array.isArray(p) ? p[1] : undefined,
  }),
  'save-administration': (p) => ({
    data: {
      prescriptionId: p?.prescription_id,
      patientId: p?.patient_id,
      date: p?.date,
      time: p?.time,
      status: p?.status,
      observation: p?.observation ?? null,
    },
  }),
  'get-enfermagem-badges': (p) => ({ date: p?.date ?? null }),
  'get-trichotomies': (p) => ({ patientId: typeof p === 'object' ? p?.id : p }),
  'get-all-trichotomies': () => ({}),
  'add-trichotomy': (p) => ({
    data: { patientId: p?.patient_id, type: p?.type, author: p?.author, notes: p?.notes ?? null },
  }),
  'get-nursing-alerts': () => ({}),
  'add-nursing-alert': (p) => ({
    data: { message: p?.message, targetSector: p?.target_sector, author: p?.author },
  }),
  'resolve-nursing-alert': (p) => ({ input: { id: p?.id, resolverName: p?.resolver_name } }),
  'get-farm-produtos': () => ({}),
  'farm-create-produto': (p) => ({
    input: {
      nomeMedicamento: p?.nome_medicamento,
      controlado344: !!p?.controlado_344,
      estoqueMinimo: Number(p?.estoque_minimo) || 0,
      tipo: p?.tipo ?? null,
      principioAtivo: p?.principio_ativo || null,
      laboratorio: p?.laboratorio || null,
      codigoBarras: p?.codigo_barras || null,
      concentracao: p?.concentracao || null,
      formaFarmaceutica: p?.forma_farmaceutica || null,
      viaAdministracao: p?.via_administracao || null,
      custoUnitario: p?.custo_unitario != null ? Number(p.custo_unitario) : null,
      lote: p?.lote || null,
      validade: p?.validade || null,
      quantidadeInicial: p?.quantidade_inicial != null ? String(p.quantidade_inicial) : null,
    },
  }),
  'get-farm-movimentacoes': (p) => ({ produtoId: p?.produto_id ?? null }),
  'farm-registrar-entrada': (p) => ({
    input: {
      nomeMedicamento: p?.nome_medicamento,
      quantidade: Number(p?.quantidade),
      controlado344: !!p?.controlado_344,
      estoqueMinimo: p?.estoque_minimo != null ? Number(p.estoque_minimo) : null,
      lote: p?.lote,
      validade: p?.validade,
    },
  }),
  'get-farm-demandas': (p) => ({ tipoDemanda: p?.tipo_demanda ?? null, status: p?.status ?? null }),
  'resolve-farm-demanda': (p) => ({ id: p?.id }),
  'get-special-prescriptions': (p) => ({ patientId: p?.patient_id ?? null }),
  'create-special-prescription': (p) => ({
    input: {
      patientId: p?.patient_id,
      patientName: p?.patient_name ?? null,
      patientAddress: p?.patient_address ?? null,
      tipo: p?.tipo,
      items: (p?.items || []).map((i: any) => ({
        farmaco: i?.farmaco,
        concentracao: i?.concentracao ?? null,
        forma: i?.forma ?? null,
        quantidade: i?.quantidade ?? null,
        quantidadeExtenso: i?.quantidade_extenso ?? null,
        posologia: i?.posologia ?? null,
        solicitarFamilia: i?.solicitar_familia ?? null,
      })),
      buyer: p?.buyer
        ? {
            nome: p.buyer.nome ?? null,
            rg: p.buyer.rg ?? null,
            orgao: p.buyer.orgao ?? null,
            telefone: p.buyer.telefone ?? null,
            endereco: p.buyer.endereco ?? null,
          }
        : null,
      prescriber: { nome: p?.prescriber?.nome, crm: p?.prescriber?.crm },
    },
  }),
  'get-active-prescriptions': () => ({}),
  'create-pharmacy-dispensation': (p) => ({
    input: {
      patientId: p?.patient_id,
      date: p?.date,
      dispensedItems: typeof p?.dispensed_items === 'string' ? p.dispensed_items : JSON.stringify(p?.dispensed_items ?? []),
    },
  }),
  'get-pharmacy-dispensations': () => ({}),
  'confirm-pharmacy-dispensation': (p) => ({ input: { id: p?.id, confirmedBy: p?.confirmed_by } }),
  'get-pharmacy-requests': () => ({}),
  'create-pharmacy-request': (p) => ({
    input: { requester: p?.requester, items: p?.items, status: p?.status, date: p?.date, notes: p?.notes ?? null },
  }),
  'update-pharmacy-request': (p) => ({ input: { id: p?.id, status: p?.status, handledBy: p?.handled_by ?? null } }),
  'get-pharmacy-patient-report': (p) => ({ patientId: p?.patient_id, month: p?.month, year: p?.year }),
  // RH — Ponto/Escalas/Atestados
  'get-time-records': (p) => ({
    collaboratorId: p?.collaboratorId != null ? Number(p.collaboratorId) : null,
    month: p?.month != null ? Number(p.month) : null,
    year: p?.year != null ? Number(p.year) : null,
  }),
  'save-time-record': (p) => ({
    data: {
      id: p?.id ?? null,
      collaboratorId: p?.collaborator_id,
      date: p?.date,
      entryMorning: p?.entry_morning || null,
      exitMorning: p?.exit_morning || null,
      entryAfternoon: p?.entry_afternoon || null,
      exitAfternoon: p?.exit_afternoon || null,
      entryNight: p?.entry_night || null,
      exitNight: p?.exit_night || null,
      status: p?.status || null,
      notes: p?.notes || null,
    },
  }),
  'save-time-records-bulk': (p) => ({
    collaboratorId: Number(p?.collaborator_id),
    records: (p?.records || []).map((r: any) => ({
      date: r?.date,
      entryMorning: r?.entry_morning || null,
      exitMorning: r?.exit_morning || null,
      entryAfternoon: r?.entry_afternoon || null,
      exitAfternoon: r?.exit_afternoon || null,
      entryNight: r?.entry_night || null,
      exitNight: r?.exit_night || null,
      totalHours: r?.total_hours ?? null,
      status: r?.status || null,
      notes: r?.notes || null,
      recordType: r?.record_type || null,
    })),
  }),
  'close-month-ponto': (p) => ({ collaboratorId: Number(p?.collaborator_id), month: Number(p?.month), year: Number(p?.year) }),
  'finalize-month-ponto': (p) => ({ collaboratorId: Number(p?.collaborator_id), month: Number(p?.month), year: Number(p?.year) }),
  'delete-time-record': (p) => ({ id: typeof p === 'object' ? p?.id : p }),
  'get-ponto-justifications': (p) => ({ collaboratorId: p?.collaboratorId != null ? Number(p.collaboratorId) : null }),
  'save-ponto-justification': (p) => ({
    data: {
      id: p?.id ?? null,
      collaboratorId: p?.collaborator_id != null ? Number(p.collaborator_id) : null,
      date: p?.date ?? null,
      type: p?.type ?? null,
      reason: p?.reason ?? null,
      createdBy: p?.created_by ?? null,
    },
  }),
  'approve-ponto-justification': (p) => ({ id: p?.id, approvedBy: p?.approved_by }),
  'delete-ponto-justification': (p) => ({ id: typeof p === 'object' ? p?.id : p }),
  'get-medical-certificates': (p) => ({ collaboratorId: p?.collaboratorId != null ? Number(p.collaboratorId) : null }),
  'save-medical-certificate': (p) => ({
    data: {
      id: p?.id ?? null,
      collaboratorId: p?.collaborator_id != null ? Number(p.collaborator_id) : null,
      date: p?.date ?? null,
      startDate: p?.start_date ?? null,
      endDate: p?.end_date ?? null,
      diagnosis: p?.diagnosis ?? null,
      crm: p?.crm ?? null,
      doctorName: p?.doctor_name ?? null,
      fileName: p?.file_name ?? null,
      fileData: p?.file_data ?? null,
      fileType: p?.file_type ?? null,
      notes: p?.notes ?? null,
    },
  }),
  'approve-medical-certificate': (p) => ({ id: p?.id, approvedBy: p?.approved_by }),
  'delete-medical-certificate': (p) => ({ id: typeof p === 'object' ? p?.id : p }),
  'get-work-schedules': () => ({}),
  'create-work-schedule': (p) => ({ name: p?.name, description: p?.description ?? null, scheduleType: p?.type ?? null }),
  'delete-work-schedule': (p) => ({ id: typeof p === 'object' ? p?.id : p }),
  // Internação — Nova Admissão
  'get-leitos-livres': () => ({}),
  'fin-list-convenios': () => ({}),
  'save-photo': (p) => ({
    patientId: p?.patientId,
    base64Data: p?.base64Data,
    photoType: p?.type,
    dateAdded: p?.dateAdded,
  }),
  'create-admissao-completa': (p) => ({
    data: {
      patient: {
        name: p?.patient?.name,
        birthDate: p?.patient?.birth_date || null,
        sex: p?.patient?.sex || null,
        cpf: p?.patient?.cpf || null,
        respName: p?.patient?.resp_name,
        respCpf: p?.patient?.resp_cpf,
        respRg: p?.patient?.resp_rg || null,
        respPhone: p?.patient?.resp_phone,
        respParentesco: p?.patient?.resp_parentesco,
      },
      modalidade: p?.modalidade,
      convenioId: p?.convenio_id != null ? Number(p.convenio_id) : null,
      valorMensalidade: p?.valor_mensalidade != null ? String(p.valor_mensalidade) : null,
      diaVencimento: p?.dia_vencimento != null ? Number(p.dia_vencimento) : null,
      tipoInternacao: p?.tipo_internacao,
      responsavel: p?.responsavel
        ? {
            nome: p.responsavel.nome, cpf: p.responsavel.cpf, email: p.responsavel.email,
            celular: p.responsavel.celular, cep: p.responsavel.cep, logradouro: p.responsavel.logradouro,
            numero: p.responsavel.numero, bairro: p.responsavel.bairro, cidade: p.responsavel.cidade,
            estado: p.responsavel.estado,
          }
        : null,
      leitoId: Number(p?.leito_id),
      pacote: {
        arquivoNome: p?.pacote?.arquivo_nome ?? null,
        arquivoTipo: p?.pacote?.arquivo_tipo,
        arquivoUrl: p?.pacote?.arquivo_url,
      },
    },
  }),
};

async function invoke(channel: string, ...args: unknown[]): Promise<any> {
  if (channel === 'restart-app') {
    await relaunch();
    return;
  }
  const command = CHANNEL_TO_COMMAND[channel];
  if (!command) {
    throw new Error(
      `Canal "${channel}" ainda não foi portado para Tauri. Este módulo continua ` +
      `disponível apenas no app Electron enquanto a migração incremental não o alcança.`
    );
  }
  const payload = args.length <= 1 ? args[0] : args;
  const shaped = ARG_SHAPE[channel](payload);
  if (CHANNELS_REQUIRING_TOKEN.has(channel)) {
    shaped.token = getAuthToken() ?? '';
  }
  return tauriInvoke(command, shaped);
}

export const tauriClient = {
  invoke,
  getSession: () => invoke('get-current-session'),
  onUpdaterEvent,
};
