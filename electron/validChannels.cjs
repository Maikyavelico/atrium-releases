// Whitelist única de canais IPC — compartilhada entre preload.cjs (ponte
// Electron/renderer) e main.cjs (ponte REST/LAN via apiClient no navegador).
// Um único lugar de verdade: qualquer canal novo precisa ser adicionado aqui
// para ficar acessível nos dois caminhos.
const VALID_INVOKE_CHANNELS = new Set([
  'login-user', 'logout-user', 'verify-my-password', 'get-current-session',
  'get-collaborators', 'create-collaborator', 'update-collaborator', 'validate-arquivo-pin',
  'get-work-schedules', 'create-work-schedule', 'delete-work-schedule',
  'get-clinica-dados', 'save-clinica-dados',
  'get-all-patients', 'get-patients', 'add-patient', 'update-patient-status', 'edit-patient',
  'get-archive-dossier',
  'get-medical-records', 'add-medical-record',
  'create-special-prescription', 'get-special-prescriptions',
  'get-farm-estoque', 'get-farm-demandas', 'resolve-farm-demanda',
  'get-farm-produtos', 'farm-registrar-entrada', 'farm-create-produto', 'get-farm-movimentacoes',
  // Dossiê Regulatório
  'dossie-upload-documento', 'dossie-list-documentos', 'auth-set-pin-auditoria', 'auth-verify-pin',
  // ERP Financeiro — motor transacional
  'fin-list-contas', 'fin-create-conta', 'fin-update-conta',
  'fin-list-categorias', 'fin-create-categoria', 'fin-update-categoria',
  'fin-list-fornecedores', 'fin-create-fornecedor', 'fin-update-fornecedor',
  'fin-list-socios', 'fin-create-socio', 'fin-update-socio',
  'fin-list-transacoes', 'fin-create-transacao', 'fin-efetivar-transacao', 'fin-estornar-transacao',
  'get-medical-profile', 'update-medical-profile',
  'get-vitals', 'save-vitals', 'finalize-vitals',
  'get-enfermagem-badges',
  'get-prescriptions', 'get-administrations', 'save-administration',
  'get-medicines', 'add-medicine',
  'register-alta', 'register-readmission', 'get-patient-history',
  'get-ressocializacoes', 'add-ressocializacao',
  'get-notices', 'add-notice', 'delete-notice',
  'get-evolutions', 'add-evolution', 'get-evolution-addendums', 'add-evolution-addendum',
  'pts-get-evolucoes', 'pts-create-evolucao',
  'med-create-prescricao', 'clin-get-prescricoes', 'enf-registrar-checagem',
  'get-trichotomies', 'get-all-trichotomies', 'add-trichotomy',
  'get-nursing-alerts', 'add-nursing-alert', 'resolve-nursing-alert', 'seed-nursing-alerts',
  'emit-emergencia-social', 'emit-sos-alert',
  'get-active-shift-report', 'create-shift-report', 'add-shift-entry',
  'send-to-handover', 'finalize-shift-report', 'get-shift-history',
  'get-handover-notes', 'check-handover-status', 'accept-handover',
  'save-photo', 'get-photos',
  'save-document', 'get-patient-documents',
  'get-social-contacts', 'save-social-contact',
  'get-social-calls', 'save-social-call',
  'get-social-documents', 'save-social-documents',
  'get-medical-exams', 'save-medical-exam', 'update-medical-exam',
  'save-nutrition-record', 'get-nutrition-history', 'get-nutrition-patients-status',
  'get-nutrition-shopping', 'save-nutrition-shopping', 'update-nutrition-shopping', 'delete-nutrition-shopping',
  'get-rooms-with-beds', 'create-room', 'delete-room', 'create-bed', 'delete-bed', 'update-bed-patient', 'get-patients-for-monitoria',
  'update-bed-status', 'get-leitos-livres', 'get-patients-photo-thumbnails',
  'save-disciplinary-measure', 'get-disciplinary-measures',
  'save-security-incident', 'get-security-incidents',
  'get-matriciamento-meetings', 'create-matriciamento-meeting', 'finalize-matriciamento-meeting',
  'get-matriciamento-decisions', 'save-matriciamento-decision',
  'get-next-matriciamento-meeting', 'get-matriciamento-submissions', 'submit-matriciamento-sector',
  'get-pharmacy-items', 'create-pharmacy-item', 'get-pharmacy-patient-report',
  'add-pharmacy-movement', 'get-pharmacy-movements',
  'get-pharmacy-requests', 'create-pharmacy-request', 'update-pharmacy-request',
  'get-active-prescriptions', 'create-pharmacy-dispensation',
  'get-pharmacy-dispensations', 'confirm-pharmacy-dispensation',
  'save-psychology-note', 'get-psychology-notes',
  'save-psychology-scale', 'get-psychology-scales', 'get-psychology-patients-status',
  'send-chat-message', 'get-chat-messages', 'mark-chat-messages-read',
  'get-unread-messages-count', 'get-chat-contacts',
  'get-chat-group-messages', 'send-chat-group-message', 'get-login-avatar-preview',
  'audit-log-query', 'sys-auditoria-query', 'sys-auditoria-usuarios',
  // Ponto
  'get-time-records', 'save-time-record', 'delete-time-record',
  'get-ponto-justifications', 'save-ponto-justification', 'approve-ponto-justification', 'delete-ponto-justification',
  'get-medical-certificates', 'save-medical-certificate', 'approve-medical-certificate', 'delete-medical-certificate',
  'finalize-month-ponto', 'upload-signed-ponto',
  // Financeiro
  'fin-gerar-folha', 'fin-list-batches', 'fin-list-ap', 'fin-estornar-lote', 'fin-get-dashboard',
  'fin-list-convenios', 'create-internacao', 'create-admissao-completa',
  'fin-create-lancamento', 'fin-list-ar', 'fin-create-recebimento', 'fin-receber-pagamento',
  'save-time-records-bulk', 'register-ferias-month', 'close-month-ponto',
  // Conciliação Bancária
  'fin-upload-extrato', 'fin-conciliar-transacoes',
  // Visão Estratégica da Diretoria (KPIs + DRE)
  'fin-get-dashboard-kpis', 'fin-get-dre',
  // OTA Updates
  'restart-app', 'updater:check',
]);

// Whitelist dos eventos push (main -> renderer) do updater, usados pelo
// preload para filtrar quais canais o renderer pode escutar via ipcRenderer.on.
const VALID_UPDATER_EVENTS = new Set([
  'updater:checking', 'updater:available', 'updater:progress', 'updater:downloaded', 'updater:error',
]);

module.exports = { VALID_INVOKE_CHANNELS, VALID_UPDATER_EVENTS };
