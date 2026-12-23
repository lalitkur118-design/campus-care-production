import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Card, Button, Badge, Table, PageHeader, Pagination, FilterSelect, Spinner, ErrorNote, useToast } from '@/components/ui';
import { listDeliveries, retryDeliveries } from '@/lib/api';
import { usePagedList } from '@/lib/hooks';
import { formatDateTime } from '@/lib/utils';

const TONE = { ACCEPTED: 'bg-success-50 text-success-700 ring-success-600/20', DELIVERED: 'bg-success-50 text-success-700 ring-success-600/20', FAILED: 'bg-danger-50 text-danger-700 ring-danger-600/20', PERMANENTLY_FAILED: 'bg-danger-50 text-danger-700 ring-danger-600/20', QUEUED: 'bg-warning-100 text-warning-700 ring-warning-600/20', PROCESSING: 'bg-warning-100 text-warning-700 ring-warning-600/20', SKIPPED: 'bg-warning-100 text-warning-700 ring-warning-600/20' };

export function Deliveries() {
  const toast = useToast(); const [status, setStatus] = useState(''); const [channel, setChannel] = useState(''); const [busy, setBusy] = useState(false);
  const list = usePagedList(listDeliveries, { status, channel, limit: 25 }, 'deliveries');
  async function retry() { setBusy(true); try { const r = await retryDeliveries(); toast(`Retried ${r.attempted}: ${r.sent} sent, ${r.failed} still failing`); list.reload(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } }
  const columns = [{ key: 'createdAt', label: 'Created', render: d => <span className="text-xs">{formatDateTime(d.createdAt)}</span> }, { key: 'channel', label: 'Channel', render: d => <span className="uppercase">{d.channel}</span> }, { key: 'to', label: 'To' }, { key: 'subject', label: 'Subject' }, { key: 'status', label: 'Status', render: d => <Badge className={TONE[d.status]}>{d.status.toLowerCase()}</Badge> }, { key: 'attempts', label: 'Attempts' }, { key: 'lastError', label: 'Last error', render: d => <span className="text-xs text-danger-700">{d.lastError}</span> }];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Notification delivery" subtitle="Email and SMS delivery records" actions={<Button onClick={retry} disabled={busy}><RefreshCw className="h-4 w-4" /> {busy ? 'Retrying…' : `Retry failed${list.extra?.failed ? ` (${list.extra.failed})` : ''}`}</Button>} />
      {list.extra?.email?.accounts?.length > 0 && (
        <div className="mb-3 rounded-lg bg-ink-100 p-3 text-sm text-ink-700" aria-label="Sender mailbox health">
          <p className="mb-1 font-medium text-ink-900">Email senders: {list.extra.email.status === 'ok' ? 'all working' : list.extra.email.status === 'degraded' ? 'some unavailable' : 'none available'}</p>
          <ul className="space-y-0.5">{list.extra.email.accounts.map(a => (
            <li key={a.id}>Mailbox {a.id} ({a.mailbox}): <strong>{a.status === 'healthy' ? 'working' : a.status === 'degraded' ? 'having errors' : `paused${a.cooldownReason ? ` (${a.cooldownReason})` : ''}, back in ${Math.ceil(a.cooldownSeconds / 60)} min`}</strong> · {a.sentToday} sent today{a.dailyLimit ? ` of ${a.dailyLimit}` : ''}</li>
          ))}</ul>
        </div>
      )}
      {list.extra?.smsUsage?.limit && <p className="mb-3 rounded-lg bg-ink-100 p-3 text-sm text-ink-700">SMS used: <strong>{list.extra.smsUsage.used}</strong> of {list.extra.smsUsage.limit} ({list.extra.smsUsage.period === 'month' ? 'this month' : 'total'}); {list.extra.smsUsage.remaining} left. When it runs out, SMS are skipped and email + in-app continue.</p>}
      <div className="mb-4 flex gap-2"><FilterSelect label="All statuses" value={status} onChange={setStatus} options={['QUEUED', 'PROCESSING', 'ACCEPTED', 'DELIVERED', 'FAILED', 'PERMANENTLY_FAILED', 'SKIPPED']} /><FilterSelect label="All channels" value={channel} onChange={setChannel} options={['email', 'sms']} /></div>
      <ErrorNote>{list.error}</ErrorNote>
      <Card className="p-2">{list.loading && !list.items.length ? <Spinner /> : <Table columns={columns} rows={list.items} empty="No deliveries recorded yet." />}</Card><Pagination pagination={list.pagination} onPage={list.setPage} />
    </div>
  );
}
