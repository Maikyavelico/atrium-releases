import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Printer, ArrowLeft } from 'lucide-react';
import { getIpc } from '../utils/ipc';

type Setor = 'ENFERMAGEM' | 'FARMACIA' | 'MEDICO' | 'ADMINISTRATIVO';

const SETOR_LABEL: Record<string, string> = {
  ENFERMAGEM: 'Enfermagem',
  FARMACIA: 'Farmácia',
  MEDICO: 'Corpo Médico',
  ADMINISTRATIVO: 'Administrativo',
};

const isPdf = (tipo: string) => tipo === 'application/pdf';

// Renderiza um documento (imagem OU pdf) normalizado numa folha A4 inteira.
// object-fit/max ambos garantem que nada — carteirinha pequena ou PDF grande —
// ultrapasse os limites da folha, e nada fica menor que a folha inteira à toa.
const DocumentoPagina: React.FC<{ titulo: string; subtitulo?: string; arquivo_url: string; arquivo_tipo: string }> = ({ titulo, subtitulo, arquivo_url, arquivo_tipo }) => (
  <div className="a4-page doc-page">
    <div className="doc-header">
      <strong>{titulo}</strong>
      {subtitulo && <span> — {subtitulo}</span>}
    </div>
    <div className="doc-body">
      {isPdf(arquivo_tipo) ? (
        <embed src={arquivo_url} type="application/pdf" className="doc-embed" />
      ) : (
        <img src={arquivo_url} className="doc-img" alt={titulo} />
      )}
    </div>
  </div>
);

