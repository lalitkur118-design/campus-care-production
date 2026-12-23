import { useEffect, useState } from 'react';
import { Newspaper, Megaphone, CalendarDays, ExternalLink } from 'lucide-react';
import { listAnnouncements } from '@/lib/api';
import { formatDate } from '@/lib/utils';

const TABS = [{ id: 'news', label: 'News', icon: Newspaper }, { id: 'notice', label: 'Notice', icon: Megaphone }, { id: 'event', label: 'Events', icon: CalendarDays }];

export function Announcements({ items }) {
  const [tab, setTab] = useState('news');
  const shown = (items || []).filter(a => a.type === tab);
  return (
    <section className="overflow-hidden rounded-lg border border-ink-200 bg-surface shadow-sm" aria-label="Announcements">
      <h2 className="border-b border-ink-200 px-4 py-3 text-lg font-bold tracking-tight text-ink-900">Announcements</h2>
      <div role="tablist" className="flex gap-1.5 p-2">
        {TABS.map(t => { const Icon = t.icon; const active = tab === t.id; return (
          <button key={t.id} role="tab" aria-selected={active} onClick={() => setTab(t.id)} className={`flex flex-1 items-center justify-center gap-1.5 rounded px-3 py-2 text-sm font-semibold ${active ? 'bg-primary-600 text-on-primary' : 'bg-ink-100 text-ink-700 hover:bg-ink-200'}`}><Icon className="h-4 w-4" />{t.label}</button>
        ); })}
      </div>
      <div role="tabpanel" className="max-h-96 overflow-y-auto px-4 pb-4">
        {items === null ? <p className="py-6 text-center text-sm text-ink-500">Loading…</p>
          : shown.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">Nothing posted here yet.</p>
          : <ul className="divide-y divide-ink-200">{shown.map(a => (
            <li key={a._id} className="py-3">
              <p className="text-xs text-ink-500">{a.type === 'event' && a.eventDate ? `Event on ${formatDate(a.eventDate)}` : formatDate(a.createdAt)}</p>
              <p className="font-semibold text-ink-900">{a.link ? <a href={a.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 text-brand-text hover:underline">{a.title}<ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" /></a> : a.title}</p>
              {a.body && <p className="mt-0.5 whitespace-pre-line text-sm text-ink-600">{a.body}</p>}
            </li>
          ))}</ul>}
      </div>
    </section>
  );
}

export function useAnnouncements() {
  const [items, setItems] = useState(null);
  useEffect(() => { let live = true; listAnnouncements({ limit: 50 }).then(r => live && setItems(r)).catch(() => live && setItems([])); return () => { live = false; }; }, []);
  return items;
}
