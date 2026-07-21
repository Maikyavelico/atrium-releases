import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileCheck2 } from 'lucide-react';
import DossiePinModal from './DossiePinModal';

type Setor = 'ENFERMAGEM' | 'FARMACIA' | 'MEDICO' | 'ADMINISTRATIVO';

// Botão padrão dos painéis clínicos (Enfermagem/Farmácia/Médico): exige a
// assinatura eletrônica (PIN de 4 dígitos) antes de abrir o Dossiê compilado.
const GerarDossieButton: React.FC<{ setor: Setor; style?: React.CSSProperties }> = ({ setor, style }) => {
  const [showPin, setShowPin] = useState(false);
  const navigate = useNavigate();

  return (
    <>
      <button
        className="btn"
        onClick={() => setShowPin(true)}
        style={{
          background: '#1E293B', color: 'white', display: 'inline-flex', alignItems: 'center', gap: 8,
          whiteSpace: 'nowrap', height: '40px', padding: '0 16px', flexShrink: 0, alignSelf: 'flex-start',
          width: 'auto', flex: '0 0 auto',
          ...style,
        }}
      >
        <FileCheck2 size={18} /> Gerar Dossiê Regulatório
      </button>
      {showPin && (
        <DossiePinModal
          onCancel={() => setShowPin(false)}
          onConfirmed={() => { setShowPin(false); navigate(`/dossie-regulatorio/${setor}`); }}
        />
      )}
    </>
  );
};

export default GerarDossieButton;
