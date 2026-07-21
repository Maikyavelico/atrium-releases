import React, { useState, useEffect } from 'react';
import { Upload, FileText, Trash2 } from 'lucide-react';
import { getIpc } from '../utils/ipc';

type Origem = 'RH' | 'FINANCEIRO' | 'OPERACIONAL';
type Setor = 'TODOS' | 'ENFERMAGEM' | 'FARMACIA' | 'MEDICO' | 'ADMINISTRATIVO';

interface Props {
  origem: Origem;
  colaboradorId?: number;
  // Se allowSetorPicker=true, o usuário escolhe o setor-alvo (uso Operacional: POPs/Escalas).
  // Se false, setorAlvo é fixo (uso Financeiro: sempre TODOS; RH: setor herdado do colaborador no backend).
  setorAlvo?: Setor;
  allowSetorPicker?: boolean;
  title?: string;
}

const SETORES: Setor[] = ['TODOS', 'ENFERMAGEM', 'FARMACIA', 'MEDICO', 'ADMINISTRATIVO'];

const DossieUploadWidget: React.FC<Props> = ({ origem, colaboradorId, setorAlvo, allowSetorPicker, title }) => {
  const [docs, setDocs] = useState<any[]>([]);
  const [nome, setNome] = useState('');
  const [validade, setValidade] = useState('');
  const [setorEscolhido, setSetorEscolhido] = useState<Setor>(setorAlvo || 'TODOS');
  const [arquivo, setArquivo] = useState<{ nome: string; tipo: string; url: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const fetchDocs = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    const filtros: any = { origem };
    if (colaboradorId) filtros.colaborador_id = colaboradorId;
    const rows = await ipc.invoke('dossie-list-documentos', filtros);
    setDocs(rows || []);
  };

  useEffect(() => { fetchDocs(); }, [colaboradorId, origem]);

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = ev => setArquivo({ nome: file.name, tipo: file.type, url: ev.target?.result as string });
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    if (!nome.trim()) { alert('Informe o nome do documento.'); return; }
    if (!arquivo) { alert('Anexe um arquivo (PDF ou imagem).'); return; }
    if (origem === 'RH' && !colaboradorId) { alert('Salve o cadastro do colaborador antes de anexar documentos.'); return; }
    const ipc = getIpc();
    if (!ipc) return;
    setSaving(true);
    try {
      await ipc.invoke('dossie-upload-documento', {
        origem,
        setor_alvo: allowSetorPicker ? setorEscolhido : setorAlvo,
        colaborador_id: colaboradorId,
        nome_documento: nome.trim(),
        arquivo_nome: arquivo.nome,
        arquivo_tipo: arquivo.tipo,
        arquivo_url: arquivo.url,
        data_validade: validade || null,
      });
      setNome(''); setValidade(''); setArquivo(null);
      fetchDocs();
    } catch (e: any) {
      alert(e?.message || 'Erro ao salvar documento.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: 20 }}>
      {title && <h4 style={{ marginTop: 0, color: '#1E293B' }}>{title}</h4>}

      <div style={{ display: 'grid', gridTemplateColumns: allowSetorPicker ? '2fr 1fr 1fr' : '2fr 1fr', gap: 12, marginBottom: 12 }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Nome do Documento</label>
          <input type="text" className="form-input" value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex: Nada Consta, COREN, Alvará Sanitário..." />
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Validade (opcional)</label>
          <input type="date" className="form-input" value={validade} onChange={e => setValidade(e.target.value)} />
        </div>
        {allowSetorPicker && (
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Setor-Alvo</label>
            <select className="form-input" value={setorEscolhido} onChange={e => setSetorEscolhido(e.target.value as Setor)}>
              {SETORES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <label className="btn btn-outline" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Upload size={16} /> {arquivo ? arquivo.nome : 'Escolher arquivo (PDF/Imagem)'}
          <input type="file" accept=".pdf,image/*" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
        </label>
        <button className="btn btn-primary" disabled={saving} onClick={handleSave} style={{ background: '#10B981', color: 'white' }}>
          {saving ? 'Salvando...' : 'Anexar ao Dossiê'}
        </button>
      </div>

      {docs.length > 0 && (
        <div style={{ marginTop: 16, borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
          {docs.map(d => (
            <div key={d.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #F1F5F9' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileText size={16} color="#64748B" />
                <span style={{ fontWeight: 600, color: '#1E293B' }}>{d.nome_documento}</span>
                {d.data_validade && <span style={{ fontSize: '0.78rem', color: '#94A3B8' }}>(válido até {new Date(d.data_validade).toLocaleDateString()})</span>}
              </div>
              <a href={d.arquivo_url} download={d.arquivo_nome} style={{ fontSize: '0.85rem', color: '#8B5CF6' }}>Baixar</a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default DossieUploadWidget;
