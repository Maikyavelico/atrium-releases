// Configurações ERP — shell com abas: Gestão de Contas | Plano de Contas | Contatos.
import { useState } from 'react';
import { Landmark, BookOpen, Contact } from 'lucide-react';
import { ConfigContas } from './ConfigContas';
import { ConfigPlanoContas } from './ConfigPlanoContas';
import { ConfigContatos } from './ConfigContatos';

const TABS = [
  { key: 'contas', label: 'Gestão de Contas', icon: <Landmark size={15} /> },
  { key: 'plano', label: 'Plano de Contas', icon: <BookOpen size={15} /> },
  { key: 'contatos', label: 'Contatos', icon: <Contact size={15} /> },
];

export function ConfiguracoesERP() {
  const [tab, setTab] = useState('contas');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h2 className="page-title" style={{ margin: 0 }}>Configurações ERP</h2>
        <p style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>Alicerce do motor transacional — contas, categorias e contatos.</p>
      </div>

      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)' }}>
        {TABS.map(t => {
          const active = tab === t.key;
          return (
            <button key={t.key} onClick={() => setTab(t.key)} style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '10px 16px', border: 'none', background: 'transparent',
              cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
              color: active ? 'var(--brand-primary)' : 'var(--text-muted)',
              borderBottom: active ? '2px solid var(--brand-primary)' : '2px solid transparent', marginBottom: -1,
            }}>{t.icon}{t.label}</button>
          );
        })}
      </div>

      <div className="card" style={{ padding: 22 }}>
        {tab === 'contas' && <ConfigContas />}
        {tab === 'plano' && <ConfigPlanoContas />}
        {tab === 'contatos' && <ConfigContatos />}
      </div>
    </div>
  );
}

export default ConfiguracoesERP;
