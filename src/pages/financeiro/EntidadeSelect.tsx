// Seletor de Entidade (Contato) polimórfico — vincula um lançamento a um
// Paciente, Colaborador, Fornecedor ou Sócio. Usado nos formulários de AP/AR
// no padrão Nibo: primeiro escolhe o tipo, depois busca o registro.
import { useEffect, useState } from 'react';
import { getIpc } from '../../utils/ipc';

export type EntidadeTipo = 'PACIENTE' | 'COLABORADOR' | 'FORNECEDOR' | 'SOCIO';
export type EntidadeValue = { entidade_tipo: EntidadeTipo | ''; entidade_id: number | null };

const TIPOS: { key: EntidadeTipo; label: string }[] = [
  { key: 'PACIENTE', label: 'Paciente' },
  { key: 'COLABORADOR', label: 'Colaborador' },
  { key: 'FORNECEDOR', label: 'Fornecedor' },
  { key: 'SOCIO', label: 'Sócio' },
];

const CHANNEL: Record<EntidadeTipo, string> = {
  PACIENTE: 'get-all-patients',
  COLABORADOR: 'get-collaborators',
  FORNECEDOR: 'fin-list-fornecedores',
  SOCIO: 'fin-list-socios',
};

export function EntidadeSelect({ value, onChange }: { value: EntidadeValue; onChange: (v: EntidadeValue) => void }) {
  const [options, setOptions] = useState<{ id: number; nome: string }[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!value.entidade_tipo) { setOptions([]); return; }
    const ipc = getIpc(); if (!ipc) return;
    setLoading(true);
    ipc.invoke(CHANNEL[value.entidade_tipo])
      .then((rows: any[]) => setOptions((rows || []).map(r => ({ id: r.id, nome: r.name || r.nome }))))
      .finally(() => setLoading(false));
  }, [value.entidade_tipo]);

  return (
    <div style={{ display: 'flex', gap: 10 }}>
      <select
        className="form-input"
        value={value.entidade_tipo}
        onChange={e => onChange({ entidade_tipo: (e.target.value as EntidadeTipo) || '', entidade_id: null })}
        style={{ flex: '0 0 150px' }}
      >
        <option value="">Sem vínculo</option>
        {TIPOS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
      </select>
      <select
        className="form-input"
        value={value.entidade_id ?? ''}
        disabled={!value.entidade_tipo || loading}
        onChange={e => onChange({ ...value, entidade_id: e.target.value ? Number(e.target.value) : null })}
        style={{ flex: 1 }}
      >
        <option value="">{loading ? 'Carregando…' : value.entidade_tipo ? 'Selecione…' : '—'}</option>
        {options.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
    </div>
  );
}
