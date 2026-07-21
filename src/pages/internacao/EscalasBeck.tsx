import React, { useState } from 'react';
import { ChevronLeft, Save, CheckCircle } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { getIpc } from '../../utils/ipc';

// --- DATA ---

const BHS_QUESTIONS = [
  { id: 1, text: "Penso no futuro com esperança e entusiasmo." },
  { id: 2, text: "Seria melhor desistir, porque nada há que eu possa fazer para tornar as coisas melhores para mim." },
  { id: 3, text: "Quando as coisas vão mal, me ajuda saber que elas não podem continuar assim para sempre." },
  { id: 4, text: "Não consigo imaginar que espécie de vida será a minha em dez anos." },
  { id: 5, text: "Tenho tempo suficiente para realizar as coisas que quero fazer." },
  { id: 6, text: "No futuro, eu espero ter sucesso no que mais me interessa." },
  { id: 7, text: "Meu futuro me parece negro." },
  { id: 8, text: "Acontece que tenho uma sorte especial e espero conseguir mais coisas boas da vida do que uma pessoa comum." },
  { id: 9, text: "Simplesmente não consigo aproveitar as oportunidades e não há razão para que consiga, no futuro." },
  { id: 10, text: "Minhas experiências passadas me prepararam bem para o futuro." },
  { id: 11, text: "Tudo o que posso ver à minha frente é mais desprazer do que prazer." },
  { id: 12, text: "Não espero conseguir o que realmente quero." },
  { id: 13, text: "Quando penso no futuro, espero ser mais feliz do que sou agora." },
  { id: 14, text: "As coisas simplesmente não se resolvem da maneira que eu quero." },
  { id: 15, text: "Tenho uma grande fé no futuro." },
  { id: 16, text: "Nunca consigo o que quero. Assim, é tolice querer qualquer coisa." },
  { id: 17, text: "É pouco provável que eu vá obter qualquer satisfação real, no futuro." },
  { id: 18, text: "O futuro me parece vago e incerto." },
  { id: 19, text: "Posso esperar mais tempos bons do que maus." },
  { id: 20, text: "Não adianta tentar realmente obter algo que quero, porque provavelmente não vou conseguir." }
];

const BAI_QUESTIONS = [
  "Dormência ou formigamento.", "Sensação de calor.", "Tremores nas pernas.", "Incapaz de relaxar.", 
  "Medo que aconteça o pior.", "Atordoado ou tonto.", "Palpitação ou aceleração do coração.", "Sem equilíbrio.", 
  "Aterrorizado.", "Nervoso.", "Sensação de sufocação.", "Tremores nas mãos.", "Trêmulo.", 
  "Medo de perder o controle.", "Dificuldade de respirar.", "Medo de morrer.", "Assustado.", 
  "Indigestão ou desconforto no abdômen.", "Sensação de desmaio.", "Rosto afogueado.", "Suor (não devido ao calor)."
];

