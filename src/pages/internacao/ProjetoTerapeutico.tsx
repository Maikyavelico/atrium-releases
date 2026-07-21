import { useState, useEffect, useMemo } from 'react';
import { Users, Search, ClipboardList, Send, Clock, AlertCircle } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';
import { useRealtimeSync, useRealtimeRefetch } from '../../hooks/useRealtimeSync';
import { PatientProfileHeader } from '../../components/PatientProfileHeader';

// Cor sutil por disciplina — só pra escanear a timeline rapidamente, sem
// competir com o conteúdo do registro em si.
const DISCIPLINA_STYLE: Record<string, { bg: string; border: string; text: string }> = {
  'Médico': { bg: '#EFF6FF', border: '#3B82F6', text: '#1D4ED8' },
  'Enfermeiro': { bg: '#ECFDF5', border: '#10B981', text: '#047857' },
  'Técnico de Enfermagem': { bg: '#ECFDF5', border: '#10B981', text: '#047857' },
  'Enfermagem': { bg: '#ECFDF5', border: '#10B981', text: '#047857' },
  'Psicólogo': { bg: '#F5F3FF', border: '#8B5CF6', text: '#6D28D9' },
  'Psicologia': { bg: '#F5F3FF', border: '#8B5CF6', text: '#6D28D9' },
  'Assistente Social': { bg: '#FFF7ED', border: '#F97316', text: '#C2410C' },
  'Serviço Social': { bg: '#FFF7ED', border: '#F97316', text: '#C2410C' },
  'Nutricionista': { bg: '#FDF2F8', border: '#EC4899', text: '#BE185D' },
  'Nutrição': { bg: '#FDF2F8', border: '#EC4899', text: '#BE185D' },
  'Monitor': { bg: '#FEFCE8', border: '#EAB308', text: '#A16207' },
  'Monitoria': { bg: '#FEFCE8', border: '#EAB308', text: '#A16207' },
};
const defaultStyle = { bg: '#F8FAFC', border: '#94A3B8', text: '#475569' };
const styleFor = (disciplina: string) => DISCIPLINA_STYLE[disciplina] || defaultStyle;

