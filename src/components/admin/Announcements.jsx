import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { Card, Button, Field, Table, Badge, PageHeader, Spinner, ErrorNote, inputClass, useToast } from '@/components/ui';
import { adminListAnnouncements, createAnnouncement, updateAnnouncement, deleteAnnouncement } from '@/lib/api';
import { formatDate } from '@/lib/utils';

const EMPTY = { type: 'notice', title: '', body: '', link: '', eventDate: '', isPublished: true };
const TYPE_LABEL = { news: 'News', notice: 'Notice', event: 'Event' };

export function Announcements() {
  const toast = useToast(); const [items, setItems] = useState(null); const [form, setForm] = useState(EMPTY); const [editing, setEditing] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => adminListAnnouncements().then(setItems).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const set = key => e => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const reset = () => { setForm(EMPTY); setEditing(null); setError(''); };

  async function save(e) {
    e.preventDefault(); setError(''); setBusy(true);
    const payload = { ...form, title: form.title.trim(), eventDate: form.type === 'event' ? form.eventDate : '' };
    try { if (editing) await updateAnnouncement(editing, payload); else await createAnnouncement(payload); toast(editing ? 'Announcement updated' : 'Announcement published'); reset(); load(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  function edit(a) { setEditing(a._id); setForm({ type: a.type, title: a.title, body: a.body || '', link: a.link || '', eventDate: a.eventDate ? a.eventDate.slice(0, 10) : '', isPublished: a.isPublished }); window.scrollTo(0, 0); }
  async function togglePublished(a) { try { await updateAnnouncement(a._id, { isPublished: !a.isPublished }); load(); } catch (err) { toast(err.message, 'error'); } }
  async function remove(a) { if (!window.confirm(`Delete "${a.title}"? This cannot be undone.`)) return; try { await deleteAnnouncement(a._id); toast('Announcement deleted'); if (editing === a._id) reset(); load(); } catch (err) { toast(err.message, 'error'); } }

  const columns = [
    { key: 'title', label: 'Title', render: a => <div><span className="font-medium">{a.title}</span></div> },
    { key: 'type', label: 'Type', render: a => TYPE_LABEL[a.type] },
    { key: 'createdAt', label: 'Posted', render: a => <span className="text-xs">{formatDate(a.createdAt)}</span> },
    { key: 'isPublished', label: 'Status', render: a => <button type="button" onClick={() => togglePublished(a)} className="rounded-full" aria-label={a.isPublished ? `Unpublish ${a.title}` : `Publish ${a.title}`}><Badge className={a.isPublished ? 'bg-success-50 text-success-700 ring-success-600/20' : 'bg-ink-100 text-ink-600 ring-ink-300'}>{a.isPublished ? 'published' : 'draft'}</Badge></button> },
    { key: 'actions', label: '', render: a => <div className="flex gap-1"><button type="button" onClick={() => edit(a)} aria-label={`Edit ${a.title}`} className="rounded p-1.5 text-ink-600 hover:bg-ink-100"><Pencil className="h-4 w-4" /></button><button type="button" onClick={() => remove(a)} aria-label={`Delete ${a.title}`} className="rounded p-1.5 text-danger-600 hover:bg-danger-50"><Trash2 className="h-4 w-4" /></button></div> }
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Announcements" subtitle="News, notices and events shown on the public home page." />
      <Card className="mb-4 p-4">
        <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
          <Field label="Type" required><select className={inputClass} value={form.type} onChange={set('type')}><option value="news">News</option><option value="notice">Notice</option><option value="event">Event</option></select></Field>
          <Field label="Title" required><input className={inputClass} value={form.title} onChange={set('title')} maxLength={200} /></Field>
          <div className="md:col-span-2"><Field label="Details (optional)"><textarea className={inputClass} rows={3} value={form.body} onChange={set('body')} maxLength={2000} /></Field></div>
          <Field label="Link (optional, https://…)"><input className={inputClass} type="url" value={form.link} onChange={set('link')} placeholder="https://" /></Field>
          {form.type === 'event' && <Field label="Event date"><input className={inputClass} type="date" value={form.eventDate} onChange={set('eventDate')} /></Field>}
          <div className="flex flex-wrap items-center gap-5 md:col-span-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isPublished} onChange={set('isPublished')} /> Published (visible on the home page)</label>
          </div>
          {error && <div className="md:col-span-2"><ErrorNote>{error}</ErrorNote></div>}
          <div className="flex gap-2 md:col-span-2"><Button type="submit" disabled={busy || form.title.trim().length < 3}><Plus className="h-4 w-4" /> {editing ? 'Save changes' : 'Publish'}</Button>{editing && <Button type="button" variant="secondary" onClick={reset}>Cancel</Button>}</div>
        </form>
      </Card>
      <Card className="p-2">{!items ? <Spinner /> : <Table columns={columns} rows={items} empty="No announcements yet." />}</Card>
    </div>
  );
}
