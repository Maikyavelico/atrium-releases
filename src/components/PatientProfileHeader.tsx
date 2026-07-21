// Cabeçalho de Perfil do Paciente — mesma estrutura "rede social" adotada no
// perfil de Colaborador do RH: capa em gradiente, avatar circular sobreposto e
// badges arredondados. Usado nos módulos clínicos (Médico, Enfermagem,
// Psicologia etc.) para padronizar a UX ao abrir o prontuário de um paciente.
import React from 'react';
import { User } from 'lucide-react';

interface PatientProfileBadge {
  label: string;
  icon?: React.ReactNode;
  background?: string;
  color?: string;
}

interface PatientProfileHeaderProps {
  name: string;
  photoBase64?: string | null;
  subtitle?: string;
  badges?: PatientProfileBadge[];
}

export const PatientProfileHeader: React.FC<PatientProfileHeaderProps> = ({ name, photoBase64, subtitle, badges = [] }) => {
  return (
    <div style={{ marginBottom: '24px' }}>
      {/* CAPA / BANNER estilo rede social */}
      <div style={{ position: 'relative', height: '140px', borderRadius: '1.5rem', background: 'linear-gradient(120deg, #3f6786, #253a4b)', marginBottom: '56px', boxShadow: 'var(--glass-shadow-soft)' }}>
        <div style={{ position: 'absolute', left: '32px', bottom: '-56px', width: '112px', height: '112px', borderRadius: '50%', overflow: 'hidden', background: '#E2E8F0', border: '4px solid white', boxShadow: 'var(--glass-shadow-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {photoBase64
            ? <img src={photoBase64} alt="Foto do paciente" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <User size={40} color="#94A3B8" />}
        </div>
      </div>

      {/* CABEÇALHO: nome + badges clínicos */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingLeft: '4px' }}>
        <h3 style={{ margin: 0, color: '#253a4b', fontSize: '1.4rem', fontWeight: 800 }}>{name}</h3>
        {subtitle && <p style={{ margin: 0, color: '#64748B', fontSize: '0.9rem' }}>{subtitle}</p>}
        {badges.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {badges.map((b, i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: b.background || '#DBEAFE', color: b.color || '#1D4ED8', padding: '5px 16px', borderRadius: '9999px', fontSize: '0.85rem', fontWeight: 700 }}>
                {b.icon}{b.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default PatientProfileHeader;
