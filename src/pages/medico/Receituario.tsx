// Receituário de Controle Especial (ANVISA — Portaria 344/98).
// Blocos: Tipo · Paciente (auto) · Prescrição · Comprador · Prescritor.
// Ao salvar: grava (prontuário + tabela lida pela Farmácia) e imprime o espelho.
import { useEffect, useState } from 'react';
import { Stethoscope, Plus, Trash2, Printer, X } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';

type Item = { farmaco: string; concentracao: string; forma: string; quantidade: string; quantidade_extenso: string; posologia: string; solicitar_familia: boolean };
const emptyItem = (): Item => ({ farmaco: '', concentracao: '', forma: '', quantidade: '', quantidade_extenso: '', posologia: '', solicitar_familia: false });

const TIPOS = [
  { v: 'Simples', label: 'Simples — Branca Comum (sem comprador)', color: '#FFFFFF' },
  { v: 'Branca', label: 'Branca — Receita de Controle Especial', color: '#E2E8F0' },
  { v: 'Azul', label: 'Azul — Notificação de Receita B', color: '#DBEAFE' },
  { v: 'Amarela', label: 'Amarela — Notificação de Receita A', color: '#FEF9C3' },
];

const patientAddress = (p: any) =>
  [p?.patient_street, p?.patient_number, p?.patient_neighborhood, p?.patient_city && `${p.patient_city}/${p.patient_state || ''}`]
    .filter(Boolean).join(', ');

const esc = (v: any) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);