const DossiePrintView: React.FC = () => {
  const { setor } = useParams<{ setor: string }>();
  const navigate = useNavigate();
  const setorKey = (setor || '').toUpperCase();
  const [loading, setLoading] = useState(true);
  const [clinica, setClinica] = useState<any>(null);
  const [alvarasEPops, setAlvarasEPops] = useState<any[]>([]);
  const [colaboradoresDocs, setColaboradoresDocs] = useState<{ colaborador: any; docs: any[] }[]>([]);
  const [session, setSession] = useState<any>(null);

  useEffect(() => {
    (async () => {
      const ipc = getIpc();
      if (!ipc) return;
      const sess = await ipc.invoke('get-current-session');
      setSession(sess);
      const dadosClinica = await ipc.invoke('get-clinica-dados');
      setClinica(dadosClinica);

      // Alvarás institucionais (setor_alvo=TODOS) + POPs/Escalas do setor atual —
      // dossie-list-documentos já traz TODOS + o setor filtrado numa única chamada.
      const gerais = await ipc.invoke('dossie-list-documentos', { setor_alvo: setorKey });
      setAlvarasEPops(gerais || []);

      // Documentos de RH dos colaboradores ATIVOS do setor.
      const todosColabs = await ipc.invoke('get-collaborators');
      const deptSetor: Record<string, string> = { ENFERMAGEM: 'Enfermagem', FARMACIA: 'Farmácia', MEDICO: 'Médico', ADMINISTRATIVO: 'Administrativo' };
      const ativosDoSetor = (todosColabs || []).filter((c: any) => c.status === 'Ativo' && c.department === deptSetor[setorKey]);
      const comDocs = await Promise.all(ativosDoSetor.map(async (c: any) => {
        const docs = await ipc.invoke('dossie-list-documentos', { origem: 'RH', colaborador_id: c.id });
        return { colaborador: c, docs: docs || [] };
      }));
      setColaboradoresDocs(comDocs.filter(c => c.docs.length > 0));
      setLoading(false);
    })();
  }, [setorKey]);

  const totalDocumentos = alvarasEPops.length + colaboradoresDocs.reduce((s, c) => s + c.docs.length, 0);
  const agora = new Date();

  if (loading) return <div style={{ padding: 40 }}>Compilando Dossiê Regulatório...</div>;

  return (
    <div>
      <style>{`
        @media print {
          @page { size: A4; margin: 0; }
          .no-print { display: none !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
        .a4-page {
          width: 210mm;
          min-height: 297mm;
          box-sizing: border-box;
          padding: 12mm;
          margin: 0 auto 8px auto;
          background: white;
          page-break-after: always;
          break-after: page;
          overflow: hidden;
        }
        .doc-page { display: flex; flex-direction: column; }
        .doc-header { font-size: 12px; color: #1E293B; border-bottom: 1px solid #E2E8F0; padding-bottom: 8px; margin-bottom: 10px; }
        .doc-body { flex: 1; display: flex; align-items: center; justify-content: center; }
        .doc-img { max-width: 100%; max-height: 260mm; object-fit: contain; }
        .doc-embed { width: 100%; height: 260mm; border: none; }
        .termo-page { font-size: 13px; color: #1E293B; }
        .termo-page h2 { text-align: center; margin-bottom: 4px; }
        .termo-page .sub { text-align: center; color: #64748B; margin-bottom: 24px; font-size: 12px; }
        .termo-lista li { margin-bottom: 6px; }
        .assinatura-bloco { margin-top: 60px; }
        .assinatura-linha { border-top: 1px solid #1E293B; margin-top: 50px; padding-top: 6px; font-size: 12px; }
      `}</style>

      <div className="no-print" style={{ padding: '20px 30px', background: 'white', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <button className="btn btn-outline" onClick={() => navigate(-1)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
            <ArrowLeft size={16} /> Voltar
          </button>
          <h2 style={{ margin: 0 }}>Dossiê Regulatório — {SETOR_LABEL[setorKey] || setorKey}</h2>
          <p style={{ margin: '4px 0 0 0', color: '#64748B', fontSize: '0.85rem' }}>{totalDocumentos} documento(s) compilado(s).</p>
        </div>
        <button className="btn btn-primary" onClick={() => window.print()} style={{ background: '#8B5CF6', color: 'white', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Printer size={18} /> Imprimir Dossiê Completo
        </button>
      </div>

      <div id="printable-report" style={{ background: '#94A3B8', padding: '20px 0' }}>
        {alvarasEPops.map(doc => (
          <DocumentoPagina key={`geral-${doc.id}`} titulo={doc.nome_documento} subtitulo={doc.origem === 'FINANCEIRO' ? 'Alvará/Licença Institucional' : 'Documento Operacional'} arquivo_url={doc.arquivo_url} arquivo_tipo={doc.arquivo_tipo} />
        ))}

        {colaboradoresDocs.map(({ colaborador, docs }) => (
          <React.Fragment key={colaborador.id}>
            {docs.map((doc: any) => (
              <DocumentoPagina key={`colab-${doc.id}`} titulo={doc.nome_documento} subtitulo={`${colaborador.name} (${colaborador.role})`} arquivo_url={doc.arquivo_url} arquivo_tipo={doc.arquivo_tipo} />
            ))}
          </React.Fragment>
        ))}

        {/* TERMO DE RECEBIMENTO — última página */}
        <div className="a4-page termo-page">
          <h2>TERMO DE RECEBIMENTO DE DOSSIÊ REGULATÓRIO</h2>
          <div className="sub">{clinica?.nome || clinica?.razao_social || 'Clínica'} — CNPJ {clinica?.cnpj || '—'}</div>

          <p><strong>Setor Fiscalizado:</strong> {SETOR_LABEL[setorKey] || setorKey}</p>
          <p><strong>Data/Hora de Emissão:</strong> {agora.toLocaleDateString()} às {agora.toLocaleTimeString()}</p>
          <p><strong>Emitido por:</strong> {session?.name} ({session?.role})</p>

          <p style={{ marginTop: 20 }}><strong>Documentos que compõem este Dossiê:</strong></p>
          <ul className="termo-lista">
            {alvarasEPops.map(doc => <li key={`li-geral-${doc.id}`}>{doc.nome_documento}{doc.data_validade ? ` — válido até ${new Date(doc.data_validade).toLocaleDateString()}` : ''}</li>)}
            {colaboradoresDocs.map(({ colaborador, docs }) => docs.map((doc: any) => (
              <li key={`li-colab-${doc.id}`}>{doc.nome_documento} — {colaborador.name} ({colaborador.role}){doc.data_validade ? ` — válido até ${new Date(doc.data_validade).toLocaleDateString()}` : ''}</li>
            )))}
            {totalDocumentos === 0 && <li>Nenhum documento cadastrado para este setor no momento da emissão.</li>}
          </ul>

          <div className="assinatura-bloco" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 40 }}>
            <div className="assinatura-linha">Assinatura do Agente Fiscalizador<br />(Nome, Órgão e Matrícula)</div>
            <div className="assinatura-linha">Assinatura do Responsável<br />(Colaborador — {session?.name})</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DossiePrintView;
