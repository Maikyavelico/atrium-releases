import React, { useState, useEffect } from 'react';
import { Calendar, CheckCircle, AlertTriangle } from 'lucide-react';
import { useToast } from './ToastContext';

const getIpc = () => {
  if (typeof window !== 'undefined' && (window as any).require) {
    return (window as any).require('electron').ipcRenderer;
  }
  return null;
};

interface MatriciamentoAlertProps {
  sector: string;
}

export const MatriciamentoAlert: React.FC<MatriciamentoAlertProps> = ({ sector }) => {
  const { addToast } = useToast();
  const [meeting, setMeeting] = useState<any>(null);
  const [hasSubmitted, setHasSubmitted] = useState<boolean>(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    const ipc = getIpc();
    if (!ipc) return;

    try {
      const nextMeeting = await ipc.invoke('get-next-matriciamento-meeting');
      if (nextMeeting) {
        setMeeting(nextMeeting);
        const submissions = await ipc.invoke('get-matriciamento-submissions', { meeting_id: nextMeeting.id });
        const submitted = submissions.some((s: any) => s.sector === sector);
        setHasSubmitted(submitted);
      } else {
        setMeeting(null);
        setHasSubmitted(false);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSubmit = async () => {
    if (!meeting) return;
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('submit-matriciamento-sector', { meeting_id: meeting.id, sector });
        setHasSubmitted(true);
        addToast('Relatórios enviados para o Matriciamento com sucesso!', 'success');
      } catch (e) {
        console.error(e);
        addToast('Erro ao enviar dados para o Matriciamento', 'error');
      }
    }
  };

  if (!meeting) return null;

  if (hasSubmitted) {
    return null; // O aviso de confirmação não deve ficar na tela, conforme solicitado
  }

  return (
    <div style={{ background: '#FEF9C3', border: '1px solid #FEF08A', padding: '15px 20px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#854D0E' }}>
        <AlertTriangle size={20} />
        <strong>Aviso de Matriciamento:</strong>
        <span>Reunião agendada para {new Date(meeting.date).toLocaleDateString('pt-BR')} ({meeting.month}/{meeting.year}). Atualize os dados do seu setor e confirme o envio.</span>
      </div>
      <button 
        onClick={handleSubmit} 
        style={{ background: '#CA8A04', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}
      >
        <Calendar size={18} /> Enviar Matriciamento
      </button>
    </div>
  );
};
