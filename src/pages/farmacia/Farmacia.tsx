import React, { useState, useEffect } from 'react';
import { Pill, Package, ClipboardList, Plus, Search, CheckCircle, XCircle, AlertTriangle, Printer } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import GerarDossieButton from '../../components/GerarDossieButton';

const Farmacia = () => {
  const [activeTab, setActiveTab] = useState('estoque');
  const [items, setItems] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [dispensations, setDispensations] = useState<any[]>([]);
  const [specialPrescriptions, setSpecialPrescriptions] = useState<any[]>([]);
  const [demandasCompra, setDemandasCompra] = useState<any[]>([]);

  const [searchTerm, setSearchTerm] = useState('');
  
  // Modals state
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [movementForm, setMovementForm] = useState({ quantity: '', type: 'Entrada', notes: '', lote: '', validade: '' });

  const [showNewItemModal, setShowNewItemModal] = useState(false);
  const [newItemForm, setNewItemForm] = useState({
    name: '', type: 'Medicamento', unit: '',
    active_principle: '', pharmaceutical_form: '', administration_route: '',
    batch: '', expiration_date: '', quantidade_inicial: '', manufacturer: '', barcode: '', price: '', min_stock: ''
  });

  const [patients, setPatients] = useState<any[]>([]);
  const [selectedReportPatient, setSelectedReportPatient] = useState<any>(null);
  const [reportData, setReportData] = useState<any>(null);
  const [reportMonth, setReportMonth] = useState(new Date().getMonth() + 1);
  const [reportYear, setReportYear] = useState(new Date().getFullYear());

  const [showDispenseModal, setShowDispenseModal] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [dispenseForm, setDispenseForm] = useState<any[]>([]);

  const [showViewModal, setShowViewModal] = useState(false);
  const [viewPatientData, setViewPatientData] = useState<any>(null);
  const [printPrescriptionData, setPrintPrescriptionData] = useState<any>(null);

  useEffect(() => {
    fetchData();
  }, [activeTab]);

  const fetchData = async () => {
    const ipc = getIpc();
    if (!ipc) return;

    if (activeTab === 'estoque') {
      const itms = await ipc.invoke('get-farm-produtos');
      setItems(itms || []);
    } else if (activeTab === 'caixinhas') {
      const prescs = await ipc.invoke('get-active-prescriptions');
      setPrescriptions(prescs || []);
      const disp = await ipc.invoke('get-pharmacy-dispensations');
      setDispensations(disp || []);
    } else if (activeTab === 'solicitacoes') {
      const reqs = await ipc.invoke('get-pharmacy-requests');
      setRequests(reqs || []);
    } else if (activeTab === 'pacientes') {
      const pats = await ipc.invoke('get-patients');
      setPatients(pats || []);
    } else if (activeTab === 'receituarios') {
      const rx = await ipc.invoke('get-special-prescriptions', {});
      setSpecialPrescriptions(rx || []);
    } else if (activeTab === 'alertas') {
      const d = await ipc.invoke('get-farm-demandas', { tipo_demanda: 'COMPRA_CLINICA', status: 'PENDENTE' });
      setDemandasCompra(d || []);
    }
  };

  const resolverDemanda = async (id: number) => {
    const ipc = getIpc(); if (!ipc) return;
    try { await ipc.invoke('resolve-farm-demanda', { id }); fetchData(); } catch (e) { console.error(e); }
  };

  const handleOpenEntry = (item: any) => {
    setSelectedItem(item);
    setMovementForm({ quantity: '', type: 'Entrada', notes: '', lote: '', validade: '' });
    setShowEntryModal(true);
  };

  const addToast = (msg: string, type: string) => console.log(msg, type);

  const handleSaveMovement = async () => {
    if (!movementForm.quantity || !movementForm.lote.trim() || !movementForm.validade) {
      alert('Número do Lote e Data de Validade são obrigatórios (controle sanitário).');
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('farm-registrar-entrada', {
          nome_medicamento: selectedItem.nome_medicamento,
          quantidade: parseInt(movementForm.quantity),
          lote: movementForm.lote.trim(),
          validade: movementForm.validade
        });
        setShowEntryModal(false);
        fetchData();
      } catch (e: any) {
        alert(e?.message || 'Erro ao registrar movimentação.');
      }
    }
  };

  const handleSaveNewItem = async () => {
    if (!newItemForm.name || !newItemForm.unit || !newItemForm.min_stock) {
      alert('Por favor, preencha o Nome Comercial, a Concentração e a Quantidade Mínima.');
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('farm-create-produto', {
          nome_medicamento: newItemForm.name,
          tipo: newItemForm.type,
          principio_ativo: newItemForm.active_principle,
          laboratorio: newItemForm.manufacturer,
          codigo_barras: newItemForm.barcode,
          concentracao: newItemForm.unit,
          forma_farmaceutica: newItemForm.pharmaceutical_form,
          via_administracao: newItemForm.administration_route,
          custo_unitario: newItemForm.price ? parseFloat(newItemForm.price) : 0,
          estoque_minimo: parseInt(newItemForm.min_stock),
          lote: newItemForm.batch,
          validade: newItemForm.expiration_date,
          quantidade_inicial: newItemForm.quantidade_inicial
        });
        setShowNewItemModal(false);
        setNewItemForm({
          name: '', type: 'Medicamento', unit: '',
          active_principle: '', pharmaceutical_form: '', administration_route: '',
          batch: '', expiration_date: '', quantidade_inicial: '', manufacturer: '', barcode: '', price: '', min_stock: ''
        });
        fetchData();
        addToast('Produto cadastrado com sucesso!', 'success');
      } catch (e: any) {
        alert(e?.message || 'Erro ao cadastrar produto.');
      }
    }
  };

  const handleOpenDispense = (patient: any) => {
    setSelectedPatient(patient);
    // Parse prescription JSON to array
    let parsed = [];
    try {
      parsed = JSON.parse(patient.prescription);
    } catch(e) {}
    
    // Auto-map to dispensing fields
    const defaultDispense = parsed.map((itm: any) => {
      const m = itm.m || '0';
      const t = itm.t || '0';
      const n = itm.n || '0';
      
      let freq = itm.frequency;
      if (!freq && (m !== '0' || t !== '0' || n !== '0')) {
        freq = `${m} - ${t} - ${n}`;
      }

      let defaultTimes = '09:00';
      if (freq) {
        const f = freq.toLowerCase();
        if (f.includes('12/12')) defaultTimes = '09:00, 20:00';
        else if (f.includes('8/8')) defaultTimes = '06:00, 14:00, 22:00';
        else if (f.includes('6/6')) defaultTimes = '06:00, 12:00, 18:00, 00:00';
        else if (m !== '0' && t !== '0' && n !== '0') defaultTimes = '09:00, 14:00, 20:00';
        else if (m !== '0' && n !== '0') defaultTimes = '09:00, 20:00';
        else if (m !== '0' && t !== '0') defaultTimes = '09:00, 14:00';
        else if (t !== '0' && n !== '0') defaultTimes = '14:00, 20:00';
        else if (m !== '0') defaultTimes = '09:00';
        else if (t !== '0') defaultTimes = '14:00';
        else if (n !== '0') defaultTimes = '20:00';
      }
      
      return {
        name: itm.medication || itm.medicine,
        dosage: itm.dosage || '',
        frequency: freq || 'Uso não especificado',
        times: defaultTimes,
        quantity_dispensed: ''
      };
    });
    setDispenseForm(defaultDispense);
    setShowDispenseModal(true);
  };

  const handleViewPrescription = (patient: any) => {
    setViewPatientData(patient);
    setShowViewModal(true);
  };

  const handlePrintList = (patient: any) => {
    setPrintPrescriptionData(patient);
    setTimeout(() => {
      window.print();
      setPrintPrescriptionData(null);
    }, 100);
  };

  const handleSaveDispensation = async () => {
    const ipc = getIpc();
    if (ipc) {
      // 1. Create Dispensation Record
      await ipc.invoke('create-pharmacy-dispensation', {
        patient_id: selectedPatient.patient_id,
        date: new Date().toISOString(),
        dispensed_items: JSON.stringify(dispenseForm)
      });
      
      // 2. We should ideally deduct from stock here, but since names might not exactly match 
      // the inventory `pharmacy_items` perfectly (free text from doctors), we would need a proper linking.
      // For now, let's just log the dispensation. 
      
      setShowDispenseModal(false);
      fetchData();
    }
  };

  const handleUpdateRequest = async (id: number, status: string) => {
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('update-pharmacy-request', {
        id,
        status,
        handled_by: 'Farmacêutico(a)'
      });
      fetchData();
    }
  };

  const handleGenerateReport = async (patient: any) => {
    setSelectedReportPatient(patient);
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-pharmacy-patient-report', {
        patient_id: patient.id,
        month: reportMonth,
        year: reportYear
      });
      setReportData(data);
    }
  };

  const printReport = () => {
    window.print();
  };

  const filteredItems = items.filter(i => (i.nome_medicamento || '').toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#F8FAFC' }}>
      
      <div style={{ padding: '30px', background: 'white', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <h1 style={{ margin: 0, fontSize: '1.8rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Pill size={28} color="#8B5CF6" /> Farmácia
          </h1>
          <GerarDossieButton setor="FARMACIA" />
        </div>

        <div style={{ display: 'flex', background: '#F1F5F9', padding: '4px', borderRadius: '8px' }}>
          <button onClick={() => setActiveTab('estoque')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'estoque' ? '#8B5CF6' : 'transparent', color: activeTab === 'estoque' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'estoque' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Package size={18} /> Estoque/Balanço
          </button>
          <button onClick={() => setActiveTab('caixinhas')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'caixinhas' ? '#8B5CF6' : 'transparent', color: activeTab === 'caixinhas' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'caixinhas' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ClipboardList size={18} /> Prescrições & Caixinhas
          </button>
          <button onClick={() => setActiveTab('solicitacoes')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'solicitacoes' ? '#8B5CF6' : 'transparent', color: activeTab === 'solicitacoes' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'solicitacoes' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} /> Pedidos Internos
          </button>
          <button onClick={() => setActiveTab('pacientes')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'pacientes' ? '#8B5CF6' : 'transparent', color: activeTab === 'pacientes' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'pacientes' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ClipboardList size={18} /> Pacientes / Custos
          </button>
          <button onClick={() => setActiveTab('receituarios')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'receituarios' ? '#8B5CF6' : 'transparent', color: activeTab === 'receituarios' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'receituarios' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ClipboardList size={18} /> Receituários Especiais
          </button>
          <button onClick={() => setActiveTab('alertas')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'alertas' ? '#8B5CF6' : 'transparent', color: activeTab === 'alertas' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'alertas' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} /> Alertas de Compra
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '30px' }}>
        
        {/* TAB: ESTOQUE */}
        {activeTab === 'estoque' && (
          <div className="card" style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#F1F5F9', padding: '8px 15px', borderRadius: '8px', width: '300px' }}>
                <Search size={18} color="#94A3B8" />
                <input 
                  type="text" 
                  placeholder="Buscar medicamento ou insumo..." 
                  style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%' }}
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
              <button className="btn" onClick={() => setShowNewItemModal(true)} style={{ background: '#10B981', color: 'white', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Plus size={18} /> Adicionar Produto
              </button>
            </div>

              <table className="table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '12px', textAlign: 'left', color: '#64748B' }}>Tipo</th>
                    <th style={{ padding: '12px', textAlign: 'left', color: '#64748B' }}>Nome</th>
                    <th style={{ padding: '12px', textAlign: 'left', color: '#64748B' }}>Concentração</th>
                    <th style={{ padding: '12px', textAlign: 'center', color: '#64748B' }}>Estoque Atual</th>
                    <th style={{ padding: '12px', textAlign: 'left', color: '#64748B' }}>Validade</th>
                    <th style={{ padding: '12px', textAlign: 'right', color: '#64748B' }}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map(item => {
                    const badge = item.status_validade === 'VENCIDO'
                      ? { bg: '#FEE2E2', fg: '#B91C1C', label: `Vencido (${new Date(item.proxima_validade).toLocaleDateString()})` }
                      : item.status_validade === 'ALERTA'
                      ? { bg: '#FFEDD5', fg: '#C2410C', label: `Vence em ${item.dias_para_vencer}d (${new Date(item.proxima_validade).toLocaleDateString()})` }
                      : null;
                    return (
                      <tr key={item.id} style={{ borderBottom: '1px solid #E2E8F0' }}>
                        <td style={{ padding: '12px', color: '#64748B' }}>{item.tipo}</td>
                        <td style={{ padding: '12px', fontWeight: 'bold', color: '#1E293B' }}>{item.nome_medicamento}</td>
                        <td style={{ padding: '12px', color: '#64748B' }}>{item.concentracao}</td>
                        <td style={{ padding: '12px', textAlign: 'center', fontWeight: 'bold', color: '#1E293B' }}>
                          {item.saldo_atual}
                        </td>
                        <td style={{ padding: '12px' }}>
                          {badge ? (
                            <span style={{ background: badge.bg, color: badge.fg, padding: '3px 10px', borderRadius: 12, fontSize: '0.78rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <AlertTriangle size={12} /> {badge.label}
                            </span>
                          ) : (
                            <span style={{ color: '#94A3B8', fontSize: '0.85rem' }}>—</span>
                          )}
                        </td>
                        <td style={{ padding: '12px', textAlign: 'right' }}>
                          <button className="btn btn-outline" onClick={() => handleOpenEntry(item)} style={{ padding: '6px 12px', fontSize: '0.9rem' }}>
                            <Plus size={14} style={{ marginRight: '4px' }}/> Lançar
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
          </div>
        )}

        {/* TAB: CAIXINHAS */}
        {activeTab === 'caixinhas' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0, color: '#1E293B' }}>Prescrições</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#white', border: '1px solid #E2E8F0', padding: '8px 15px', borderRadius: '8px', width: '300px' }}>
                <Search size={18} color="#94A3B8" />
                <input 
                  type="text" 
                  placeholder="Buscar paciente..." 
                  style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%' }}
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {prescriptions
                .filter(p => {
                  const term = searchTerm.toLowerCase();
                  const nameMatch = (p.patient_name || '').toLowerCase().includes(term);
                  const idMatch = String(p.patient_id).padStart(3, '0').includes(term);
                  return nameMatch || idMatch;
                })
                .map(p => (
                <div key={p.patient_id} style={{ background: 'white', padding: '8px 15px', borderRadius: '6px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 0 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                    <strong style={{ fontSize: '1rem', color: '#1E293B', lineHeight: '1.2' }}>{String(p.patient_id).padStart(3, '0')} - {p.patient_name}</strong>
                    <div style={{ fontSize: '0.75rem', color: '#64748B', marginTop: '2px' }}>Última prescrição: {new Date(p.date).toLocaleDateString()}</div>
                  </div>
                  
                  <div style={{ display: 'flex', gap: '5px' }}>
                    <button className="btn btn-outline" onClick={() => handleViewPrescription(p)} style={{ padding: '6px 10px', fontSize: '0.85rem', minWidth: '100px' }}>Visualizar</button>
                    <button className="btn" onClick={() => handleOpenDispense(p)} style={{ background: '#8B5CF6', color: 'white', padding: '6px 10px', fontSize: '0.85rem', minWidth: '100px' }}>Dispensação</button>
                    <button className="btn btn-outline" onClick={() => handlePrintList(p)} style={{ padding: '6px 10px', fontSize: '0.85rem', minWidth: '120px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '5px' }}>
                      <Printer size={14} /> Imprimir
                    </button>
                  </div>
                </div>
              ))}
              {prescriptions.filter(p => {
                  const term = searchTerm.toLowerCase();
                  const nameMatch = (p.patient_name || '').toLowerCase().includes(term);
                  const idMatch = String(p.patient_id).padStart(3, '0').includes(term);
                  return nameMatch || idMatch;
                }).length === 0 && (
                <p style={{ color: '#94A3B8' }}>Nenhum paciente encontrado com essa busca.</p>
              )}
            </div>
          </div>
        )}

        {/* TAB: SOLICITACOES */}
        {activeTab === 'solicitacoes' && (
          <div className="card" style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
            <h3 style={{ marginTop: 0 }}>Pedidos da Enfermagem</h3>
            {requests.length === 0 && <p style={{ color: '#94A3B8' }}>Nenhuma solicitação no momento.</p>}
            {requests.map(r => (
              <div key={r.id} style={{ padding: '15px', border: '1px solid #E2E8F0', borderRadius: '8px', marginBottom: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontWeight: 'bold' }}>Solicitante: {r.requester}</div>
                    <div style={{ fontSize: '0.85rem', color: '#64748B', marginBottom: '10px' }}>{new Date(r.date).toLocaleString()}</div>
                    <div style={{ whiteSpace: 'pre-wrap', background: '#F8FAFC', padding: '10px', borderRadius: '6px' }}>
                      {r.items}
                    </div>
                    {r.notes && <div style={{ marginTop: '10px', color: '#64748B', fontStyle: 'italic' }}>Obs: {r.notes}</div>}
                  </div>
                  
                  {r.status === 'Pendente' ? (
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button className="btn" onClick={() => handleUpdateRequest(r.id, 'Atendido')} style={{ background: '#10B981', color: 'white', display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <CheckCircle size={16} /> Atender
                      </button>
                      <button className="btn" onClick={() => handleUpdateRequest(r.id, 'Recusado')} style={{ background: '#EF4444', color: 'white', display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <XCircle size={16} /> Recusar
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontWeight: 'bold', color: r.status === 'Atendido' ? '#10B981' : '#EF4444' }}>
                      {r.status}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

      {/* TAB: PACIENTES */}
      {activeTab === 'pacientes' && (
        <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: '20px', height: '100%' }}>
          <div className="card" style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', overflowY: 'auto' }}>
            <h3 style={{ marginTop: 0 }}>Pacientes</h3>
            {patients.map(p => (
              <div 
                key={p.id} 
                onClick={() => handleGenerateReport(p)}
                style={{ 
                  padding: '12px', border: '1px solid #E2E8F0', borderRadius: '8px', marginBottom: '10px', 
                  cursor: 'pointer', background: selectedReportPatient?.id === p.id ? '#F1F5F9' : 'white',
                  fontWeight: selectedReportPatient?.id === p.id ? 'bold' : 'normal'
                }}
              >
                {String(p.id).padStart(3, '0')} - {p.name}
              </div>
            ))}
          </div>

          <div className="card print-area" style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', overflowY: 'auto' }}>
            {!selectedReportPatient ? (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', color: '#94A3B8' }}>
                Selecione um paciente para ver o relatório mensal de custos.
              </div>
            ) : (
              <div>
                <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px', alignItems: 'center' }}>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <select className="form-input" value={reportMonth} onChange={e => {setReportMonth(Number(e.target.value)); handleGenerateReport(selectedReportPatient);}}>
                      {['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'].map((m, idx) => <option key={idx+1} value={idx+1}>{m}</option>)}
                    </select>
                    <select className="form-input" value={reportYear} onChange={e => {setReportYear(Number(e.target.value)); handleGenerateReport(selectedReportPatient);}}>
                      {[2024, 2025, 2026].map(y => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                  <button className="btn btn-primary" onClick={printReport}>Imprimir Relatório</button>
                </div>
                
                <div style={{ textAlign: 'center', marginBottom: '30px', borderBottom: '2px solid #E2E8F0', paddingBottom: '20px' }}>
                  <h2 style={{ margin: '0 0 5px 0' }}>Relatório de Consumo Mensal - Farmácia</h2>
                  <div style={{ fontSize: '1.1rem', color: '#64748B' }}>{['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'][reportMonth - 1]} / {reportYear}</div>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <strong>Paciente:</strong> {selectedReportPatient.name} <br/>
                  <strong>Prontuário:</strong> {String(selectedReportPatient.id).padStart(3, '0')}
                </div>

                <table className="table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px' }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                      <th style={{ padding: '12px', textAlign: 'left' }}>Medicamento Prescrito</th>
                      <th style={{ padding: '12px', textAlign: 'center' }}>Qtd. Dispensada</th>
                      <th style={{ padding: '12px', textAlign: 'right' }}>Custo Un. (R$)</th>
                      <th style={{ padding: '12px', textAlign: 'right' }}>Subtotal (R$)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData?.items?.length === 0 && (
                      <tr><td colSpan={4} style={{ padding: '20px', textAlign: 'center', color: '#94A3B8' }}>Nenhuma dispensação neste mês.</td></tr>
                    )}
                    {reportData?.items?.map((it: any, idx: number) => (
                      <tr key={idx} style={{ borderBottom: '1px solid #E2E8F0' }}>
                        <td style={{ padding: '12px' }}>{it.name} {it.dosage}</td>
                        <td style={{ padding: '12px', textAlign: 'center' }}>{it.totalQuantity}</td>
                        <td style={{ padding: '12px', textAlign: 'right' }}>R$ {it.unitPrice.toFixed(2)}</td>
                        <td style={{ padding: '12px', textAlign: 'right', fontWeight: 'bold' }}>R$ {it.subtotal.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                
                <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: '1.2rem' }}>
                  <div style={{ background: '#F8FAFC', padding: '15px 30px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                    <strong>Custo Total no Mês:</strong> <span style={{ color: '#EF4444', marginLeft: '10px' }}>R$ {reportData?.totalCost?.toFixed(2) || '0.00'}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: RECEITUÁRIOS ESPECIAIS (rastreabilidade — origem no Módulo Médico) */}
      {activeTab === 'receituarios' && (
        <div className="card" style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
          <h3 style={{ marginTop: 0, color: '#1E293B' }}>Receituários de Controle Especial</h3>
          <p style={{ color: '#64748B', marginTop: 0, fontSize: '0.85rem' }}>Receitas emitidas pelo Módulo Médico (Portaria ANVISA 344/98).</p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
                {['Data', 'Paciente', 'Tipo', 'Fármacos', 'Prescritor'].map(h => <th key={h} style={{ padding: '12px', fontSize: '0.8rem', color: '#64748B', borderBottom: '1px solid #E2E8F0' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {specialPrescriptions.length === 0 ? (
                <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#94A3B8' }}>Nenhum receituário especial emitido.</td></tr>
              ) : specialPrescriptions.map(rx => {
                let items: any[] = [];
                try { items = JSON.parse(rx.items || '[]'); } catch { /* */ }
                const cor = rx.tipo === 'Azul' ? '#DBEAFE' : rx.tipo === 'Amarela' ? '#FEF9C3' : '#E2E8F0';
                return (
                  <tr key={rx.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '10px 12px', fontSize: '0.85rem', color: '#475569' }}>{rx.created_at}</td>
                    <td style={{ padding: '10px 12px', fontWeight: 600 }}>{rx.patient_name}</td>
                    <td style={{ padding: '10px 12px' }}><span style={{ background: cor, padding: '2px 10px', borderRadius: 12, fontSize: '0.78rem', fontWeight: 600 }}>{rx.tipo}</span></td>
                    <td style={{ padding: '10px 12px', fontSize: '0.85rem', color: '#475569' }}>{items.map(i => i.farmaco).filter(Boolean).join(', ') || '—'}</td>
                    <td style={{ padding: '10px 12px', fontSize: '0.85rem', color: '#475569' }}>{rx.prescriber_name}{rx.prescriber_crm ? ` (CRM ${rx.prescriber_crm})` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: ALERTAS DE COMPRA (demandas COMPRA_CLINICA — acionar Administrativo) */}
      {activeTab === 'alertas' && (
        <div className="card" style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
          <h3 style={{ marginTop: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: 8 }}><AlertTriangle color="#EF4444" size={20} /> Alertas de Compra</h3>
          <p style={{ color: '#64748B', marginTop: 0, fontSize: '0.85rem' }}>Medicamentos prescritos sem estoque, sob responsabilidade da clínica. Acione o Administrativo para compra.</p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
                {['Data', 'Paciente', 'Medicamento', 'Ação'].map(h => <th key={h} style={{ padding: '12px', fontSize: '0.8rem', color: '#64748B', borderBottom: '1px solid #E2E8F0' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {demandasCompra.length === 0 ? (
                <tr><td colSpan={4} style={{ padding: 24, textAlign: 'center', color: '#94A3B8' }}>Nenhum alerta de compra pendente.</td></tr>
              ) : demandasCompra.map(d => (
                <tr key={d.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '10px 12px', fontSize: '0.85rem', color: '#475569' }}>{d.created_at}</td>
                  <td style={{ padding: '10px 12px', fontWeight: 600 }}>{d.patient_name || `#${d.patient_id}`}</td>
                  <td style={{ padding: '10px 12px' }}>{d.medicamento_solicitado}</td>
                  <td style={{ padding: '10px 12px' }}>
                    <button onClick={() => resolverDemanda(d.id)} style={{ background: '#10B981', color: 'white', border: 'none', padding: '5px 12px', borderRadius: 6, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>Marcar resolvido</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL ENTRADA/SAIDA */}
      {showEntryModal && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '400px' }}>
            <h2 style={{ marginTop: 0 }}>Lançamento de Estoque</h2>
            <p style={{ color: '#64748B', marginBottom: '20px' }}><strong>{selectedItem?.nome_medicamento}</strong> (Atual: {selectedItem?.saldo_atual})</p>

            <div className="form-group" style={{ marginBottom: '15px' }}>
              <label className="form-label">Tipo de Movimentação</label>
              <select className="form-input" value={movementForm.type} onChange={e => setMovementForm({...movementForm, type: e.target.value})}>
                <option value="Entrada">Entrada (Adicionar)</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: '15px' }}>
              <label className="form-label">Quantidade</label>
              <input type="number" className="form-input" value={movementForm.quantity} onChange={e => setMovementForm({...movementForm, quantity: e.target.value})} placeholder="Ex: 50" />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '15px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Número do Lote <span style={{color: 'red'}}>*</span></label>
                <input type="text" className="form-input" value={movementForm.lote} onChange={e => setMovementForm({...movementForm, lote: e.target.value})} placeholder="Ex: L12345" />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Validade <span style={{color: 'red'}}>*</span></label>
                <input type="date" className="form-input" value={movementForm.validade} onChange={e => setMovementForm({...movementForm, validade: e.target.value})} />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '20px' }}>
              <label className="form-label">Observações</label>
              <input type="text" className="form-input" value={movementForm.notes} onChange={e => setMovementForm({...movementForm, notes: e.target.value})} placeholder="Nota fiscal, justificativa, etc." />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn-outline" onClick={() => setShowEntryModal(false)}>Cancelar</button>
              <button className="btn btn-primary" onClick={handleSaveMovement}>Salvar Movimentação</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL NOVO ITEM */}
      {showNewItemModal && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '800px', maxHeight: '90vh', overflowY: 'auto' }}>
            <h2 style={{ marginTop: 0 }}>Ficha de Novo Produto</h2>
            <p style={{ color: '#64748B', marginBottom: '20px' }}>Preencha os dados completos do medicamento ou insumo para o catálogo.</p>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '30px' }}>
              {/* COLUNA ESQUERDA: INFOS BÁSICAS */}
              <div>
                <h4 style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '10px', color: '#1E293B', marginBottom: '15px' }}>1. Informações Básicas</h4>
                
                <div className="form-group" style={{ marginBottom: '15px' }}>
                  <label className="form-label">Tipo <span style={{color: 'red'}}>*</span></label>
                  <select className="form-input" value={newItemForm.type} onChange={e => setNewItemForm({...newItemForm, type: e.target.value})}>
                    <option value="Medicamento">Medicamento</option>
                    <option value="Insumo">Insumo</option>
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: '15px' }}>
                  <label className="form-label">Nome Comercial <span style={{color: 'red'}}>*</span></label>
                  <input type="text" className="form-input" value={newItemForm.name} onChange={e => setNewItemForm({...newItemForm, name: e.target.value})} placeholder="Ex: Tylenol, Dipirona, Gaze" />
                </div>

                {newItemForm.type === 'Medicamento' && (
                  <div className="form-group" style={{ marginBottom: '15px' }}>
                    <label className="form-label">Princípio Ativo</label>
                    <input type="text" className="form-input" value={newItemForm.active_principle} onChange={e => setNewItemForm({...newItemForm, active_principle: e.target.value})} placeholder="Ex: Paracetamol" />
                  </div>
                )}

                <div className="form-group" style={{ marginBottom: '15px' }}>
                  <label className="form-label">Laboratório / Fabricante</label>
                  <input type="text" className="form-input" value={newItemForm.manufacturer} onChange={e => setNewItemForm({...newItemForm, manufacturer: e.target.value})} placeholder="Ex: Eurofarma, Cremer" />
                </div>

                <div className="form-group" style={{ marginBottom: '15px' }}>
                  <label className="form-label">Código de Barras</label>
                  <input type="text" className="form-input" value={newItemForm.barcode} onChange={e => setNewItemForm({...newItemForm, barcode: e.target.value})} placeholder="Ex: 7891234567890" />
                </div>

                </div>

              {/* COLUNA DIREITA: APRESENTAÇÃO E LOTE */}
              <div>
                <h4 style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '10px', color: '#1E293B', marginBottom: '15px' }}>2. Apresentação e Controle</h4>
                
                <div className="form-group" style={{ marginBottom: '15px' }}>
                  <label className="form-label">Concentração / Medida <span style={{color: 'red'}}>*</span></label>
                  <input type="text" className="form-input" value={newItemForm.unit} onChange={e => setNewItemForm({...newItemForm, unit: e.target.value})} placeholder="Ex: 500mg, 10ml, 1 Rolo" />
                </div>

                {newItemForm.type === 'Medicamento' && (
                  <>
                    <div className="form-group" style={{ marginBottom: '15px' }}>
                      <label className="form-label">Forma Farmacêutica</label>
                      <input type="text" className="form-input" value={newItemForm.pharmaceutical_form} onChange={e => setNewItemForm({...newItemForm, pharmaceutical_form: e.target.value})} placeholder="Ex: Comprimido, Ampola, Xarope" />
                    </div>

                    <div className="form-group" style={{ marginBottom: '15px' }}>
                      <label className="form-label">Via de Administração</label>
                      <select className="form-input" value={newItemForm.administration_route} onChange={e => setNewItemForm({...newItemForm, administration_route: e.target.value})}>
                        <option value="">Selecione...</option>
                        <option value="Oral">Oral (VO)</option>
                        <option value="Intravenosa">Intravenosa (IV)</option>
                        <option value="Intramuscular">Intramuscular (IM)</option>
                        <option value="Subcutânea">Subcutânea (SC)</option>
                        <option value="Tópica">Tópica</option>
                        <option value="Outra">Outra</option>
                      </select>
                    </div>
                  </>
                )}

                <div style={{ background: '#F8FAFC', padding: '15px', borderRadius: '8px', marginTop: '20px' }}>
                  <h5 style={{ margin: '0 0 10px 0', color: '#475569' }}>Lote Inicial (Opcional)</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label">Número do Lote</label>
                      <input type="text" className="form-input" value={newItemForm.batch} onChange={e => setNewItemForm({...newItemForm, batch: e.target.value})} placeholder="Ex: L12345" />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label">Validade</label>
                      <input type="date" className="form-input" value={newItemForm.expiration_date} onChange={e => setNewItemForm({...newItemForm, expiration_date: e.target.value})} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
                      <label className="form-label">Quantidade deste Lote</label>
                      <input type="number" className="form-input" value={newItemForm.quantidade_inicial} onChange={e => setNewItemForm({...newItemForm, quantidade_inicial: e.target.value})} placeholder="Ex: 100" />
                      <div style={{ fontSize: '0.75rem', color: '#94A3B8', marginTop: '4px' }}>Só entra no saldo se Lote, Validade e Quantidade forem preenchidos juntos.</div>
                    </div>
                  </div>
                </div>

                <div className="form-group" style={{ marginTop: '20px' }}>
                  <label className="form-label">Custo Unitário (R$)</label>
                  <input type="number" step="0.01" className="form-input" value={newItemForm.price} onChange={e => setNewItemForm({...newItemForm, price: e.target.value})} placeholder="Ex: 0.07" />
                  <div style={{ fontSize: '0.8rem', color: '#64748B', marginTop: '5px' }}>Usado apenas nos relatórios de faturamento mensal por paciente.</div>
                </div>

                <div className="form-group" style={{ marginTop: '15px' }}>
                  <label className="form-label">Quantidade Mínima <span style={{color: '#EF4444'}}>*</span></label>
                  <input type="number" className="form-input" value={newItemForm.min_stock} onChange={e => setNewItemForm({...newItemForm, min_stock: e.target.value})} placeholder="Ex: 10" />
                  <div style={{ fontSize: '0.8rem', color: '#64748B', marginTop: '5px' }}>O sistema alertará quando o estoque atingir este nível.</div>
                </div>

              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '15px', marginTop: '30px', borderTop: '1px solid #E2E8F0', paddingTop: '20px' }}>
              <button className="btn btn-outline" onClick={() => setShowNewItemModal(false)} style={{ padding: '10px 20px' }}>Cancelar</button>
              <button className="btn btn-primary" onClick={handleSaveNewItem} style={{ background: '#10B981', padding: '10px 20px', border: 'none', color: 'white', borderRadius: '6px' }}>Salvar Ficha Técnica</button>
            </div>
          </div>
        </div>
      )}

      {/* PRINT LAYER FOR PRESCRIPTION LIST */}
      <div style={{ display: printPrescriptionData ? 'block' : 'none' }}>
        {printPrescriptionData && (
          <div className="print-only" style={{ position: 'absolute', top: 0, left: 0, right: 0, background: 'white', padding: '40px', zIndex: 9999 }}>
            <div style={{ textAlign: 'center', marginBottom: '30px', borderBottom: '2px solid #E2E8F0', paddingBottom: '20px' }}>
              <h2 style={{ margin: '0 0 5px 0' }}>Lista de Medicações em Uso</h2>
              <p style={{ margin: 0, color: '#64748B' }}>Gerado em: {new Date().toLocaleString()}</p>
            </div>
            
            <div style={{ marginBottom: '30px' }}>
              <p><strong>Paciente:</strong> {String(printPrescriptionData.patient_id).padStart(3, '0')} - {printPrescriptionData.patient_name}</p>
              <p><strong>Última Prescrição:</strong> {new Date(printPrescriptionData.date).toLocaleDateString()}</p>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  <th style={{ padding: '12px', textAlign: 'left', borderBottom: '2px solid #E2E8F0' }}>Medicação</th>
                  <th style={{ padding: '12px', textAlign: 'left', borderBottom: '2px solid #E2E8F0' }}>Posologia</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  let meds = [];
                  try { meds = JSON.parse(printPrescriptionData.prescription); } catch(e) {}
                  return meds.map((m: any, idx: number) => {
                    if (!m.medicine) return null;
                    const freq = m.frequency || `${m.m || '0'} - ${m.t || '0'} - ${m.n || '0'}`;
                    return (
                      <tr key={idx} style={{ borderBottom: '1px solid #E2E8F0' }}>
                        <td style={{ padding: '12px' }}>{m.medicine} {m.dosage ? m.dosage : ''}</td>
                        <td style={{ padding: '12px' }}>{freq}</td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL VISUALIZAR PRESCRIÇÃO */}
      {showViewModal && viewPatientData && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '800px', maxHeight: '80vh', overflowY: 'auto' }}>
            <h2 style={{ marginTop: 0, borderBottom: '2px solid #E2E8F0', paddingBottom: '10px' }}>Prescrição Médica</h2>
            <div style={{ marginBottom: '20px' }}>
              <p><strong>Paciente:</strong> {String(viewPatientData.patient_id).padStart(3, '0')} - {viewPatientData.patient_name}</p>
              <p><strong>Data da Prescrição:</strong> {new Date(viewPatientData.date).toLocaleString()}</p>
              <p><strong>Prescrito por:</strong> Médico Responsável</p>
            </div>
            
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '20px' }}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  <th style={{ padding: '12px', textAlign: 'left', borderBottom: '2px solid #E2E8F0' }}>Medicação</th>
                  <th style={{ padding: '12px', textAlign: 'left', borderBottom: '2px solid #E2E8F0' }}>Posologia</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  let meds = [];
                  try { meds = JSON.parse(viewPatientData.prescription); } catch(e) {}
                  return meds.map((m: any, idx: number) => {
                    if (!m.medicine) return null;
                    const freq = m.frequency || `${m.m || '0'} - ${m.t || '0'} - ${m.n || '0'}`;
                    return (
                      <tr key={idx} style={{ borderBottom: '1px solid #E2E8F0' }}>
                        <td style={{ padding: '12px' }}>{m.medicine} {m.dosage ? m.dosage : ''}</td>
                        <td style={{ padding: '12px' }}>{freq}</td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '30px' }}>
              <button className="btn btn-outline" onClick={() => setShowViewModal(false)}>Fechar</button>
            </div>
          </div>
        </div>
      )}

      </div>
      {/* MODAL CAIXINHAS */}
      {showDispenseModal && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '600px', maxHeight: '80vh', overflowY: 'auto' }}>
            <h2 style={{ marginTop: 0 }}>Montar Caixinha</h2>
            <p style={{ color: '#64748B', marginBottom: '20px' }}>Paciente: <strong>{selectedPatient?.patient_name}</strong></p>
            
            <div style={{ background: '#F8FAFC', padding: '15px', borderRadius: '8px', marginBottom: '20px' }}>
              <h4 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>Itens Prescritos:</h4>
              {dispenseForm.map((item, idx) => (
                <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '15px', marginBottom: '15px', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>
                  <div style={{ flex: 2, fontWeight: 'bold', color: '#1E293B' }}>
                    {item.name} {item.dosage}
                  </div>
                  <div style={{ flex: 1, textAlign: 'center', color: '#64748B', fontWeight: 500 }}>
                    {item.frequency}
                  </div>
                  <div style={{ flex: 1 }}>
                    <input 
                      type="number" 
                      className="form-input" 
                      placeholder="Qtd Total" 
                      value={item.quantity_dispensed}
                      onChange={e => {
                        const newF = [...dispenseForm];
                        newF[idx].quantity_dispensed = e.target.value;
                        setDispenseForm(newF);
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn-outline" onClick={() => setShowDispenseModal(false)}>Cancelar</button>
              <button className="btn" onClick={handleSaveDispensation} style={{ background: '#8B5CF6', color: 'white' }}>Dispensar para Enfermagem</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default Farmacia;
