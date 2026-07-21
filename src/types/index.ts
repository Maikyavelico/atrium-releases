// Tipos compartilhados do sistema Clínica Alpha
// Usado em vez de `any` no front para ter segurança de tipos real.

export type Role =
  | 'Diretor' | 'Médico' | 'Enfermeiro' | 'Técnico de Enfermagem'
  | 'Psicólogo' | 'Farmacêutico' | 'Assistente Social' | 'Nutricionista'
  | 'Monitor' | 'RH' | 'Financeiro' | 'Administrativo' | 'Recepcionista';

export interface User {
  id: number;
  name: string;
  role: Role;
  department: string;
  gender?: 'Masculino' | 'Feminino' | 'Não Informado';
  photo_base64?: string | null;
  loginAt?: number;
  expiresAt?: number;
}

export type PatientStatus = 'Internado' | 'Ressocialização' | 'Alta';
export type PatientModality = 'Particular' | 'Plano de Saúde' | 'SUS' | string;

export interface Patient {
  id: number;
  name: string;
  date: string;
  status: PatientStatus;
  cpf?: string;
  rg?: string;
  birth_date?: string;
  father_name?: string;
  mother_name?: string;
  patient_cep?: string;
  patient_street?: string;
  patient_number?: string;
  patient_neighborhood?: string;
  patient_city?: string;
  patient_state?: string;
  resp_name?: string;
  resp_cpf?: string;
  resp_rg?: string;
  resp_phone?: string;
  resp_phone_fixed?: string;
  resp_cep?: string;
  resp_street?: string;
  resp_number?: string;
  resp_neighborhood?: string;
  resp_city?: string;
  resp_state?: string;
  alta_type?: string;
  modality?: PatientModality;
  health_plan?: string;
  health_plan_card?: string;
  health_plan_validity?: string;
  treatment_type?: string;
  comorbidities?: string;
}

export interface Prescription {
  id: number;
  patient_id: number;
  medicine: string;
  dosage: string;
  route: string;
  times: string;
  status?: string;
  created_at?: string;
}

export interface Administration {
  id: number;
  prescription_id: number;
  patient_id: number;
  date: string;
  time: string;
  status: 'administrada' | 'recusada' | 'atrasada' | string;
  observation?: string;
  administered_at?: string;
}

export interface NursingAlert {
  id: number;
  message: string;
  target_sector: string;
  author: string;
  status: 'active' | 'resolved';
  resolved_by?: string;
  resolved_at?: string;
  created_at: string;
}

export interface MedicalRecord {
  id: number;
  patient_id: number;
  date: string;
  notes?: string;
  type: string;
  complaint?: string;
  cid?: string;
  prescription?: string;
  exams?: string;
}

export interface PharmacyItem {
  id: number;
  name: string;
  type: 'Medicamento' | 'Insumo' | string;
  unit: string;
  active_principle?: string;
  pharmaceutical_form?: string;
  administration_route?: string;
  batch?: string;
  expiration_date?: string;
  manufacturer?: string;
  barcode?: string;
  price: number;
  min_stock: number;
  current_stock: number;
}

export interface AuditLog {
  id: number;
  timestamp: string;
  user_id?: number;
  user_name?: string;
  action: string;
  resource_type?: string;
  resource_id?: number;
  details?: string;
  ip?: string;
}

// Estrutura esperada em window.api (exposto pelo preload.cjs)
declare global {
  interface Window {
    api: {
      invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
      getSession: () => Promise<unknown>;
    };
  }
}