export const ProjetoTerapeutico = () => {
  const { addToast } = useToast();
  useRealtimeSync();

  const [patients, setPatients] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [session, setSession] = useState<any>(null);
  const [evolucoes, setEvolucoes] = useState<any[]>([]);
  const [conteudo, setConteudo] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getIpc()?.getSession().then((s: any) => setSession(s)).catch(() => {});
    fetchPatients();
  }, []);

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const data = await ipc.invoke('get-patients');
      setPatients((data || []).filter((p: any) => p.status === 'Internado'));
    } catch (err) {
      console.error(err);
    }
  };

  const fetchEvolucoes = async (patientId: number) => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const data = await ipc.invoke('pts-get-evolucoes', patientId);
      setEvolucoes(data || []);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (selectedPatient) fetchEvolucoes(selectedPatient);
  }, [selectedPatient]);

  // Qualquer terminal que salvar uma evolução deste paciente atualiza a
  // timeline aqui na hora, sem precisar de F5.
  useRealtimeRefetch('MEDICO', () => {
    if (selectedPatient) fetchEvolucoes(selectedPatient);
  });

  const handleSave = async () => {
    if (!selectedPatient) { addToast('Selecione um paciente.', 'error'); return; }
    if (!conteudo.trim()) { addToast('Preencha o texto da evolução.', 'error'); return; }
    setSaving(true);
    try {
      await getIpc()!.invoke('pts-create-evolucao', { paciente_id: selectedPatient, conteudo: conteudo.trim() });
      setConteudo('');
      await fetchEvolucoes(selectedPatient);
      addToast('Evolução registrada no PTS com sucesso!', 'success');
    } catch (err: any) {
      console.error(err);
      addToast(`Erro ao salvar evolução: ${err?.message || err}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredPatients = useMemo(() => patients.filter(p =>
    p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.id.toString().padStart(3, '0').includes(searchTerm)
  ), [patients, searchTerm]);

  const selectedPatientData = patients.find(p => p.id === selectedPatient);
  const disciplina = session?.department || session?.role || '—';

  return (
    <div style={{ padding: '30px', minHeight: 'calc(100vh - 40px)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ textAlign: 'center', marginBottom: '30px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '12px' }}>
          <h1 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px', fontSize: '2rem', fontWeight: 800, color: '#253a4b' }}>
            <ClipboardList size={26} color="var(--brand-primary)" /> PTS
          </h1>
          <span style={{ fontSize: '0.95rem', fontWeight: 500, color: 'var(--text-secondary, #64748B)' }}>(Projeto Terapêutico Singular)</span>
        </div>
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>Diário multidisciplinar único do paciente.</p>
      </div>

      <div style={{ display: 'flex', gap: '30px', flex: 1, alignItems: 'stretch' }}>

        {/* Lista de pacientes */}
        <div style={{ width: '320px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ background: 'white', padding: '25px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', flex: 1 }}>
            <h3 style={{ margin: '0 0 15px 0', fontSize: '1.1rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Users size={18} color="var(--brand-primary)" /> Pacientes
            </h3>
            <div style={{ position: 'relative', marginBottom: '15px' }}>
              <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                className="form-input"
                placeholder="Buscar paciente..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                style={{ paddingLeft: '38px', width: '100%', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {filteredPatients.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Nenhum paciente internado.</p>}
              {filteredPatients.map(p => (
                <div
                  key={p.id}
                  onClick={() => setSelectedPatient(p.id)}
                  style={{
                    padding: '10px 14px',
                    background: selectedPatient === p.id ? 'var(--brand-primary)' : '#F8FAFC',
                    color: selectedPatient === p.id ? '#FFFFFF' : '#334155',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: selectedPatient === p.id ? 'bold' : 'normal',
                  }}
                >
                  {String(p.id).padStart(3, '0')} - {p.name}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Corpo: nova evolução + timeline */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {!selectedPatient ? (
            <div style={{ flex: 1, background: 'white', borderRadius: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
              <ClipboardList size={48} style={{ marginBottom: '15px', opacity: 0.5 }} />
              <h3>Selecione um paciente</h3>
              <p>Escolha um paciente na lista ao lado para ver o PTS.</p>
            </div>
          ) : (
            <>
              <PatientProfileHeader
                name={selectedPatientData?.name || ''}
                photoBase64={selectedPatientData?.photo_base64}
                subtitle={`Leito: ${selectedPatientData?.bed_number || 'N/I'} | Data de Nascimento: ${selectedPatientData?.birth_date ? new Date(selectedPatientData.birth_date).toLocaleDateString('pt-BR') : 'Não informada'}`}
                badges={[{ label: 'PTS', icon: <ClipboardList size={14} />, background: '#DBEAFE', color: '#1D4ED8' }]}
              />

              <div style={{ background: 'white', padding: '20px 25px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                <h3 style={{ margin: '0 0 4px 0', fontSize: '1.3rem', color: '#1E293B' }}>{selectedPatientData?.name}</h3>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Prontuário: <strong>{selectedPatientData?.id.toString().padStart(3, '0')}</strong></div>
              </div>

              {/* Nova evolução */}
              <div style={{ background: 'white', padding: '25px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#1E293B' }}>Nova Evolução</h3>
                  <span style={{
                    background: styleFor(disciplina).bg, color: styleFor(disciplina).text,
                    border: `1px solid ${styleFor(disciplina).border}`, padding: '4px 12px',
                    borderRadius: '9999px', fontSize: '0.8rem', fontWeight: 'bold',
                  }}>
                    Escrevendo como: {disciplina}
                  </span>
                </div>
                <textarea
                  className="form-input"
                  rows={5}
                  value={conteudo}
                  onChange={e => setConteudo(e.target.value)}
                  placeholder="Descreva a evolução do paciente..."
                  style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical' }}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', color: '#B45309', fontSize: '0.8rem' }}>
                  <AlertCircle size={14} /> Evoluções salvas passam a integrar o PTS de forma definitiva e não podem ser alteradas ou apagadas.
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
                  <button className="btn btn-primary" onClick={handleSave} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Send size={16} /> {saving ? 'Salvando...' : 'Salvar Evolução'}
                  </button>
                </div>
              </div>

              {/* Timeline */}
              <div style={{ background: 'white', padding: '25px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', flex: 1, overflowY: 'auto' }}>
                <h3 style={{ margin: '0 0 20px 0', fontSize: '1.05rem', color: '#1E293B' }}>Linha do Tempo</h3>
                {evolucoes.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '30px', color: '#94A3B8', fontStyle: 'italic' }}>
                    Nenhuma evolução registrada ainda.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                    {evolucoes.map(ev => {
                      const s = styleFor(ev.disciplina);
                      return (
                        <div key={ev.id} style={{ background: s.bg, borderLeft: `4px solid ${s.border}`, borderRadius: '8px', padding: '16px 20px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <div style={{ fontWeight: 'bold', color: s.text }}>
                              {ev.colaborador_nome} <span style={{ fontWeight: 'normal', opacity: 0.85 }}>({ev.disciplina})</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                              <Clock size={13} /> {new Date(ev.data_registro).toLocaleString('pt-BR')}
                            </div>
                          </div>
                          <div style={{ color: '#334155', fontSize: '0.95rem', whiteSpace: 'pre-wrap' }}>{ev.conteudo}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