const BDI_QUESTIONS = [
  [ "0 - Não me sinto triste.", "1 - Eu me sinto triste.", "2 - Estou sempre triste e não consigo sair disto.", "3 - Estou tão triste ou infeliz que não consigo suportar." ],
  [ "0 - Não estou especialmente desanimado quanto ao futuro.", "1 - Eu me sinto desanimado quanto ao futuro.", "2 - Acho que nada tenho a esperar.", "3 - Acho o futuro sem esperança e tenho a impressão de que as coisas não podem melhorar." ],
  [ "0 - Não me sinto um fracasso.", "1 - Acho que fracassei mais do que uma pessoa comum.", "2 - Quando olho para trás, na minha vida, tudo o que posso ver é um monte de fracassos.", "3 - Acho que, como pessoa, sou um completo fracasso." ],
  [ "0 - Tenho tanto prazer em tudo como antes.", "1 - Não sinto mais prazer nas coisas como antes.", "2 - Não encontro um prazer real em mais nada.", "3 - Estou insatisfeito ou aborrecido com tudo." ],
  [ "0 - Não me sinto especialmente culpado.", "1 - Eu me sinto culpado grande parte do tempo.", "2 - Eu me sinto culpado na maior parte do tempo.", "3 - Eu me sinto sempre culpado." ],
  [ "0 - Não acho que esteja sendo punido.", "1 - Acho que posso ser punido.", "2 - Creio que vou ser punido.", "3 - Acho que estou sendo punido." ],
  [ "0 - Não me sinto decepcionado comigo mesmo.", "1 - Estou decepcionado comigo mesmo.", "2 - Estou enojado de mim.", "3 - Eu me odeio." ],
  [ "0 - Não me sinto de qualquer modo pior que os outros.", "1 - Sou crítico em relação a mim por minhas fraquezas ou erros.", "2 - Eu me culpo sempre por minhas falhas.", "3 - Eu me culpo por tudo de mal que acontece." ],
  [ "0 - Não tenho quaisquer idéias de me matar.", "1 - Tenho idéias de me matar, mas não as executaria.", "2 - Gostaria de me matar.", "3 - Eu me mataria se tivesse oportunidade." ],
  [ "0 - Não choro mais que o habitual.", "1 - Choro mais agora do que costumava.", "2 - Agora, choro o tempo todo.", "3 - Costumava ser capaz de chorar, mas agora não consigo, mesmo que o queira." ],
  [ "0 - Não sou mais irritado agora do que já fui.", "1 - Fico aborrecido ou irritado mais facilmente do que costumava.", "2 - Agora, eu me sinto irritado o tempo todo.", "3 - Não me irrito mais com coisas que costumavam me irritar." ],
  [ "0 - Não perdi o interesse pelas outras pessoas.", "1 - Estou menos interessado pelas outras pessoas do que costumava estar.", "2 - Perdi a maior parte do meu interesse pelas outras pessoas.", "3 - Perdi todo o interesse pelas outras pessoas." ],
  [ "0 - Tomo decisões tão bem quanto antes.", "1 - Adio as tomadas de decisões mais do que costumava.", "2 - Tenho mais dificuldades de tomar decisões do que antes.", "3 - Absolutamente não consigo mais tomar decisões." ],
  [ "0 - Não acho que de qualquer modo pareço pior do que antes.", "1 - Estou preocupado em estar parecendo velho ou sem atrativo.", "2 - Acho que há mudanças permanentes na minha aparência, que me fazem parecer sem atrativo.", "3 - Acredito que pareço feio." ],
  [ "0 - Posso trabalhar tão bem quanto antes.", "1 - É preciso algum esforço extra para fazer alguma coisa.", "2 - Tenho que me esforçar muito para fazer alguma coisa.", "3 - Não consigo mais fazer qualquer trabalho." ],
  [ "0 - Consigo dormir tão bem como o habitual.", "1 - Não durmo tão bem como costumava.", "2 - Acordo 1 a 2 horas mais cedo do que habitualmente e acho difícil voltar a dormir.", "3 - Acordo várias horas mais cedo do que costumava e não consigo voltar a dormir." ],
  [ "0 - Não fico mais cansado do que o habitual.", "1 - Fico cansado mais facilmente do que costumava.", "2 - Fico cansado em fazer qualquer coisa.", "3 - Estou cansado demais para fazer qualquer coisa." ],
  [ "0 - O meu apetite não está pior do que o habitual.", "1 - Meu apetite não é tão bom como costumava ser.", "2 - Meu apetite é muito pior agora.", "3 - Absolutamente não tenho mais apetite." ],
  [ "0 - Não tenho perdido muito peso se é que perdi algum recentemente.", "1 - Perdi mais do que 2 quilos e meio.", "2 - Perdi mais do que 5 quilos.", "3 - Perdi mais do que 7 quilos." ],
  [ "0 - Não estou mais preocupado com a minha saúde do que o habitual.", "1 - Estou preocupado com problemas físicos, tais como dores, indisposição do estômago ou constipação.", "2 - Estou muito preocupado com problemas físicos e é difícil pensar em outra coisa.", "3 - Estou tão preocupado com meus problemas físicos que não consigo pensar em qualquer outra coisa." ],
  [ "0 - Não notei qualquer mudança recente no meu interesse por sexo.", "1 - Estou menos interessado por sexo do que costumava.", "2 - Estou muito menos interessado por sexo agora.", "3 - Perdi completamente o interesse por sexo." ]
];

interface EscalasProps {
  patient: any;
  onClose: () => void;
  onSaveComplete: () => void;
  scaleType: 'BDI' | 'BAI' | 'BHS';
}

