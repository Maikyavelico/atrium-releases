// Impressão da Folha de Ponto Mensal — uma única folha A4, legível, com todos os
// dias do mês e campo de assinatura ao final. Usado tanto no RH (ao finalizar o mês)
// quanto no Arquivo Morto (reimpressão a partir do histórico do colaborador).

interface PontoRecord {
  date: string;
  entry_morning?: string; exit_morning?: string;
  entry_afternoon?: string; exit_afternoon?: string;
  entry_night?: string; exit_night?: string;
  total_hours?: number | null;
  status?: string;
  notes?: string;
}

interface ClinicaInfo {
  nome?: string;
  cnpj?: string;
  endereco?: string;
}

interface MonthlySheetOptions {
  clinica?: ClinicaInfo;
  collaboratorName: string;
  collaboratorRole?: string;
  month: number; // 1-12
  year: number;
  records: PontoRecord[];
  generatedBy?: string;
}

const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const esc = (v: any) => String(v ?? '').replace(/[&<>"]/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);

const period = (a?: string, b?: string) => {
  if (!a && !b) return '—';
  return `${a || '--:--'} / ${b || '--:--'}`;
};

export function printMonthlyPontoSheet(opts: MonthlySheetOptions) {
  const { clinica, collaboratorName, collaboratorRole, month, year, records, generatedBy } = opts;

  // Indexa registros por dia
  const byDate: Record<string, PontoRecord> = {};
  records.forEach(r => { if (r.date) byDate[r.date] = r; });

  const daysInMonth = new Date(year, month, 0).getDate();
  let totalHours = 0;

  const rows: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const rec = byDate[dateStr];
    const weekday = new Date(year, month - 1, d).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const isWeekend = [0, 6].includes(new Date(year, month - 1, d).getDay());
    const h = rec?.total_hours != null ? Number(rec.total_hours) : 0;
    totalHours += h;
    rows.push(`
      <tr${isWeekend ? ' class="weekend"' : ''}>
        <td class="c">${String(d).padStart(2, '0')}</td>
        <td class="c wd">${esc(weekday)}</td>
        <td>${esc(period(rec?.entry_morning, rec?.exit_morning))}</td>
        <td>${esc(period(rec?.entry_afternoon, rec?.exit_afternoon))}</td>
        <td>${esc(period(rec?.entry_night, rec?.exit_night))}</td>
        <td class="c">${h ? h.toFixed(1).replace('.', ',') : '—'}</td>
        <td class="c">${esc(rec?.status || '—')}</td>
      </tr>`);
  }

  const title = `Folha de Ponto — ${MONTH_NAMES[month - 1]}/${year}`;
  const html = `
    <html>
    <head>
      <meta charset="utf-8" />
      <title>${esc(title)} — ${esc(collaboratorName)}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        * { box-sizing: border-box; }
        body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 0; font-size: 10px; }
        .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 6px; margin-bottom: 8px; }
        .clinic { font-size: 13px; font-weight: bold; }
        .clinic small { display: block; font-weight: normal; font-size: 9px; color: #444; }
        .doc-title { text-align: right; font-size: 12px; font-weight: bold; }
        .doc-title small { display: block; font-weight: normal; font-size: 9px; color: #444; }
        .info { display: flex; gap: 24px; margin-bottom: 8px; font-size: 10px; }
        .info b { display: inline-block; min-width: 70px; color: #333; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #999; padding: 2px 4px; text-align: left; }
        th { background: #eee; font-size: 9px; text-transform: uppercase; letter-spacing: .02em; }
        td.c { text-align: center; }
        td.wd { text-transform: capitalize; color: #555; }
        tr.weekend td { background: #f5f5f5; color: #666; }
        tfoot td { font-weight: bold; background: #eee; }
        .sign { margin-top: 28px; display: flex; justify-content: space-between; gap: 40px; }
        .sign .line { flex: 1; text-align: center; }
        .sign .line .rule { border-top: 1px solid #111; margin-top: 34px; padding-top: 4px; font-size: 10px; }
        .foot { margin-top: 14px; font-size: 8px; color: #777; text-align: center; }
      </style>
    </head>
    <body>
      <div class="head">
        <div class="clinic">
          ${esc(clinica?.nome || 'Clínica')}
          <small>${esc(clinica?.cnpj ? 'CNPJ: ' + clinica.cnpj : '')}${clinica?.endereco ? ' — ' + esc(clinica.endereco) : ''}</small>
        </div>
        <div class="doc-title">
          FOLHA DE PONTO MENSAL
          <small>${esc(MONTH_NAMES[month - 1])} / ${year}</small>
        </div>
      </div>

      <div class="info">
        <div><b>Colaborador:</b> ${esc(collaboratorName)}</div>
        <div><b>Cargo:</b> ${esc(collaboratorRole || '—')}</div>
        <div><b>Competência:</b> ${String(month).padStart(2, '0')}/${year}</div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Dia</th><th>Sem.</th><th>Manhã (E/S)</th><th>Tarde (E/S)</th><th>Noite (E/S)</th><th>Horas</th><th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${rows.join('')}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5" style="text-align:right">Total de horas no mês</td>
            <td class="c">${totalHours.toFixed(1).replace('.', ',')}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>

      <div class="sign">
        <div class="line"><div class="rule">Assinatura do Colaborador</div></div>
        <div class="line"><div class="rule">Responsável / RH</div></div>
      </div>

      <div class="foot">
        Documento gerado em ${new Date().toLocaleString('pt-BR')}${generatedBy ? ' por ' + esc(generatedBy) : ''}.
      </div>
    </body>
    </html>`;

  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  // A CSP do app (script-src 'self') bloqueia <script> inline dentro da janela nova,
  // então o print() é disparado a partir daqui (contexto-pai). Aguarda o layout render.
  setTimeout(() => {
    try { win.focus(); win.print(); } catch { /* usuário pode ter fechado a janela */ }
  }, 400);
  return true;
}