export function Receituario({ patient, onClose, onSaved }: { patient: any; onClose: () => void; onSaved?: () => void }) {
  const { addToast } = useToast();
  const [tipo, setTipo] = useState('Branca');
  const [items, setItems] = useState<Item[]>([emptyItem()]);
  const [buyer, setBuyer] = useState({ nome: '', rg: '', orgao: '', telefone: '', endereco: '' });
  const [prescriber, setPrescriber] = useState({ nome: '', crm: '' });
  const [saving, setSaving] = useState(false);
  const [estoque, setEstoque] = useState<{ nome_medicamento: string; quantidade_atual: number }[]>([]);
  const isSimples = tipo === 'Simples';

  // Estoque para o autocomplete + verificação de disponibilidade
  useEffect(() => {
    const ipc = getIpc(); if (!ipc) return;
    ipc.invoke('get-farm-estoque').then(setEstoque).catch(() => {});
  }, []);

  // Um fármaco "em falta" = estoque zero OU não consta na lista → habilita o toggle da família
  const emFalta = (nome: string) => {
    const n = nome.trim().toLowerCase();
    if (!n) return false;
    const hit = estoque.find(e => e.nome_medicamento.toLowerCase() === n);
    return !hit || hit.quantidade_atual <= 0;
  };

  // Prescritor: puxa o usuário logado + CRM do cadastro (formData.registroConselho)
  useEffect(() => {
    (async () => {
      const ipc = getIpc(); if (!ipc) return;
      try {
        const session = await ipc.getSession();
        if (!session) return;
        const collabs = await ipc.invoke('get-collaborators');
        const me = (collabs || []).find((c: any) => c.id === session.id);
        setPrescriber({ nome: session.name || me?.name || '', crm: me?.formData?.registroConselho || '' });
      } catch { /* ignore */ }
    })();
  }, []);

  const setItem = (i: number, k: keyof Item, v: string) => setItems(prev => prev.map((it, idx) => idx === i ? { ...it, [k]: v } : it));
  const addr = patientAddress(patient);

  const handleSave = async () => {
    const list = items.filter(i => i.farmaco.trim());
    if (list.length === 0) { addToast('Inclua ao menos um fármaco.', 'error'); return; }
    if (!prescriber.nome.trim() || !prescriber.crm.trim()) { addToast('Nome e CRM do prescritor são obrigatórios.', 'error'); return; }
    setSaving(true);
    try {
      await getIpc()!.invoke('create-special-prescription', {
        patient_id: patient.id, patient_name: patient.name, patient_address: addr,
        tipo, items: list, buyer, prescriber,
      });
      addToast('Receituário emitido e registrado (prontuário + farmácia).', 'success');
      printReceita({ tipo, patient, addr, items: list, buyer, prescriber });
      onSaved?.();
      onClose();
    } catch (e: any) {
      addToast(`Erro ao emitir receituário: ${e?.message || e}`, 'error');
    } finally { setSaving(false); }
  };

  const label = (t: string) => <label style={{ display: 'block', marginBottom: 5, fontWeight: 600, color: '#475569', fontSize: '0.82rem' }}>{t}</label>;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 9999, overflowY: 'auto', padding: '30px 16px' }}>
      <div style={{ background: 'white', borderRadius: 14, width: 'min(880px, 100%)', boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '20px 26px', borderBottom: '1px solid #E2E8F0' }}>
          <Stethoscope size={24} color="var(--brand-primary)" />
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0, color: '#1E293B', fontSize: '1.25rem' }}>Receituário de Controle Especial</h2>
            <p style={{ margin: '2px 0 0', color: '#64748B', fontSize: '0.85rem' }}>Portaria ANVISA 344/98 · Paciente: {patient?.name}</p>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94A3B8' }}><X size={22} /></button>
        </div>

        <div style={{ padding: 26, display: 'flex', flexDirection: 'column', gap: 22 }}>
          {/* Tipo */}
          <section>
            {label('Tipo de Receita *')}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
              {TIPOS.map(t => (
                <button key={t.v} onClick={() => setTipo(t.v)} style={{
                  padding: '12px', borderRadius: 10, textAlign: 'left', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600,
                  border: tipo === t.v ? '2px solid var(--brand-primary)' : '1px solid #E2E8F0',
                  background: tipo === t.v ? t.color : 'white', color: '#334155',
                }}>{t.label}</button>
              ))}
            </div>
          </section>

          {/* Paciente (auto) */}
          <section style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: 16 }}>
            <h4 style={{ margin: '0 0 8px', color: '#0D6EFD', fontSize: '0.9rem' }}>Dados do Paciente</h4>
            <div style={{ fontSize: '0.9rem', color: '#334155' }}><strong>{patient?.name}</strong></div>
            <div style={{ fontSize: '0.85rem', color: '#64748B', marginTop: 2 }}>{addr || 'Endereço não cadastrado'}</div>
          </section>

          {/* Prescrição */}
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h4 style={{ margin: 0, color: '#0D6EFD', fontSize: '0.9rem' }}>Prescrição</h4>
              <button onClick={() => setItems([...items, emptyItem()])} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>
                <Plus size={14} /> Adicionar fármaco
              </button>
            </div>
            {/* Autocomplete de fármacos a partir do estoque da farmácia */}
            <datalist id="med-estoque">
              {estoque.map(e => <option key={e.nome_medicamento} value={e.nome_medicamento}>{e.quantidade_atual > 0 ? `em estoque: ${e.quantidade_atual}` : 'sem estoque'}</option>)}
            </datalist>
            {items.map((it, i) => {
              const falta = emFalta(it.farmaco);
              return (
              <div key={i} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: 14, marginBottom: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
                  <div>{label('Fármaco *')}<input className="form-input" list="med-estoque" autoComplete="off" value={it.farmaco} onChange={e => setItem(i, 'farmaco', e.target.value)} placeholder="Digite ou selecione…" /></div>
                  <div>{label('Concentração')}<input className="form-input" value={it.concentracao} onChange={e => setItem(i, 'concentracao', e.target.value)} placeholder="ex: 10mg" /></div>
                  <div>{label('Forma farmacêutica')}<input className="form-input" value={it.forma} onChange={e => setItem(i, 'forma', e.target.value)} placeholder="comprimido, solução…" /></div>
                </div>
                {/* Pulo do gato: fármaco sem estoque → roteia a demanda */}
                {falta && (
                  <div style={{ marginTop: 10, background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.78rem', color: '#B45309', fontWeight: 600, marginBottom: 6 }}>⚠ Sem estoque na farmácia — será gerada uma demanda de suprimento.</div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.85rem', color: '#334155' }}>
                      <input type="checkbox" checked={it.solicitar_familia} onChange={e => setItem(i, 'solicitar_familia', e.target.checked as any)} style={{ width: 16, height: 16 }} />
                      Medicamento não-psiquiátrico / Doença pré-existente (Solicitar fornecimento à família)
                    </label>
                    <div style={{ fontSize: '0.72rem', color: '#92400E', marginTop: 4, paddingLeft: 24 }}>
                      {it.solicitar_familia ? 'Roteia para o Serviço Social (ligar à família).' : 'Roteia para a Farmácia (compra pela clínica).'}
                    </div>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, marginTop: 10 }}>
                  <div>{label('Quantidade (algarismos)')}<input className="form-input" value={it.quantidade} onChange={e => setItem(i, 'quantidade', e.target.value)} placeholder="ex: 30" /></div>
                  <div>{label('Quantidade (por extenso)')}<input className="form-input" value={it.quantidade_extenso} onChange={e => setItem(i, 'quantidade_extenso', e.target.value)} placeholder="ex: trinta comprimidos" /></div>
                </div>
                <div style={{ marginTop: 10 }}>{label('Posologia')}<textarea className="form-input" rows={2} value={it.posologia} onChange={e => setItem(i, 'posologia', e.target.value)} placeholder="ex: 1 comprimido via oral, 8/8h" /></div>
                {items.length > 1 && (
                  <button onClick={() => setItems(items.filter((_, idx) => idx !== i))} style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 4, background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontSize: '0.8rem' }}>
                    <Trash2 size={14} /> Remover
                  </button>
                )}
              </div>
            );})}
          </section>

          {/* Comprador — ocultado na Receita Simples (não exigido) */}
          {!isSimples && (
          <section>
            <h4 style={{ margin: '0 0 8px', color: '#0D6EFD', fontSize: '0.9rem' }}>Identificação do Comprador</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
              <div>{label('Nome')}<input className="form-input" value={buyer.nome} onChange={e => setBuyer({ ...buyer, nome: e.target.value })} /></div>
              <div>{label('RG')}<input className="form-input" value={buyer.rg} onChange={e => setBuyer({ ...buyer, rg: e.target.value })} /></div>
              <div>{label('Órgão Emissor')}<input className="form-input" value={buyer.orgao} onChange={e => setBuyer({ ...buyer, orgao: e.target.value })} /></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, marginTop: 10 }}>
              <div>{label('Telefone')}<input className="form-input" value={buyer.telefone} onChange={e => setBuyer({ ...buyer, telefone: e.target.value })} /></div>
              <div>{label('Endereço')}<input className="form-input" value={buyer.endereco} onChange={e => setBuyer({ ...buyer, endereco: e.target.value })} /></div>
            </div>
          </section>
          )}

          {/* Prescritor */}
          <section>
            <h4 style={{ margin: '0 0 8px', color: '#0D6EFD', fontSize: '0.9rem' }}>Dados do Prescritor</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
              <div>{label('Nome *')}<input className="form-input" value={prescriber.nome} onChange={e => setPrescriber({ ...prescriber, nome: e.target.value })} /></div>
              <div>{label('CRM *')}<input className="form-input" value={prescriber.crm} onChange={e => setPrescriber({ ...prescriber, crm: e.target.value })} /></div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div style={{ padding: '18px 26px', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
          <button className="btn" style={{ background: 'white', color: '#334155', border: '1px solid #E2E8F0' }} onClick={onClose}>Cancelar</button>
          <button className="btn" style={{ background: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: 8 }} disabled={saving} onClick={handleSave}>
            <Printer size={16} /> {saving ? 'Emitindo…' : 'Salvar e Imprimir'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Impressão do espelho — parent-driven (CSP bloqueia <script> inline na janela nova)
function printReceita({ tipo, patient, addr, items, buyer, prescriber }: any) {
  const bg = tipo === 'Azul' ? '#EAF2FF' : tipo === 'Amarela' ? '#FFFDF0' : '#FFFFFF';
  const rows = items.map((it: Item) => `
    <tr>
      <td><b>${esc(it.farmaco)}</b> ${esc(it.concentracao)} ${it.forma ? '(' + esc(it.forma) + ')' : ''}</td>
      <td class="c">${esc(it.quantidade)}${it.quantidade_extenso ? ' — ' + esc(it.quantidade_extenso) : ''}</td>
    </tr>
    <tr><td colspan="2" class="pos">Posologia: ${esc(it.posologia)}</td></tr>`).join('');

  const simples = tipo === 'Simples';
  const titulo = simples ? 'RECEITUÁRIO' : 'RECEITUÁRIO DE CONTROLE ESPECIAL';
  const subt = simples ? 'Receita Simples' : 'Portaria ANVISA nº 344/98';
  const compradorBox = simples ? '' : `<div class="box"><h3>Identificação do Comprador</h3>
        Nome: ${esc(buyer.nome) || '____________________'}<br/>
        RG: ${esc(buyer.rg) || '__________'} — Órgão: ${esc(buyer.orgao) || '____'} — Tel: ${esc(buyer.telefone) || '__________'}<br/>
        Endereço: ${esc(buyer.endereco) || '________________________'}
      </div>`;

  // Uma via completa (renderizada 2x, lado a lado). `label` = 1ª Via - Farmácia / 2ª Via - Paciente
  const via = (label: string) => `
    <div class="via">
      <div class="head">
        <h1>${titulo}</h1>
        <small>${subt}</small>
        <div class="tags"><span class="tag">Receita ${esc(tipo)}</span><span class="tag via-tag">${esc(label)}</span></div>
      </div>
      <div class="box"><h3>Paciente</h3><b>${esc(patient?.name)}</b><br/>${esc(addr) || '—'}</div>
      <div class="box"><h3>Prescrição</h3><table><tbody>${rows}</tbody></table></div>
      ${compradorBox}
      <div class="sign">
        <div class="rule">${esc(prescriber.nome)} — CRM ${esc(prescriber.crm)}</div>
        <div class="stamp">Assinatura / Carimbo do Prescritor</div>
      </div>
      <div class="foot">Emitido em ${new Date().toLocaleString('pt-BR')}.</div>
    </div>`;

  const html = `
    <html><head><meta charset="utf-8"/><title>Receituário — ${esc(patient?.name)}</title>
    <style>
      /* Vias duplas: A4 paisagem = duas A5 retrato lado a lado */
      @page { size: A4 landscape; margin: 0.5cm; }
      * { font-family: Arial, Helvetica, sans-serif; box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      @media print {
        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
      }
      /* Altura travada em uma página p/ NÃO gerar 2ª folha em branco */
      .sheet { display: flex; width: 100%; height: 19cm; overflow: hidden; }
      .via { width: 50%; height: 100%; background: ${bg}; color: #111; font-size: 10px;
             padding: 0.4cm 0.5cm; overflow: hidden; display: flex; flex-direction: column; }
      /* Borda tracejada vertical = linha de corte entre as vias */
      .via:first-child { border-right: 1px dashed #888; }
      .head { text-align: center; border-bottom: 2px solid #111; padding-bottom: 5px; margin-bottom: 8px; }
      .head h1 { font-size: 12px; margin: 0; } .head small { color: #444; font-size: 8px; }
      .tags { margin-top: 4px; display: flex; justify-content: center; gap: 6px; }
      .tag { display: inline-block; padding: 1px 8px; border: 1px solid #111; border-radius: 4px; font-weight: bold; font-size: 9px; }
      .via-tag { background: #111; color: #fff; border-color: #111; }
      .box { border: 1px solid #999; border-radius: 5px; padding: 6px 8px; margin-bottom: 7px; }
      .box h3 { margin: 0 0 4px; font-size: 8px; text-transform: uppercase; color: #333; letter-spacing: .03em; }
      table { width: 100%; border-collapse: collapse; }
      td { border: 1px solid #bbb; padding: 3px 5px; vertical-align: top; font-size: 9px; }
      td.c { text-align: center; white-space: nowrap; } td.pos { background: #f7f7f7; font-size: 8px; }
      .sign { margin-top: auto; text-align: center; padding-top: 12px; }
      .sign .rule { border-top: 1px solid #111; width: 75%; margin: 0 auto; padding-top: 3px; font-size: 9px; }
      .stamp { margin-top: 12px; border: 1px dashed #999; border-radius: 5px; height: 44px; display: flex; align-items: center; justify-content: center; color: #999; font-size: 8px; }
      .foot { margin-top: 6px; font-size: 7px; color: #666; text-align: center; }
    </style></head>
    <body>
      <div class="sheet">
        ${via('1ª Via - Farmácia')}
        ${via('2ª Via - Paciente')}
      </div>
    </body></html>`;

  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return;
  win.document.write(html);
  win.document.close();
  setTimeout(() => { try { win.focus(); win.print(); } catch { /* janela fechada */ } }, 400);
}

export default Receituario;
