import React, { useState, useEffect } from 'react';
import { ChevronLeft, Apple, Activity, Calendar, FileText, Save, Lock, ShoppingCart, CheckCircle2, Circle, Plus, Trash2, Printer, Search } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { MatriciamentoAlert } from '../../components/MatriciamentoAlert';
import { MatriciamentoArchive } from '../../components/MatriciamentoArchive';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { getIpc } from '../../utils/ipc';
import { PatientProfileHeader } from '../../components/PatientProfileHeader';

const ShoppingList = () => {
  const { addToast } = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [newItem, setNewItem] = useState('');
  const [newQuantity, setNewQuantity] = useState('');
  const [category, setCategory] = useState('Mercado');

  useEffect(() => { fetchItems(); }, []);

  const fetchItems = async () => {
    const ipc = getIpc();
    if(ipc) {
      const data = await ipc.invoke('get-nutrition-shopping');
      setItems(data || []);
    }
  }

  const handleAdd = async () => {
    if(!newItem) return;
    const ipc = getIpc();
    if(ipc) {
      await ipc.invoke('save-nutrition-shopping', { category, item: newItem, quantity: newQuantity });
      setNewItem('');
      setNewQuantity('');
      fetchItems();
    }
  }

  const toggleStatus = async (id: number, currentStatus: string) => {
    const ipc = getIpc();
    if(ipc) {
      await ipc.invoke('update-nutrition-shopping', { id, status: currentStatus === 'Pendente' ? 'Comprado' : 'Pendente' });
      fetchItems();
    }
  }

  const handleDelete = async (id: number) => {
    const ipc = getIpc();
    if(ipc) {
      await ipc.invoke('delete-nutrition-shopping', { id });
      fetchItems();
    }
  }

  const categories = ['Mercado', 'Carnes', 'Hortifruti'];

  return (
    <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', flex: 1, display: 'flex', flexDirection: 'column' }}>
      <style>{`
        @media print {
          .print-container {
            display: block !important;
          }
          .print-category {
            page-break-after: always;
            break-after: page;
            margin-bottom: 20px;
            width: 100% !important;
          }
          .print-category:last-child {
            page-break-after: auto;
            break-after: auto;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }}>
        <h2 style={{ margin: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}><ShoppingCart size={24} color="#10B981" /> Lista de Compras</h2>
        <button onClick={() => window.print()} className="btn btn-outline" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Printer size={18} /> Imprimir Lista</button>
      </div>
      
      <div className="no-print" style={{ display: 'flex', gap: '15px', marginBottom: '30px' }}>
        <select className="form-input" style={{ width: '200px' }} value={category} onChange={e => setCategory(e.target.value)}>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <input type="text" className="form-input" style={{ flex: 1 }} value={newItem} onChange={e => setNewItem(e.target.value)} placeholder="Adicionar novo item..." onKeyDown={e => e.key === 'Enter' && handleAdd()} />
        <input type="text" className="form-input" style={{ width: '150px' }} value={newQuantity} onChange={e => setNewQuantity(e.target.value)} placeholder="Quant. (ex: 2kg)" onKeyDown={e => e.key === 'Enter' && handleAdd()} />
        <button className="btn btn-primary" onClick={handleAdd} style={{ background: '#10B981', border: 'none' }}><Plus size={20} /></button>
      </div>

      <div className="print-container" style={{ display: 'flex', gap: '30px', flex: 1, overflowY: 'auto' }}>
        {categories.map(cat => (
          <div key={cat} className="print-category" style={{ flex: 1, background: '#F8FAFC', padding: '20px', borderRadius: '8px' }}>
            <h3 style={{ marginTop: 0, color: '#475569', borderBottom: '2px solid #E2E8F0', paddingBottom: '10px' }}>{cat}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {items.filter(i => i.category === cat).map(i => (
                <div key={i.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'white', padding: '12px', borderRadius: '6px', borderLeft: `4px solid #10B981` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
                    <div style={{ width: '18px', height: '18px', border: '2px solid #94A3B8', borderRadius: '3px' }}></div>
                    <span style={{ color: '#1E293B' }}>
                      {i.item} {i.quantity ? <span style={{ color: '#64748B', fontSize: '0.9em', marginLeft: '8px' }}>({i.quantity})</span> : null}
                    </span>
                  </div>
                  <button className="no-print" onClick={() => handleDelete(i.id)} style={{ background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', padding: '4px' }}><Trash2 size={16} /></button>
                </div>
              ))}
              {items.filter(i => i.category === cat).length === 0 && <p style={{ color: '#94A3B8', fontSize: '0.9rem', textAlign: 'center' }}>Vazio</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export const Nutricao = ({ onBack }: { onBack: () => void }) => {
  const { addToast } = useToast();

  const [patients, setPatients] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'patients' | 'shopping'>('patients');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Tabs: 'novo' | 'historico'
  const [activeTab, setActiveTab] = useState<'novo' | 'historico'>('novo');

  // Form State
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [abdominal, setAbdominal] = useState('');
  const [imc, setImc] = useState('');
  const [bodyFat, setBodyFat] = useState('');
  const [muscleMass, setMuscleMass] = useState('');
  const [objective, setObjective] = useState('Perda de Peso');
  const [dietPlan, setDietPlan] = useState('');
  const [bowelMovement, setBowelMovement] = useState('Regular');
  const [notes, setNotes] = useState('');

  // Historico
  const [history, setHistory] = useState<any[]>([]);

  const currentAuthorName = "NUTRI João Souza"; // Mock

  useEffect(() => {
    fetchPatients();
  }, []);

  useEffect(() => {
    if (selectedPatient) {
      if (activeTab === 'historico') fetchHistory();
    }
  }, [selectedPatient, activeTab]);

  const fetchPatients = async () => {
    setIsLoading(true);
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-nutrition-patients-status');
        setPatients(data || []);
      } catch (err) {
        console.error(err);
      }
    }
    setIsLoading(false);
  };

  const fetchHistory = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const data = await ipc.invoke('get-nutrition-history', { patient_id: selectedPatient.id });
        setHistory(data || []);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const clearForm = () => {
    setWeight('');
    setHeight('');
    setAbdominal('');
    setNotes('');
    setImc('');
    setBodyFat('');
    setMuscleMass('');
    setObjective('Perda de Peso');
    setDietPlan('');
    setBowelMovement('Regular');
  };

  const handleSave = async () => {
    if (!selectedPatient) {
      addToast('Selecione um paciente na lista primeiro.', 'error');
      return;
    }
    if (!weight && !height && !abdominal && !notes) {
      addToast('Preencha ao menos uma informação da avaliação.', 'error');
      return;
    }

    const ipc = getIpc();
    if (ipc) {
      try {
        const data = {
          patient_id: selectedPatient.id,
          date: new Date().toISOString().split('T')[0],
          weight: parseFloat(weight) || null,
          height: parseFloat(height) || null,
          abdominal: parseFloat(abdominal) || null,
          imc: parseFloat(imc) || null,
          body_fat: parseFloat(bodyFat) || null,
          muscle_mass: parseFloat(muscleMass) || null,
          objective,
          diet_plan: dietPlan,
          bowel_movement: bowelMovement,
          notes,
          author: currentAuthorName
        };
        await ipc.invoke('save-nutrition-record', data);
        addToast('Avaliação Nutricional salva com sucesso!', 'success');
        clearForm();
        fetchPatients();
      } catch (err) {
        console.error(err);
        addToast('Erro ao salvar avaliação.', 'error');
      }
    }
  };

  // Prepara os dados para o gráfico de forma decrescente (histórico) e reverte para mostrar cronologicamente
  const chartData = [...history].reverse().filter(h => h.weight).map(h => ({
    name: new Date(h.date).toLocaleDateString('pt-BR').substring(0, 5),
    Peso: h.weight,
    DataCompleta: new Date(h.date).toLocaleDateString('pt-BR')
  }));

  return (
    <div style={{ display: 'flex', height: '100vh', background: '#F8FAFC' }}>
      
      {/* Sidebar: Pacientes (Agenda) */}
      <div style={{ width: '320px', background: 'white', borderRight: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '30px', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button className="btn btn-outline" onClick={onBack} style={{ padding: '6px' }}><ChevronLeft size={20} /></button>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Apple size={20} color="#10B981" /> Nutrição
            </h2>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748B' }}>Avaliações Semanais</p>
          </div>
        </div>

        <div style={{ padding: '15px', borderBottom: '1px solid #E2E8F0' }}>
          <button 
            onClick={() => { setViewMode('shopping'); setSelectedPatient(null); }}
            style={{ width: '100%', padding: '12px', borderRadius: '8px', border: 'none', background: viewMode === 'shopping' ? '#10B981' : '#F1F5F9', color: viewMode === 'shopping' ? 'white' : '#475569', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'pointer' }}
          >
            <ShoppingCart size={18} /> Lista de Compras
          </button>
        </div>

        <div style={{ padding: '15px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ position: 'relative', marginBottom: '10px' }}>
            <Search size={16} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
            <input 
              type="text" 
              className="form-input" 
              placeholder="Buscar paciente..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ width: '100%', paddingLeft: '32px' }}
            />
          </div>
          
          {isLoading ? (
            <p style={{ textAlign: 'center', color: '#64748B' }}>Carregando...</p>
          ) : patients
              .filter(p => p.name.toLowerCase().includes(searchQuery.toLowerCase()) || String(p.id).includes(searchQuery))
              .map(p => (
            <button
              key={p.id}
              onClick={() => { setSelectedPatient(p); clearForm(); setActiveTab('novo'); setViewMode('patients'); }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
                padding: '12px',
                borderRadius: '8px',
                border: `1px solid ${selectedPatient?.id === p.id ? '#10B981' : '#E2E8F0'}`,
                background: selectedPatient?.id === p.id ? '#ECFDF5' : 'white',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'all 0.2s'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ color: '#1E293B' }}><strong>{String(p.id).padStart(3, '0')} - {p.name}</strong></div>
                <span style={{ fontSize: '0.75rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', background: p.needs_session ? '#FEE2E2' : '#D1FAE5', color: p.needs_session ? '#EF4444' : '#10B981' }}>
                  {p.needs_session ? 'Pendente' : 'Em dia'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.8rem', color: '#64748B' }}>
                <Calendar size={14} />
                {p.days_since_last === -1 ? 'Sem avaliação registrada' : `Última: há ${p.days_since_last} dias`}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto', padding: '30px' }}>
        
        <MatriciamentoAlert sector="Nutrição" />

        {viewMode === 'shopping' ? (
          <ShoppingList />
        ) : selectedPatient ? (
          <>
            <PatientProfileHeader
              name={selectedPatient?.name || ''}
              photoBase64={selectedPatient?.photo_base64}
              subtitle={`Leito: ${selectedPatient.bed_number || 'N/I'} | Data de Nascimento: ${selectedPatient.birth_date ? new Date(selectedPatient.birth_date).toLocaleDateString('pt-BR') : 'Não informada'}`}
              badges={[{ label: 'Nutrição', icon: <Apple size={14} />, background: '#D1FAE5', color: '#047857' }]}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }}>
              <div>
                <h1 style={{ margin: 0, color: '#1E293B', fontSize: '1.8rem', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span><strong>{selectedPatient?.name}</strong></span>
                </h1>
                <p style={{ margin: '5px 0 0 0', color: '#64748B' }}>Leito: {selectedPatient.bed_number} | Data de Nascimento: {new Date(selectedPatient.birth_date).toLocaleDateString('pt-BR')}</p>
              </div>

              <div style={{ display: 'flex', background: 'white', padding: '4px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
                <button onClick={() => setActiveTab('novo')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'novo' ? '#10B981' : 'transparent', color: activeTab === 'novo' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'novo' ? 'bold' : 'normal' }}>Novo Atendimento</button>
                <button onClick={() => setActiveTab('historico')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'historico' ? '#10B981' : 'transparent', color: activeTab === 'historico' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'historico' ? 'bold' : 'normal' }}>Histórico / Evolução</button>
              </div>
            </div>

            {/* TAB: NOVO ATENDIMENTO */}
            {activeTab === 'novo' && (
              <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                <h2 style={{ marginTop: 0, color: '#1E293B', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px', marginBottom: '20px' }}>Avaliação Antropométrica e Clínica</h2>
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px', marginBottom: '30px' }}>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>IMC (kg/m²)</label>
                    <input type="number" step="0.1" className="form-input" value={imc} onChange={e => setImc(e.target.value)} placeholder="Auto calculado" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>% Gordura</label>
                    <input type="number" step="0.1" className="form-input" value={bodyFat} onChange={e => setBodyFat(e.target.value)} placeholder="Ex: 20.5" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Massa Muscular (kg)</label>
                    <input type="number" step="0.1" className="form-input" value={muscleMass} onChange={e => setMuscleMass(e.target.value)} placeholder="Ex: 30.0" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Objetivo</label>
                    <select className="form-input" value={objective} onChange={e => setObjective(e.target.value)}>
                      <option value="Perda de Peso">Perda de Peso</option>
                      <option value="Ganho de Massa">Ganho de Massa Muscular</option>
                      <option value="Manutenção">Manutenção</option>
                      <option value="Clínico / Patologia">Clínico / Patologia</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Func. Intestinal</label>
                    <select className="form-input" value={bowelMovement} onChange={e => setBowelMovement(e.target.value)}>
                      <option value="Regular">Regular</option>
                      <option value="Constipação">Constipação</option>
                      <option value="Diarreia">Diarreia</option>
                      <option value="Irregular">Irregular</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Peso (kg)</label>
                    <input type="number" step="0.1" className="form-input" value={weight} onChange={e => setWeight(e.target.value)} placeholder="Ex: 75.5" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Altura (m)</label>
                    <input type="number" step="0.01" className="form-input" value={height} onChange={e => setHeight(e.target.value)} placeholder="Ex: 1.75" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Circunf. Abdominal (cm)</label>
                    <input type="number" step="0.1" className="form-input" value={abdominal} onChange={e => setAbdominal(e.target.value)} placeholder="Ex: 90.0" />
                  </div>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Plano Alimentar</label>
                  <textarea className="form-input" rows={5} value={dietPlan} onChange={e => setDietPlan(e.target.value)} placeholder="Descreva o plano alimentar prescrito (refeições, porções, restrições)..."></textarea>
                </div>

                <div style={{ marginBottom: '30px' }}>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Observações e Conduta Dietoterápica</label>
                  <textarea className="form-input" rows={5} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Descreva os ajustes na dieta, aceitação alimentar e demais observações..."></textarea>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <button className="btn btn-primary" onClick={handleSave} style={{ background: '#10B981', borderColor: '#10B981', display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px', fontSize: '1.1rem' }}>
                    <Save size={20} /> Salvar Avaliação
                  </button>
                </div>
              </div>
            )}

            {/* TAB: HISTÓRICO */}
            {activeTab === 'historico' && (
              <div>
                {history.length > 0 && chartData.length > 1 && (
                  <div style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', marginBottom: '30px' }}>
                    <h3 style={{ margin: '0 0 20px 0', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}><Activity size={20} color="#10B981" /> Evolução de Peso</h3>
                    <div style={{ height: '300px', width: '100%' }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                          <XAxis dataKey="name" stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke="#64748B" fontSize={12} tickLine={false} axisLine={false} domain={['auto', 'auto']} />
                          <Tooltip 
                            contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}
                            labelStyle={{ color: '#64748B', fontWeight: 'bold', marginBottom: '5px' }}
                            formatter={(value: any) => [`${value} kg`, 'Peso']}
                          />
                          <Line type="monotone" dataKey="Peso" stroke="#10B981" strokeWidth={3} dot={{ r: 4, strokeWidth: 2, fill: 'white' }} activeDot={{ r: 6 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                  {history.length === 0 ? (
                    <div style={{ background: 'white', padding: '40px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', textAlign: 'center', color: '#94A3B8' }}>
                      <FileText size={48} style={{ opacity: 0.5, marginBottom: '10px' }} />
                      <p>Nenhuma avaliação nutricional registrada para este paciente.</p>
                    </div>
                  ) : history.map(h => {
                    let imc: string | null = null;
                    if (h.weight && h.height) {
                      imc = (h.weight / (h.height * h.height)).toFixed(1);
                    }
                    
                    return (
                      <div key={h.id} style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', borderLeft: '4px solid #10B981' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '15px', borderBottom: '1px solid #F1F5F9', paddingBottom: '10px' }}>
                          <span style={{ fontWeight: 'bold', color: '#1E293B' }}>Data: {new Date(h.date).toLocaleDateString('pt-BR')}</span>
                          <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Por: {h.author}</span>
                        </div>
                        
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '15px', marginBottom: '20px', background: '#F8FAFC', padding: '15px', borderRadius: '8px' }}>
                          <div>
                            <strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>Peso</strong>
                            <span style={{ fontSize: '1.2rem', color: '#1E293B', fontWeight: 'bold' }}>{h.weight ? `${h.weight} kg` : '--'}</span>
                          </div>
                          <div>
                            <strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>Altura</strong>
                            <span style={{ fontSize: '1.2rem', color: '#1E293B', fontWeight: 'bold' }}>{h.height ? `${h.height} m` : '--'}</span>
                          </div>
                          <div>
                            <strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>IMC</strong>
                            <span style={{ fontSize: '1.2rem', color: '#1E293B', fontWeight: 'bold' }}>{imc ? imc : '--'}</span>
                          </div>
                          <div>
                            <strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>Circunf. Abdominal</strong>
                            <span style={{ fontSize: '1.2rem', color: '#1E293B', fontWeight: 'bold' }}>{h.abdominal ? `${h.abdominal} cm` : '--'}</span>
                          </div>
                        </div>

                        {h.notes && (
                          <div>
                            <strong style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Observações</strong>
                            <p style={{ margin: 0, color: '#334155', whiteSpace: 'pre-wrap' }}>{h.notes}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100%', color: '#94A3B8' }}>
            <Apple size={64} style={{ opacity: 0.2, marginBottom: '30px' }} />
            <h2>Avaliação Nutricional</h2>
            <p>Selecione um paciente na agenda ao lado para iniciar o atendimento.</p>

            <div style={{ width: '100%', maxWidth: '800px', marginTop: '40px' }}>
              <MatriciamentoArchive />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
