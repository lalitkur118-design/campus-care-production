import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Lock, HelpCircle, Send } from 'lucide-react';
import { Button, inputClass, ErrorNote, Spinner } from '@/components/ui';
import { ImagePicker } from '@/components/ComplaintForm';
import { SecureImage } from '@/components/SecureImage';
import { listComments, addComment } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { useT } from '@/lib/i18n';

/** Q&A thread inside a complaint. Staff and admins can also ask for more information or leave private notes the student never sees. */
export function Conversation({ complaint, staffSide, onChanged }) {
  const { t } = useT();
  const [comments, setComments] = useState(null); const [error, setError] = useState('');
  const [text, setText] = useState(''); const [mode, setMode] = useState('comment'); const [files, setFiles] = useState([]); const [fileError, setFileError] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => listComments(complaint._id).then(list => { setComments(list); setError(''); }).catch(e => setError(e.message)), [complaint._id]);
  useEffect(() => { load(); }, [load]);
  const closed = complaint.status === 'CLOSED' && mode !== 'internal';

  async function send(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await addComment(complaint._id, { body: text.trim(), internal: mode === 'internal', infoRequest: mode === 'info' }, files); setText(''); setFiles([]); setMode('comment'); await load(); onChanged?.(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <div>
      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-800"><MessageSquare className="h-4 w-4" /> {t('chat.title', 'Conversation')}</h4>
      {!comments && !error && <Spinner label="Loading messages" />}
      {comments?.length === 0 && <p className="mb-3 text-sm text-ink-500">{t('chat.empty', 'No messages yet.')}</p>}
      <ul className="mb-3 space-y-3">
        {(comments || []).map(c => (
          <li key={c._id} className={`rounded-xl border p-3 text-sm ${c.internal ? 'border-warning-600/40 bg-warning-100' : c.kind === 'info_request' ? 'border-info-500/30 bg-info-50' : 'border-ink-200 bg-surface'}`}>
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
              <span className="font-semibold text-ink-800">{c.authorName}</span><span>({c.authorRole})</span><span>· {formatDateTime(c.createdAt)}</span>
              {c.internal && <span className="inline-flex items-center gap-1 rounded-full bg-warning-600/15 px-2 py-0.5 font-medium text-warning-700"><Lock className="h-3 w-3" /> {t('chat.internalBadge', 'Private note')}</span>}
              {c.kind === 'info_request' && <span className="inline-flex items-center gap-1 rounded-full bg-info-500/15 px-2 py-0.5 font-medium text-info-600"><HelpCircle className="h-3 w-3" /> {t('chat.infoBadge', 'Information requested')}</span>}
            </div>
            <p className="whitespace-pre-wrap text-ink-800">{c.body}</p>
            {c.attachments?.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{c.attachments.map(f => <SecureImage key={f.filename} complaintId={complaint._id} file={f} />)}</div>}
          </li>
        ))}
      </ul>
      {closed ? <p className="text-sm text-ink-500">{t('chat.closed', 'This complaint is closed. Reopen it to continue the conversation.')}</p> : (
        <form onSubmit={send} className="space-y-2">
          {staffSide && (
            <div className="flex flex-wrap gap-3 text-xs text-ink-700">
              <label className="flex items-center gap-1"><input type="radio" name="chat-mode" checked={mode === 'comment'} onChange={() => setMode('comment')} /> {t('chat.send', 'Send')}</label>
              <label className="flex items-center gap-1"><input type="radio" name="chat-mode" checked={mode === 'info'} onChange={() => setMode('info')} /> {t('chat.infoRequest', 'Ask the student for more information / a photo')}</label>
              <label className="flex items-center gap-1"><input type="radio" name="chat-mode" checked={mode === 'internal'} onChange={() => setMode('internal')} /> {t('chat.internal', 'Private note (student cannot see)')}</label>
            </div>
          )}
          {mode === 'internal' && <p className="text-xs text-warning-700">{t('chat.internalHint', 'Only admins and the assigned staff member can read this note.')}</p>}
          <textarea aria-label="Message" className={`${inputClass} min-h-20`} maxLength={2000} value={text} onChange={e => setText(e.target.value)} placeholder={t('chat.placeholder', 'Write a message…')} />
          <ImagePicker files={files} setFiles={setFiles} error={fileError} setError={setFileError} />
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" disabled={busy || !text.trim()}><Send className="h-4 w-4" /> {t('chat.send', 'Send')}</Button>
        </form>
      )}
    </div>
  );
}
