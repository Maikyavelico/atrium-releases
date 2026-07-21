// Primitivas de gráfico "estilo PowerBI" — SVG puro, sem dependência externa.
// Tema via CSS vars já existentes (--brand-primary, --border, --text-muted...).
// Reutilizadas por todo o Dashboard Financeiro. Token-efficient e offline-friendly.
import { useState } from 'react';

const money = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const compact = (v: number) =>
  Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v);

export const PALETTE = ['#0D6EFD', '#10B981', '#F97316', '#EF4444', '#8B5CF6', '#14B8A6'];

// ---------- KPI ----------
export const KpiCard = ({
  label, value, sub, tone = 'neutral', icon,
}: {
  label: string; value: string; sub?: string;
  tone?: 'neutral' | 'good' | 'bad' | 'warn'; icon?: React.ReactNode;
}) => {
  const bar = { neutral: '#0D6EFD', good: '#10B981', bad: '#EF4444', warn: '#F97316' }[tone];
  return (
    <div className="card" style={{ padding: '18px 20px', borderLeft: `4px solid ${bar}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600 }}>
        <span>{label}</span>{icon}
      </div>
      <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--text-main)' }}>{value}</div>
      {sub && <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{sub}</div>}
    </div>
  );
};

// ---------- Barras agrupadas (Receita x Despesa) ----------
export const GroupedBars = ({
  data, series, height = 240,
}: {
  data: { label: string; values: number[] }[];
  series: { name: string; color: string }[];
  height?: number;
}) => {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...data.flatMap(d => d.values));
  const groupW = 100 / data.length;
  const barW = (groupW * 0.7) / series.length;
  return (
    <div>
      <svg viewBox={`0 0 100 ${height / 3}`} preserveAspectRatio="none" style={{ width: '100%', height, overflow: 'visible' }}>
        {[0.25, 0.5, 0.75, 1].map(g => (
          <line key={g} x1={0} x2={100} y1={(height / 3) * (1 - g)} y2={(height / 3) * (1 - g)} stroke="var(--border)" strokeWidth={0.2} />
        ))}
        {data.map((d, gi) => d.values.map((v, si) => {
          const h = (v / max) * (height / 3);
          const x = gi * groupW + groupW * 0.15 + si * barW;
          const key = `${gi}-${si}`;
          return (
            <rect key={key} x={x} y={(height / 3) - h} width={barW * 0.9} height={h}
              fill={series[si].color} rx={0.4} opacity={hover && hover !== key ? 0.4 : 1}
              onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)}>
              <title>{`${d.label} · ${series[si].name}: ${money(v)}`}</title>
            </rect>
          );
        }))}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
        {data.map(d => <span key={d.label} style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flex: 1, textAlign: 'center' }}>{d.label}</span>)}
      </div>
      <Legend items={series} />
    </div>
  );
};

// ---------- Linha (tendência / fluxo de caixa) ----------
export const LineTrend = ({ points, color = '#0D6EFD', height = 180 }: { points: { label: string; value: number }[]; color?: string; height?: number }) => {
  const max = Math.max(1, ...points.map(p => p.value));
  const min = Math.min(0, ...points.map(p => p.value));
  const span = max - min || 1;
  const step = points.length > 1 ? 100 / (points.length - 1) : 0;
  const coord = (p: { value: number }, i: number) => [i * step, 60 - ((p.value - min) / span) * 60];
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${coord(p, i).join(' ')}`).join(' ');
  return (
    <div>
      <svg viewBox="0 0 100 60" preserveAspectRatio="none" style={{ width: '100%', height, overflow: 'visible' }}>
        <path d={`${path} L 100 60 L 0 60 Z`} fill={color} opacity={0.08} />
        <path d={path} fill="none" stroke={color} strokeWidth={0.8} vectorEffect="non-scaling-stroke" />
        {points.map((p, i) => {
          const [x, y] = coord(p, i);
          return <circle key={i} cx={x} cy={y} r={0.9} fill={color}><title>{`${p.label}: ${money(p.value)}`}</title></circle>;
        })}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
        {points.map(p => <span key={p.label} style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{p.label}</span>)}
      </div>
    </div>
  );
};

// ---------- Donut (composição / glosas por status) ----------
export const Donut = ({ data, size = 170 }: { data: { label: string; value: number; color: string }[]; size?: number }) => {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  let acc = 0;
  const r = 15.915; // circunferência ≈ 100
  return (
    <div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg viewBox="0 0 42 42" style={{ width: size, height: size }}>
        <circle cx={21} cy={21} r={r} fill="none" stroke="var(--border)" strokeWidth={5} />
        {data.map((d, i) => {
          const pct = (d.value / total) * 100;
          const seg = <circle key={i} cx={21} cy={21} r={r} fill="none" stroke={d.color} strokeWidth={5}
            strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={25 - acc} transform="rotate(-90 21 21)">
            <title>{`${d.label}: ${d.value} (${pct.toFixed(1)}%)`}</title></circle>;
          acc += pct;
          return seg;
        })}
        <text x={21} y={20} textAnchor="middle" fontSize={4} fontWeight={700} fill="var(--text-main)">{total}</text>
        <text x={21} y={25} textAnchor="middle" fontSize={2.4} fill="var(--text-muted)">total</text>
      </svg>
      <Legend items={data.map(d => ({ name: `${d.label} (${d.value})`, color: d.color }))} column />
    </div>
  );
};

// ---------- Barra de progresso (inadimplência / metas) ----------
export const ProgressMeter = ({ label, pct, color = '#EF4444' }: { label: string; pct: number; color?: string }) => (
  <div style={{ marginBottom: 12 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 4 }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <strong style={{ color: 'var(--text-main)' }}>{pct.toFixed(1)}%</strong>
    </div>
    <div style={{ height: 8, background: 'var(--border)', borderRadius: 4, overflow: 'hidden' }}>
      <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: color, borderRadius: 4, transition: 'width .4s' }} />
    </div>
  </div>
);

const Legend = ({ items, column }: { items: { name: string; color: string }[]; column?: boolean }) => (
  <div style={{ display: 'flex', flexDirection: column ? 'column' : 'row', gap: column ? 6 : 16, flexWrap: 'wrap', marginTop: column ? 0 : 10, justifyContent: 'center' }}>
    {items.map(it => (
      <span key={it.name} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
        <span style={{ width: 10, height: 10, borderRadius: 2, background: it.color }} />{it.name}
      </span>
    ))}
  </div>
);

export { money, compact };
