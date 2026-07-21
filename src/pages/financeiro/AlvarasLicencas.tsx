import DossieUploadWidget from '../../components/DossieUploadWidget';

// Documentos institucionais da clínica (Alvará Sanitário, Bombeiros, CNPJ etc.)
// — origem FINANCEIRO, setor_alvo TODOS: aparecem no Dossiê Regulatório de
// qualquer setor fiscalizado (Enfermagem, Farmácia, Médico, Administrativo).
export function AlvarasLicencas() {
  return (
    <div>
      <h3 style={{ margin: '0 0 4px 0' }}>Alvarás e Licenças</h3>
      <p style={{ color: 'var(--text-muted)', marginTop: 0, marginBottom: 20 }}>
        Documentos institucionais (Alvará Sanitário, Bombeiros, CNPJ, licenças). Ficam disponíveis para o Dossiê Regulatório de todos os setores.
      </p>
      <DossieUploadWidget origem="FINANCEIRO" setorAlvo="TODOS" />
    </div>
  );
}

export default AlvarasLicencas;
