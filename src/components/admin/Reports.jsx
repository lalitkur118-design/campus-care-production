import { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { Card, Button, PageHeader, Spinner, ErrorNote, inputClass, useToast } from '@/components/ui';
import { getReportSummary, downloadReportCsv } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { useT } from '@/lib/i18n';

function ReportTable({ title, rows, firstColumn }) {
  return (
    <Card className="overflow-x-auto p-4 print:break-inside-avoid print:border print:shadow-none">
      <h3 className="mb-3 text-sm font-semibold text-ink-800">{title}</h3>
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b border-ink-200 text-xs uppercase text-ink-500">{[firstColumn, 'Total', 'Open', 'Resolved', 'Rejected', 'Overdue', 'Avg. resolution (h)'].map((h, i) => <th key={h} className={`py-2 ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={7} className="py-3 text-ink-500">No complaints in this period.</td></tr>}
          {rows.map(r => <tr key={r.label} className="border-b border-ink-100"><td className="py-2 font-medium text-ink-800">{r.label}</td>{[r.total, r.open, r.resolved, r.rejected, r.overdue, r.averageResolutionHours ?? '—'].map((v, i) => <td key={i} className="py-2 text-right tabular-nums">{v}</td>)}</tr>)}
        </tbody>
      </table>
    </Card>
  );
}

/** Principal-ready report: department-wise and category-wise totals with average resolution time. "PDF / Print" uses the browser's Save as PDF. */
export function Reports() {
  const { t } = useT(); const toast = useToast();
  const [range, setRange] = useState({ from: '', to: '' }); const [data, setData] = useState(null); const [error, setError] = useState('');
  const load = useCallback(() => { setError(''); getReportSummary(range).then(setData).catch(e => setError(e.message)); }, [range]);
  useEffect(() => { load(); }, [load]);

  async function csv(groupBy) {
    try { const blob = await downloadReportCsv({ ...range, groupBy }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `report-by-${groupBy}.csv`; a.click(); URL.revokeObjectURL(url); }
    catch (e) { toast(e.message, 'error'); }
  }

  return (
    <div className="animate-fade-in" id="report-print">
      <PageHeader title={t('reports.title', 'Reports')} subtitle={t('reports.subtitle', 'Complaints by department and category, with average resolution time')}
        actions={<span className="print:hidden"><Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> {t('reports.print', 'PDF / Print')}</Button></span>} />
      <div className="mb-4 flex flex-wrap items-end gap-2 print:hidden">
        <label className="text-xs text-ink-500">From<input type="date" className={`${inputClass} mt-1`} value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} /></label>
        <label className="text-xs text-ink-500">To<input type="date" className={`${inputClass} mt-1`} value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} /></label>
        <Button variant="secondary" onClick={() => csv('department')}><Download className="h-4 w-4" /> {t('reports.department', 'By department')} CSV</Button>
        <Button variant="secondary" onClick={() => csv('category')}><Download className="h-4 w-4" /> {t('reports.category', 'By category')} CSV</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!data && !error && <Spinner label="Loading report" />}
      {data && (
        <div className="space-y-4">
          <p className="hidden text-sm print:block"><strong>Campus Care</strong> complaint report. Period: {data.from || 'start'} to {data.to || 'today'}. Generated {formatDateTime(data.generatedAt)}.</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[['Total', data.overall.total], ['Open', data.overall.open], ['Resolved', data.overall.resolved], ['Rejected', data.overall.rejected], ['Avg. resolution', data.overall.averageResolutionHours != null ? `${data.overall.averageResolutionHours} h` : '—']].map(([label, value]) => <Card key={label} className="p-3"><p className="text-xs text-ink-500">{label}</p><p className="text-xl font-bold text-ink-900">{value}</p></Card>)}
          </div>
          <ReportTable title={t('reports.department', 'By department')} rows={data.byDepartment} firstColumn="Department" />
          <ReportTable title={t('reports.category', 'By category')} rows={data.byCategory} firstColumn="Category" />
          <p className="text-xs text-ink-500">Duplicates that were merged into another complaint are not counted twice.</p>
        </div>
      )}
    </div>
  );
}
