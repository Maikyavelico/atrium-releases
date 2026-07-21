import React, { useState, useEffect } from 'react';
import { Folder, FolderOpen, Calendar, ChevronDown, ChevronRight, FileText, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const getIpc = () => {
  if (typeof window !== 'undefined' && (window as any).require) {
    return (window as any).require('electron').ipcRenderer;
  }
  return null;
};

export const MatriciamentoArchive: React.FC = () => {
  const [meetings, setMeetings] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [expandedYears, setExpandedYears] = useState<string[]>([]);
  const [expandedMonths, setExpandedMonths] = useState<string[]>([]);
  
  const [selectedMeeting, setSelectedMeeting] = useState<any>(null);
  const [decisions, setDecisions] = useState<any[]>([]);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const ms = await ipc.invoke('get-matriciamento-meetings');
      // Apenas os finalizados (arquivados)
      setMeetings(ms.filter((m: any) => m.status === 'Finalizado') || []);
      
      const ps = await ipc.invoke('get-all-patients');
      setPatients(ps || []);
    } catch (e) {
      console.error(e);
    }
  };

  const toggleYear = (year: string) => {
    setExpandedYears(prev => prev.includes(year) ? prev.filter(y => y !== year) : [...prev, year]);
  };

  const toggleMonth = (monthKey: string) => {
    setExpandedMonths(prev => prev.includes(monthKey) ? prev.filter(m => m !== monthKey) : [...prev, monthKey]);
  };

  const openMeeting = async (meeting: any) => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const decs = await ipc.invoke('get-matriciamento-decisions', { meeting_id: meeting.id });
      setDecisions(decs || []);
      setSelectedMeeting(meeting);
    } catch (e) {
      console.error(e);
    }
  };

  const closeMeeting = () => {
    setSelectedMeeting(null);
    setDecisions([]);
  };

  // Group by year and month
  const archiveData: Record<string, Record<string, any[]>> = {};
  meetings.forEach(m => {
    if (!archiveData[m.year]) archiveData[m.year] = {};
    if (!archiveData[m.year][m.month]) archiveData[m.year][m.month] = [];
    archiveData[m.year][m.month].push(m);
  });

  const getPatientName = (id: number) => {
    const p = patients.find(pat => pat.id === id);
    return p ? p.name : `Paciente #${id}`;
  };

  if (meetings.length === 0) return null;

  return (
    <div style={{ marginTop: '30px', background: 'white', borderRadius: '12px', border: '1px solid #E2E8F0', padding: '20px' }}>
      <h3 style={{ margin: '0 0 20px 0', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <Folder size={20} color="#0EA5E9" />
        Arquivos de Matriciamento
      </h3>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {Object.keys(archiveData).sort((a, b) => Number(b) - Number(a)).map(year => (
          <div key={year} style={{ border: '1px solid #E2E8F0', borderRadius: '8px', overflow: 'hidden' }}>
            <div 
              style={{ padding: '12px 16px', background: '#F8FAFC', display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 'bold', color: '#334155' }}
              onClick={() => toggleYear(year)}
            >
              {expandedYears.includes(year) ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              <FolderOpen size={18} color={expandedYears.includes(year) ? '#0EA5E9' : '#94A3B8'} />
              {year}
            </div>
            
            <AnimatePresence>
              {expandedYears.includes(year) && (
                <motion.div 
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  style={{ overflow: 'hidden' }}
                >
                  <div style={{ padding: '10px 0 10px 30px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {Object.keys(archiveData[year]).sort().map(month => {
                      const monthKey = `${year}-${month}`;
                      return (
                        <div key={monthKey}>
                          <div 
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', color: '#475569', padding: '5px 0' }}
                            onClick={() => toggleMonth(monthKey)}
                          >
                            {expandedMonths.includes(monthKey) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            <Calendar size={16} />
                            {month}
                          </div>
                          
                          <AnimatePresence>
                            {expandedMonths.includes(monthKey) && (
                              <motion.div 
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                style={{ overflow: 'hidden', paddingLeft: '24px' }}
                              >
                                {archiveData[year][month].map(meeting => (
                                  <div 
                                    key={meeting.id} 
                                    onClick={() => openMeeting(meeting)}
                                    style={{ 
                                      display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', 
                                      marginTop: '5px', background: '#F1F5F9', borderRadius: '6px', cursor: 'pointer',
                                      fontSize: '0.9rem', color: '#0F172A'
                                    }}
                                  >
                                    <FileText size={14} color="#0EA5E9" />
                                    Matriciamento do dia {new Date(meeting.date).toLocaleDateString('pt-BR')}
                                  </div>
                                ))}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>

      {/* Modal for viewing the archived Matriciamento */}
      {selectedMeeting && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '30px' }}>
          <motion.div
            className="scale-in-modal"
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            style={{ background: 'white', width: '800px', maxWidth: '100%', maxHeight: '90vh', borderRadius: '12px', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}
          >
            <div style={{ padding: '20px 30px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', borderRadius: '12px 12px 0 0' }}>
              <div>
                <h3 style={{ margin: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <FileText size={20} color="#0EA5E9"/> 
                  Matriciamento: {new Date(selectedMeeting.date).toLocaleDateString('pt-BR')}
                </h3>
                <span style={{ fontSize: '0.85rem', color: '#64748B', marginTop: '5px', display: 'block' }}>
                  Arquivado - Somente Leitura
                </span>
              </div>
              <button onClick={closeMeeting} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                <X size={24} />
              </button>
            </div>
            
            <div style={{ padding: '30px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {decisions.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#94A3B8', padding: '40px' }}>
                  Nenhuma decisão registrada neste matriciamento.
                </div>
              ) : (
                decisions.map(dec => (
                  <div key={dec.id} style={{ border: '1px solid #E2E8F0', borderRadius: '8px', padding: '20px', background: '#F8FAFC' }}>
                    <h4 style={{ margin: '0 0 10px 0', color: '#0F172A', fontSize: '1.1rem' }}>
                      {getPatientName(dec.patient_id)}
                    </h4>
                    <div style={{ color: '#334155', whiteSpace: 'pre-wrap', lineHeight: '1.5' }}>
                      {dec.decision_text}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};