export const EscalaForm = ({ patient, onClose, onSaveComplete, scaleType }: EscalasProps) => {
  const { addToast } = useToast();
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  // Lógica de Pontuação e Classificação
  const calculateResult = () => {
    let score = 0;
    let classification = '';

    if (scaleType === 'BDI' || scaleType === 'BAI') {
      Object.values(answers).forEach(val => score += val);
      
      if (scaleType === 'BDI') {
        if (score <= 13) classification = 'Mínima';
        else if (score <= 19) classification = 'Leve';
        else if (score <= 28) classification = 'Moderada';
        else classification = 'Grave';
      } else {
        if (score <= 7) classification = 'Mínima';
        else if (score <= 15) classification = 'Leve';
        else if (score <= 25) classification = 'Moderada';
        else classification = 'Grave';
      }
    } else if (scaleType === 'BHS') {
      const keysFalse = [1, 3, 5, 6, 8, 10, 13, 15, 19];
      const keysTrue = [2, 4, 7, 9, 11, 12, 14, 16, 17, 18, 20];
      
      Object.entries(answers).forEach(([key, val]) => {
        const qId = parseInt(key) + 1; // 1-indexed for logic
        if (val === 1 && keysTrue.includes(qId)) score += 1;
        if (val === 0 && keysFalse.includes(qId)) score += 1;
      });

      if (score <= 3) classification = 'Mínima';
      else if (score <= 8) classification = 'Leve';
      else if (score <= 14) classification = 'Moderada';
      else classification = 'Grave (Alto Risco)';
    }

    return { score, classification };
  };

  const isComplete = () => {
    const total = scaleType === 'BHS' ? 20 : 21;
    return Object.keys(answers).length === total;
  };

  const handleSave = async () => {
    if (!isComplete()) {
      setShowErrors(true);
      addToast('Por favor, responda todas as questões antes de salvar.', 'error');
      return;
    }

    const { score, classification } = calculateResult();
    const finalScoreStr = `${score} pontos - Classificação: ${classification}`;
    
    setIsSaving(true);
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('save-psychology-scale', {
          patient_id: patient.id,
          date: new Date().toISOString().split('T')[0],
          scale_type: scaleType,
          score: finalScoreStr,
          details_json: JSON.stringify(answers),
          author: "PSICO Maria Silva" // Mock current user
        });
        
        addToast(`Escala ${scaleType} salva com sucesso!`, 'success');
        onSaveComplete();
      } catch (err) {
        console.error(err);
        addToast('Erro ao salvar a escala.', 'error');
      }
    }
    setIsSaving(false);
  };

  const totalQuestions = scaleType === 'BHS' ? 20 : 21;

  return (
    <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '15px', marginBottom: '25px', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px' }}>
        <button onClick={onClose} className="btn btn-outline" style={{ padding: '6px' }}><ChevronLeft size={20} /></button>
        <div>
          <h2 style={{ margin: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
            Aplicação de Escala: {scaleType}
          </h2>
          <p style={{ margin: '5px 0 0 0', color: '#64748B', fontSize: '0.9rem' }}>
            {scaleType === 'BDI' && 'Inventário de Depressão de Beck - Avalie a intensidade dos sintomas na última semana.'}
            {scaleType === 'BAI' && 'Inventário de Ansiedade de Beck - Avalie o quanto foi incomodado pelos sintomas na última semana.'}
            {scaleType === 'BHS' && 'Escala de Desesperança de Beck - Avalie as afirmações sobre atitudes quanto ao futuro.'}
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F1F5F9', padding: '15px', borderRadius: '8px', marginBottom: '25px' }}>
        <div>
          <strong style={{ color: '#1E293B' }}>Progresso:</strong> {Object.keys(answers).length} de {totalQuestions} respondidas
        </div>
        {isComplete() && (
          <div style={{ color: '#10B981', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <CheckCircle size={18} /> Respostas Completas
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', marginBottom: '30px' }}>
        
        {/* BAI (Ansiedade) */}
        {scaleType === 'BAI' && BAI_QUESTIONS.map((q, idx) => (
          <div key={idx} style={{ background: '#F8FAFC', padding: '15px', borderRadius: '8px', border: `1px solid ${showErrors && answers[idx] === undefined ? '#EF4444' : '#E2E8F0'}`, transition: 'border-color 0.2s' }}>
            <p style={{ margin: '0 0 10px 0', fontWeight: 'bold', color: '#1E293B' }}>{idx + 1}. {q}</p>
            <div style={{ display: 'flex', gap: '10px' }}>
              {['Absolutamente não (0)', 'Levemente (1)', 'Moderadamente (2)', 'Gravemente (3)'].map((opt, v) => (
                <label key={v} style={{ flex: 1, padding: '10px', background: answers[idx] === v ? '#E0E7FF' : 'white', border: `1px solid ${answers[idx] === v ? '#6366F1' : '#CBD5E1'}`, borderRadius: '6px', cursor: 'pointer', textAlign: 'center', fontSize: '0.85rem' }}>
                  <input type="radio" name={`bai-${idx}`} checked={answers[idx] === v} onChange={() => setAnswers(prev => ({ ...prev, [idx]: v }))} style={{ display: 'none' }} />
                  {opt}
                </label>
              ))}
            </div>
          </div>
        ))}

        {/* BHS (Desesperança) */}
        {scaleType === 'BHS' && BHS_QUESTIONS.map((q, idx) => (
          <div key={idx} style={{ background: '#F8FAFC', padding: '15px', borderRadius: '8px', border: `1px solid ${showErrors && answers[idx] === undefined ? '#EF4444' : '#E2E8F0'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'border-color 0.2s' }}>
            <p style={{ margin: 0, fontWeight: 'bold', color: '#1E293B', flex: 1 }}>{q.id}. {q.text}</p>
            <div style={{ display: 'flex', gap: '10px', width: '200px' }}>
              <label style={{ flex: 1, padding: '10px', background: answers[idx] === 1 ? '#E0E7FF' : 'white', border: `1px solid ${answers[idx] === 1 ? '#6366F1' : '#CBD5E1'}`, borderRadius: '6px', cursor: 'pointer', textAlign: 'center' }}>
                <input type="radio" name={`bhs-${idx}`} checked={answers[idx] === 1} onChange={() => setAnswers(prev => ({ ...prev, [idx]: 1 }))} style={{ display: 'none' }} />
                Certo
              </label>
              <label style={{ flex: 1, padding: '10px', background: answers[idx] === 0 ? '#FEE2E2' : 'white', border: `1px solid ${answers[idx] === 0 ? '#EF4444' : '#CBD5E1'}`, borderRadius: '6px', cursor: 'pointer', textAlign: 'center' }}>
                <input type="radio" name={`bhs-${idx}`} checked={answers[idx] === 0} onChange={() => setAnswers(prev => ({ ...prev, [idx]: 0 }))} style={{ display: 'none' }} />
                Errado
              </label>
            </div>
          </div>
        ))}

        {/* BDI (Depressão) */}
        {scaleType === 'BDI' && BDI_QUESTIONS.map((options, idx) => (
          <div key={idx} style={{ background: '#F8FAFC', padding: '15px', borderRadius: '8px', border: `1px solid ${showErrors && answers[idx] === undefined ? '#EF4444' : '#E2E8F0'}`, transition: 'border-color 0.2s' }}>
            <p style={{ margin: '0 0 10px 0', fontWeight: 'bold', color: '#64748B' }}>Grupo {idx + 1}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {options.map((opt, v) => (
                <label key={v} style={{ padding: '12px', background: answers[idx] === v ? '#E0E7FF' : 'white', border: `1px solid ${answers[idx] === v ? '#6366F1' : '#CBD5E1'}`, borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <input type="radio" name={`bdi-${idx}`} checked={answers[idx] === v} onChange={() => setAnswers(prev => ({ ...prev, [idx]: v }))} style={{ accentColor: '#6366F1', width: '18px', height: '18px' }} />
                  <span style={{ color: answers[idx] === v ? '#1E293B' : '#475569', fontWeight: answers[idx] === v ? 'bold' : 'normal' }}>{opt}</span>
                </label>
              ))}
            </div>
          </div>
        ))}

      </div>

      <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ color: '#64748B', fontSize: '0.9rem' }}>
          {isComplete() ? (
            <span>Pronto para calcular! A pontuação de {calculateResult().score} indica classificação: <strong>{calculateResult().classification}</strong>.</span>
          ) : (
            <span>Preencha todas as questões para ver o resultado.</span>
          )}
        </div>
        <button className="btn btn-primary" onClick={handleSave} disabled={isSaving || !isComplete()} style={{ background: '#8B5CF6', borderColor: '#8B5CF6', display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '12px 24px', fontSize: '1.1rem' }}>
          <Save size={20} /> Salvar Resultado no Prontuário
        </button>
      </div>

    </div>
  );
};
