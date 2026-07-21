import React, { useState, useEffect } from 'react';
import { Eye, Shield, Users, FileText, AlertTriangle, ChevronLeft, Plus, Save, Trash2, Edit2, X, Bed } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { MatriciamentoAlert } from '../../components/MatriciamentoAlert';
import { MatriciamentoArchive } from '../../components/MatriciamentoArchive';
import { getIpc } from '../../utils/ipc';
import { Avatar } from '../../components/Avatar';
import { PatientProfileHeader } from '../../components/PatientProfileHeader';

type MonitoriaUser = { role?: string } | null;

export const Monitoria = ({ onBack, user }: { onBack: () => void; user?: MonitoriaUser }) => {
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<'mapa' | 'ocorrencias' | 'disciplina'>('mapa');

  // Mapa de Leitos State
  const [rooms, setRooms] = useState<any[]>([]);
  const [patientsList, setPatientsList] = useState<any[]>([]);
  const [editingRoom, setEditingRoom] = useState<any>(null);
  const [showAddRoomModal, setShowAddRoomModal] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [addBedRoomId, setAddBedRoomId] = useState<number | null>(null);
  const [newBedName, setNewBedName] = useState('');
  
  // Ocorrências State
  const [incidents, setIncidents] = useState<any[]>([]);
  
  // Medidas Disciplinares State
  const [selectedPatientForDiscipline, setSelectedPatientForDiscipline] = useState<any>(null);
  const [measures, setMeasures] = useState<any[]>([]);

  const currentAuthor = "Coord. Monitoria";

  useEffect(() => {
    fetchRooms();
    fetchPatientsList();
  }, []);

  useEffect(() => {
    if (activeTab === 'ocorrencias') fetchIncidents();
    if (activeTab === 'disciplina' && selectedPatientForDiscipline) fetchMeasures(selectedPatientForDiscipline.id);
  }, [activeTab, selectedPatientForDiscipline]);

  const fetchRooms = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-rooms-with-beds');
        setRooms(data || []);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const fetchPatientsList = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-patients-for-monitoria');
      setPatientsList(data || []);
    }
  };

  const fetchIncidents = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-security-incidents');
      setIncidents(data || []);
    }
  };

  const fetchMeasures = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-disciplinary-measures', { patient_id: patientId });
      setMeasures(data || []);
    }
  };

  // ---- FUNÇÕES DE QUARTOS E LEITOS ----
  const handleAddRoom = async () => {
    if (!newRoomName) {
      addToast("Digite o nome do quarto.", "error");
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('create-room', { name: newRoomName });
        fetchRooms();
        setShowAddRoomModal(false);
        setNewRoomName('');
        addToast("Quarto adicionado!", "success");
      } catch (err) {
        console.error(err);
        addToast("Erro ao adicionar quarto.", "error");
      }
    }
  };

  const handleDeleteRoom = async (id: number) => {
    if (!window.confirm("Certeza que deseja deletar este quarto e todos os leitos nele?")) return;
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('delete-room', { id });
      fetchRooms();
      setEditingRoom(null);
    }
  };

  const handleAddBed = async () => {
    if (!newBedName) {
      addToast("Digite o nome da cama/beliche.", "error");
      return;
    }
    if (!addBedRoomId) return;
    
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('create-bed', { room_id: addBedRoomId, name: newBedName });
        fetchRooms();
        // Atualiza o modal de edição
        const updatedRooms = await ipc.invoke('get-rooms-with-beds');
        setEditingRoom(updatedRooms.find((r: any) => r.id === addBedRoomId));
        setAddBedRoomId(null);
        setNewBedName('');
        addToast("Leito adicionado!", "success");
      } catch (err) {
        console.error(err);
        addToast("Erro ao adicionar leito.", "error");
      }
    }
  };

  const handleDeleteBed = async (id: number) => {
    if (!window.confirm("Deletar este leito?")) return;
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('delete-bed', { id });
      fetchRooms();
      const updatedRooms = await ipc.invoke('get-rooms-with-beds');
      setEditingRoom(updatedRooms.find((r: any) => r.id === editingRoom.id));
    }
  };

  const handleUpdateBed = async (bedId: number, patientId: number | null, status: string) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('update-bed-patient', { bed_id: bedId, patient_id: patientId, status });
        fetchRooms();
        const updatedRooms = await ipc.invoke('get-rooms-with-beds');
        setEditingRoom(updatedRooms.find((r: any) => r.id === editingRoom.id));
        addToast('Leito atualizado com sucesso!', 'success');
      } catch (err: any) {
        addToast(err?.message || 'Erro ao atualizar leito.', 'error');
      }
    }
  };

  // Ação rápida no card do leito: Higienização/Manutenção/Liberar — não atribui paciente.
  const handleUpdateBedStatus = async (bedId: number, status: 'LIVRE' | 'MANUTENCAO' | 'HIGIENIZACAO') => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      await ipc.invoke('update-bed-status', { id: bedId, status });
      fetchRooms();
      addToast('Status do leito atualizado.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Erro ao atualizar status do leito.', 'error');
    }
  };

  // ---- FORMULÁRIO DE OCORRÊNCIA ----
  const [incTitle, setIncTitle] = useState('');
  const [incDesc, setIncDesc] = useState('');
  const [incSeverity, setIncSeverity] = useState('Média');

  const handleSaveIncident = async () => {
    if (!incTitle || !incDesc) {
      addToast("Preencha título e descrição", "error");
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('save-security-incident', {
        date: new Date().toISOString(),
        title: incTitle,
        description: incDesc,
        severity: incSeverity,
        author: currentAuthor
      });
      setIncTitle(''); setIncDesc(''); setIncSeverity('Média');
      fetchIncidents();
      addToast("Ocorrência registrada!", "success");
    }
  };

  // ---- FORMULÁRIO DE DISCIPLINA ----
  const [discSeverity, setDiscSeverity] = useState('Leve');
  const [discDesc, setDiscDesc] = useState('');
  const [discMeasure, setDiscMeasure] = useState('Advertência Verbal');

  const handleSaveMeasure = async () => {
    if (!selectedPatientForDiscipline) return;
    if (!discDesc || !discMeasure) {
      addToast("Preencha todos os campos", "error");
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('save-disciplinary-measure', {
        patient_id: selectedPatientForDiscipline.id,
        date: new Date().toISOString(),
        severity: discSeverity,
        description: discDesc,
        measure_applied: discMeasure,
        author: currentAuthor
      });
      setDiscDesc(''); setDiscMeasure('Advertência Verbal'); setDiscSeverity('Leve');
      fetchMeasures(selectedPatientForDiscipline.id);
      addToast("Medida disciplinar registrada!", "success");
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#F8FAFC' }}>
      
      {/* HEADER */}
      <div style={{ background: '#1E293B', color: 'white', padding: '15px 30px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
          <button onClick={onBack} style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer', padding: '5px' }}>
            <ChevronLeft size={24} />
          </button>
          <Shield size={28} color="#3B82F6" />
          <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 'bold' }}>Monitoria e Segurança</h1>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button onClick={() => setActiveTab('mapa')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'mapa' ? '#3B82F6' : 'transparent', color: 'white', fontWeight: activeTab === 'mapa' ? 'bold' : 'normal', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Bed size={18} /> Mapa de Leitos
          </button>
          <button onClick={() => setActiveTab('ocorrencias')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'ocorrencias' ? '#3B82F6' : 'transparent', color: 'white', fontWeight: activeTab === 'ocorrencias' ? 'bold' : 'normal', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={18} /> Ocorrências Gerais
          </button>
          <button onClick={() => setActiveTab('disciplina')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'disciplina' ? '#3B82F6' : 'transparent', color: 'white', fontWeight: activeTab === 'disciplina' ? 'bold' : 'normal', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} /> Medidas Disciplinares
          </button>
        </div>
      </div>

      {/* CONTENT */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '30px', position: 'relative' }}>
        
        <MatriciamentoAlert sector="Monitoria" />

        {/* --- MAPA DE LEITOS --- */}
        {activeTab === 'mapa' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }}>
              <h2 style={{ margin: 0, color: '#1E293B' }}>Controle de Acomodação</h2>
              <button className="btn btn-primary" onClick={() => setShowAddRoomModal(true)} style={{ background: '#3B82F6', border: 'none', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Plus size={18} /> Adicionar Quarto
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '20px' }}>
              {rooms.map(room => (
                <div key={room.id} style={{ background: 'white', borderRadius: '2rem', padding: '20px', boxShadow: 'var(--glass-shadow-soft)', display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>
                    <h3 style={{ margin: 0, color: '#1E293B', fontSize: '1.2rem' }}>{room.name}</h3>
                    <button onClick={() => setEditingRoom(room)} style={{ background: '#F1F5F9', border: 'none', padding: '6px', borderRadius: '6px', color: '#3B82F6', cursor: 'pointer' }} title="Editar Quarto">
                      <Edit2 size={16} />
                    </button>
                  </div>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {room.beds.length === 0 ? (
                      <p style={{ color: '#94A3B8', fontSize: '0.9rem', textAlign: 'center', margin: '20px 0' }}>Nenhum leito configurado.</p>
                    ) : (
                      room.beds.map((bed: any) => {
                        const status = bed.status || 'LIVRE';
                        const isLivre = status === 'LIVRE' && !bed.patient_id;
                        const isOcupado = status === 'OCUPADO' && !!bed.patient_id;
                        const isRessoc = status === 'RESSOCIALIZACAO';
                        const isManutencao = status === 'MANUTENCAO';
                        const isHigienizacao = status === 'HIGIENIZACAO';

                        // Cores: Verde (Livre), Branco (Ocupado), Laranja (Ressocialização), Cinza (Manutenção), Roxo (Higienização)
                        let bgColor = 'white';
                        let textColor = '#1E293B';
                        let borderColor = '#E2E8F0';

                        if (isRessoc) { bgColor = '#F97316'; textColor = 'white'; borderColor = '#F97316'; }
                        else if (isManutencao) { bgColor = '#64748B'; textColor = 'white'; borderColor = '#64748B'; }
                        else if (isHigienizacao) { bgColor = '#A855F7'; textColor = 'white'; borderColor = '#A855F7'; }
                        else if (isLivre) { bgColor = '#10B981'; textColor = 'white'; borderColor = '#10B981'; }

                        const prontuarioLabel = bed.patient_id ? `${String(bed.patient_id).padStart(3, '0')} - ${bed.patient_name}` : '';

                        return (
                          <div
                            key={bed.id}
                            title={bed.patient_name ? `Prontuário: ${String(bed.patient_id).padStart(3, '0')} | Paciente: ${bed.patient_name}` : 'Livre'}
                            style={{
                              background: bgColor,
                              color: textColor,
                              padding: '10px 15px',
                              borderRadius: '8px',
                              border: `1px solid ${borderColor}`,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px',
                              boxShadow: bgColor === 'white' ? '0 1px 2px rgba(0,0,0,0.05)' : 'none'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>{bed.name}</span>
                              {isOcupado && (
                                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', opacity: 0.9, maxWidth: '160px', overflow: 'hidden' }}>
                                  <Avatar src={bed.patient_photo} name={bed.patient_name} size={20} />
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{prontuarioLabel}</span>
                                </span>
                              )}
                              {isRessoc && <span style={{ fontSize: '0.8rem', fontWeight: 'bold' }}>Ressoc. — {prontuarioLabel}</span>}
                              {isManutencao && <span style={{ fontSize: '0.8rem', fontWeight: 'bold' }}>Manutenção</span>}
                              {isHigienizacao && <span style={{ fontSize: '0.8rem', fontWeight: 'bold' }}>Higienização</span>}
                              {isLivre && <span style={{ fontSize: '0.8rem', fontWeight: 'bold' }}>Livre</span>}
                            </div>

                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                              {(isManutencao || isHigienizacao) ? (
                                <button
                                  onClick={() => handleUpdateBedStatus(bed.id, 'LIVRE')}
                                  style={{ fontSize: '0.72rem', padding: '3px 8px', borderRadius: '5px', border: 'none', background: 'rgba(255,255,255,0.25)', color: textColor, cursor: 'pointer' }}
                                  title="Liberar leito"
                                >Liberar</button>
                              ) : (
                                <>
                                  {isLivre && (
                                    <button
                                      onClick={() => handleUpdateBedStatus(bed.id, 'HIGIENIZACAO')}
                                      style={{ fontSize: '0.72rem', padding: '3px 8px', borderRadius: '5px', border: '1px solid #E2E8F0', background: 'transparent', color: '#A855F7', cursor: 'pointer' }}
                                      title="Marcar Higienização"
                                    >Higienizar</button>
                                  )}
                                  {!isOcupado && (
                                    <button
                                      onClick={() => handleUpdateBedStatus(bed.id, 'MANUTENCAO')}
                                      style={{ fontSize: '0.72rem', padding: '3px 8px', borderRadius: '5px', border: '1px solid #E2E8F0', background: 'transparent', color: '#64748B', cursor: 'pointer' }}
                                      title="Marcar Manutenção"
                                    >Manutenção</button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* MODAL DE EDIÇÃO DO QUARTO */}
            {editingRoom && (
              <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.7)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div className="scale-in-modal" style={{ background: 'white', width: '600px', maxHeight: '80vh', borderRadius: '2rem', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
                  
                  <div style={{ padding: '20px 30px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0, fontSize: '1.3rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}><Bed color="#3B82F6" /> Editar: {editingRoom.name}</h3>
                    <button onClick={() => setEditingRoom(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748B' }}><X size={24} /></button>
                  </div>

                  <div style={{ padding: '30px', overflowY: 'auto', flex: 1 }}>
                    
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px' }}>
                      <h4 style={{ margin: 0, color: '#475569' }}>Leitos / Beliches</h4>
                      <button className="btn btn-outline" onClick={() => setAddBedRoomId(editingRoom.id)} style={{ padding: '4px 12px', fontSize: '0.9rem' }}><Plus size={16} /> Adicionar Leito</button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                      {editingRoom.beds.length === 0 ? (
                        <p style={{ textAlign: 'center', color: '#94A3B8' }}>Sem leitos. Clique em adicionar acima.</p>
                      ) : (
                        editingRoom.beds.map((bed: any) => (
                          <div key={bed.id} style={{ border: '1px solid #E2E8F0', borderRadius: '8px', padding: '15px', background: '#F8FAFC' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                              <strong style={{ fontSize: '1.1rem', color: '#1E293B' }}>{bed.name}</strong>
                              <button onClick={() => handleDeleteBed(bed.id)} style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer' }} title="Excluir Leito"><Trash2 size={18} /></button>
                            </div>
                            
                            <div style={{ display: 'flex', gap: '15px', alignItems: 'flex-end' }}>
                              <div style={{ flex: 1 }}>
                                <label style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Paciente Atribuído</label>
                                <select
                                  className="form-input"
                                  value={bed.patient_id || ''}
                                  disabled={bed.status === 'MANUTENCAO'}
                                  onChange={(e) => {
                                    const patientId = e.target.value ? parseInt(e.target.value) : null;
                                    const newStatus = patientId ? (bed.status === 'LIVRE' ? 'OCUPADO' : bed.status) : 'LIVRE';
                                    handleUpdateBed(bed.id, patientId, newStatus);
                                  }}
                                >
                                  <option value="">-- Leito Vazio (Livre) --</option>
                                  {patientsList.map(p => (
                                    <option key={p.id} value={p.id}>{String(p.id).padStart(3, '0')} - {p.name}</option>
                                  ))}
                                </select>
                                {bed.status === 'MANUTENCAO' && <div style={{ fontSize: '0.75rem', color: '#EF4444', marginTop: 4 }}>Leito em manutenção — libere antes de atribuir paciente.</div>}
                              </div>
                              <div style={{ width: '150px' }}>
                                <label style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Status Especial</label>
                                <select
                                  className="form-input"
                                  value={bed.status}
                                  onChange={(e) => handleUpdateBed(bed.id, bed.patient_id, e.target.value)}
                                  disabled={!bed.patient_id}
                                >
                                  <option value="OCUPADO">Ocupado</option>
                                  <option value="RESSOCIALIZACAO">Ressocialização</option>
                                </select>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div style={{ padding: '20px 30px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between' }}>
                    <button onClick={() => handleDeleteRoom(editingRoom.id)} style={{ color: '#EF4444', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>Deletar Quarto Inteiro</button>
                    <button className="btn btn-primary" onClick={() => setEditingRoom(null)} style={{ background: '#3B82F6', border: 'none' }}>Concluir</button>
                  </div>
                </div>
              </div>
            )}
            {/* MODAL DE ADICIONAR QUARTO */}
            {showAddRoomModal && (
              <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.7)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div className="scale-in-modal" style={{ background: 'white', width: '400px', borderRadius: '2rem', padding: '25px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
                  <h3 style={{ marginTop: 0, color: '#1E293B', marginBottom: '20px' }}>Novo Quarto</h3>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Nome do Quarto</label>
                  <input type="text" className="form-input" style={{ width: '100%', marginBottom: '20px' }} value={newRoomName} onChange={e => setNewRoomName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleAddRoom(); }} placeholder="Ex: Quarto 1, Enfermaria..." autoFocus />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                    <button className="btn btn-outline" onClick={() => { setShowAddRoomModal(false); setNewRoomName(''); }}>Cancelar</button>
                    <button className="btn btn-primary" onClick={handleAddRoom} style={{ background: '#3B82F6', border: 'none' }}>Salvar</button>
                  </div>
                </div>
              </div>
            )}

            {/* MODAL DE ADICIONAR LEITO */}
            {addBedRoomId && (
              <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.8)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div className="scale-in-modal" style={{ background: 'white', width: '400px', borderRadius: '2rem', padding: '25px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
                  <h3 style={{ marginTop: 0, color: '#1E293B', marginBottom: '20px' }}>Novo Leito / Beliche</h3>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Nome da Cama</label>
                  <input type="text" className="form-input" style={{ width: '100%', marginBottom: '20px' }} value={newBedName} onChange={e => setNewBedName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleAddBed(); }} placeholder="Ex: Beliche 1 - Cima" autoFocus />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                    <button className="btn btn-outline" onClick={() => { setAddBedRoomId(null); setNewBedName(''); }}>Cancelar</button>
                    <button className="btn btn-primary" onClick={handleAddBed} style={{ background: '#3B82F6', border: 'none' }}>Adicionar</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- OCORRÊNCIAS GERAIS --- */}
        {activeTab === 'ocorrencias' && (
          <div style={{ display: 'flex', gap: '30px' }}>
            {/* Form */}
            <div style={{ flex: '0 0 350px', background: 'white', padding: '25px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', height: 'fit-content' }}>
              <h3 style={{ margin: '0 0 20px 0', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}><Plus size={20} color="#3B82F6" /> Nova Ocorrência</h3>
              
              <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Título / Assunto</label>
                  <input type="text" className="form-input" value={incTitle} onChange={e => setIncTitle(e.target.value)} placeholder="Ex: Apreensão de material" />
                </div>
                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Gravidade</label>
                  <select className="form-input" value={incSeverity} onChange={e => setIncSeverity(e.target.value)}>
                    <option value="Leve">Leve</option>
                    <option value="Média">Média</option>
                    <option value="Grave">Grave</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Descrição Detalhada</label>
                  <textarea className="form-input" rows={6} value={incDesc} onChange={e => setIncDesc(e.target.value)} placeholder="Descreva os fatos ocorridos..."></textarea>
                </div>
                <button className="btn btn-primary" onClick={handleSaveIncident} style={{ background: '#3B82F6', border: 'none', width: '100%', padding: '12px' }}>Salvar Ocorrência</button>
              </div>
            </div>

            {/* List */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'white', padding: '15px 25px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                <h3 style={{ margin: 0, color: '#1E293B' }}>Livro de Ocorrências</h3>
                <button onClick={() => window.print()} className="btn btn-outline" style={{ padding: '6px 12px', fontSize: '0.9rem' }}>Imprimir Relatório</button>
              </div>

              {incidents.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#94A3B8', padding: '40px', background: 'white', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>Nenhuma ocorrência registrada.</div>
              ) : incidents.map(inc => (
                <div key={inc.id} style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', borderLeft: `4px solid ${inc.severity === 'Grave' ? '#EF4444' : inc.severity === 'Média' ? '#F59E0B' : '#3B82F6'}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                    <h4 style={{ margin: 0, fontSize: '1.2rem', color: '#1E293B' }}>{inc.title}</h4>
                    <span style={{ fontSize: '0.85rem', color: '#64748B', fontWeight: 'bold' }}>{new Date(inc.date).toLocaleString('pt-BR')}</span>
                  </div>
                  <div style={{ display: 'inline-block', padding: '4px 8px', borderRadius: '2rem', fontSize: '0.75rem', fontWeight: 'bold', marginBottom: '15px', background: inc.severity === 'Grave' ? '#FEE2E2' : inc.severity === 'Média' ? '#FEF3C7' : '#DBEAFE', color: inc.severity === 'Grave' ? '#EF4444' : inc.severity === 'Média' ? '#D97706' : '#2563EB' }}>
                    Grau: {inc.severity}
                  </div>
                  <p style={{ margin: 0, color: '#334155', whiteSpace: 'pre-wrap', lineHeight: '1.5' }}>{inc.description}</p>
                  <div style={{ marginTop: '15px', paddingTop: '10px', borderTop: '1px solid #F1F5F9', fontSize: '0.8rem', color: '#94A3B8' }}>Registrado por: {inc.author}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* --- MEDIDAS DISCIPLINARES --- */}
        {activeTab === 'disciplina' && (
          <div style={{ display: 'flex', height: '100%', gap: '30px' }}>
            {/* Lista Lateral de Pacientes */}
            <div style={{ width: '300px', background: 'white', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '20px', borderBottom: '1px solid #E2E8F0' }}>
                <h3 style={{ margin: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}><Users size={20} color="#3B82F6" /> Selecionar Paciente</h3>
              </div>
              <div style={{ padding: '15px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {patientsList.map(p => (
                  <button
                    key={p.id}
                    onClick={() => setSelectedPatientForDiscipline(p)}
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      border: `1px solid ${selectedPatientForDiscipline?.id === p.id ? '#3B82F6' : '#E2E8F0'}`,
                      background: selectedPatientForDiscipline?.id === p.id ? '#EFF6FF' : 'white',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.2s',
                      color: selectedPatientForDiscipline?.id === p.id ? '#1E3A8A' : '#1E293B',
                      fontWeight: selectedPatientForDiscipline?.id === p.id ? 'bold' : 'normal'
                    }}
                  >
                    <span>{String(p.id).padStart(3, '0')} - {p.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Conteúdo do Paciente */}
            {selectedPatientForDiscipline ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '20px', overflowY: 'auto' }}>

                <PatientProfileHeader
                  name={selectedPatientForDiscipline?.name || ''}
                  photoBase64={selectedPatientForDiscipline?.photo_base64}
                  subtitle={selectedPatientForDiscipline?.cpf ? `CPF: ${selectedPatientForDiscipline.cpf}` : undefined}
                  badges={[{ label: 'Monitoria', icon: <Shield size={14} />, background: '#FEF9C3', color: '#A16207' }]}
                />

                <div style={{ background: 'white', padding: '25px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                  <h3 style={{ marginTop: 0, color: '#1E293B', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>Aplicar Medida Disciplinar</h3>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '20px', marginBottom: '20px' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Tipo de Medida</label>
                      <select className="form-input" value={discMeasure} onChange={e => setDiscMeasure(e.target.value)}>
                        <option value="Advertência Verbal">Advertência Verbal</option>
                        <option value="Restrição de Pátio">Restrição de Pátio</option>
                        <option value="Restrição de Visitas">Restrição de Visitas</option>
                        <option value="Isolamento / Contenção">Isolamento / Contenção</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Gravidade da Infração</label>
                      <select className="form-input" value={discSeverity} onChange={e => setDiscSeverity(e.target.value)}>
                        <option value="Leve">Leve</option>
                        <option value="Média">Média</option>
                        <option value="Grave">Grave</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '5px' }}>Motivo / Descrição</label>
                    <textarea className="form-input" rows={3} value={discDesc} onChange={e => setDiscDesc(e.target.value)} placeholder="Motivo da medida disciplinar..."></textarea>
                  </div>
                  <div style={{ textAlign: 'right', marginTop: '20px' }}>
                    <button className="btn btn-primary" onClick={handleSaveMeasure} style={{ background: '#3B82F6', border: 'none', padding: '10px 20px' }}>Aplicar Medida</button>
                  </div>
                </div>

                <div style={{ flex: 1, background: 'white', padding: '25px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                  <h3 style={{ marginTop: 0, color: '#1E293B', marginBottom: '20px' }}>Histórico Comportamental</h3>
                  
                  {measures.length === 0 ? (
                    <p style={{ color: '#94A3B8', textAlign: 'center', fontStyle: 'italic' }}>Nenhuma medida registrada para este paciente.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                      {measures.map(m => (
                        <div key={m.id} style={{ border: '1px solid #E2E8F0', borderRadius: '8px', padding: '15px', background: '#F8FAFC' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                            <strong style={{ color: '#1E293B', fontSize: '1.1rem' }}>{m.measure_applied}</strong>
                            <span style={{ fontSize: '0.85rem', color: '#64748B' }}>{new Date(m.date).toLocaleString('pt-BR')}</span>
                          </div>
                          <div style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '2rem', fontSize: '0.75rem', fontWeight: 'bold', marginBottom: '10px', background: m.severity === 'Grave' ? '#FEE2E2' : m.severity === 'Média' ? '#FEF3C7' : '#DBEAFE', color: m.severity === 'Grave' ? '#EF4444' : m.severity === 'Média' ? '#D97706' : '#2563EB' }}>
                            Infração: {m.severity}
                          </div>
                          <p style={{ margin: 0, color: '#475569', fontSize: '0.9rem' }}>{m.description}</p>
                          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: '#94A3B8' }}>Aplicado por: {m.author}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>
              ) : (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', background: 'white', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', minHeight: '100%', padding: '40px' }}>
                  <AlertTriangle size={64} style={{ opacity: 0.2, marginBottom: '20px' }} />
                  <h3>Nenhum Paciente Selecionado</h3>
                  <p>Selecione um paciente na lista ao lado para gerenciar suas medidas disciplinares.</p>

                  <div style={{ width: '100%', maxWidth: '800px', marginTop: '40px' }}>
                    <MatriciamentoArchive />
                  </div>
                </div>
              )}
            </div>
        )}

      </div>
    </div>
  );
};
