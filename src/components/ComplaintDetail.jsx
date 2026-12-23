import { useCallback, useEffect, useState } from 'react';
import { EyeOff, GitMerge, MapPin, User, Wrench, Clock, CheckCircle2, RotateCcw, AlertTriangle, History } from 'lucide-react';
import { Modal, Button, inputClass, StatusBadge, PriorityBadge, StarRating, Spinner, ErrorNote, useToast } from '@/components/ui';
import { ImagePicker } from '@/components/ComplaintForm';
import { SecureImage } from '@/components/SecureImage';
import { Conversation } from '@/components/Conversation';
import { useT } from '@/lib/i18n';
import { getComplaint, mergeComplaint, listAllComplaints, getStaff, assignComplaint, respondToAssignment, updateComplaintStatus, addResolution, reopenComplaint, closeComplaint, submitFeedback, } from '@/lib/api';
import { formatDateTime, statusLabel, isOverdue } from '@/lib/utils';

const ACTION_LABELS = { merged: 'Merged into another complaint', duplicate_merged: 'Duplicate merged in', created: 'Complaint submitted', assigned: 'Assigned', reassigned: 'Reassigned', assignment_accepted: 'Assignment accepted', assignment_rejected: 'Assignment rejected', status_change: 'Status changed', resolution_added: 'Resolution added', reopened: 'Reopened', feedback_submitted: 'Feedback submitted', escalated: 'Escalated' };
// Mirrors the server's admin transition table (the server enforces it).
const ADMIN_NEXT = { SUBMITTED: ['UNDER_REVIEW', 'REJECTED'], UNDER_REVIEW: ['REJECTED'], ASSIGNED: ['UNDER_REVIEW', 'REJECTED'], ACCEPTED: ['IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'REJECTED'], IN_PROGRESS: ['ON_HOLD', 'RESOLVED', 'REJECTED'], ON_HOLD: ['IN_PROGRESS', 'RESOLVED', 'REJECTED'], RESOLVED: ['CLOSED'], REOPENED: ['UNDER_REVIEW', 'IN_PROGRESS', 'REJECTED'], REJECTED: ['UNDER_REVIEW'], CLOSED: [] };
const STAFF_NEXT = { ACCEPTED: ['IN_PROGRESS', 'ON_HOLD'], IN_PROGRESS: ['ON_HOLD'], ON_HOLD: ['IN_PROGRESS'] };

function Files({ title, complaint, files }) {
  if (!files?.length) return null;
  return <div><h4 className="mb-2 text-sm font-semibold text-ink-800">{title}</h4><div className="flex flex-wrap gap-2">{files.map(f => <SecureImage key={f.filename} complaintId={complaint._id} file={f} />)}</div></div>;
}

export function ComplaintDetail({ complaintId, onClose, onChanged }) {
  const toast = useToast(); const { t } = useT(); const [mergeTarget, setMergeTarget] = useState(''); const [mergeChoices, setMergeChoices] = useState([]);
  const [data, setData] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [staff, setStaff] = useState([]); const [staffId, setStaffId] = useState(''); const [remarks, setRemarks] = useState(''); const [nextStatus, setNextStatus] = useState('');
  const [reason, setReason] = useState(''); const [notes, setNotes] = useState(''); const [markResolved, setMarkResolved] = useState(true); const [files, setFiles] = useState([]); const [fileError, setFileError] = useState('');
  const [rating, setRating] = useState(0); const [comment, setComment] = useState(''); const [panel, setPanel] = useState('');

  const load = useCallback(async () => { try { setData(await getComplaint(complaintId)); setError(''); } catch (e) { setError(e.message); } }, [complaintId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (data?.permissions?.canManage) getStaff().then(list => setStaff(list.filter(s => s.isActive))).catch(() => {}); }, [data?.permissions?.canManage]);

  async function loadMergeChoices() {
    if (mergeChoices.length || !c) return;
    try { const res = await listAllComplaints({ category: c.category, limit: 50 }); setMergeChoices(res.complaints.filter(m => m._id !== c._id && !['RESOLVED', 'CLOSED', 'REJECTED'].includes(m.status) && !m.duplicateOf)); } catch { /* the select simply stays empty */ }
  }

  async function run(fn, success) {
    setBusy(true); setError('');
    try { await fn(); if (success) toast(success); setReason(''); setNotes(''); setFiles([]); setRemarks(''); setNextStatus(''); setPanel(''); await load(); onChanged?.(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const c = data?.complaint; const p = data?.permissions || {};
  const role = p.canManage ? 'admin' : p.canWork || p.canRespond ? 'staff' : 'owner';
  const options = (p.canManage ? ADMIN_NEXT : p.canWork ? STAFF_NEXT : {})[c?.status] || [];

  return (
    <Modal open onClose={onClose} title={c ? `${c.complaintId}` : 'Complaint'} maxWidth="max-w-3xl">
      {!data && !error && <Spinner label="Loading complaint" />}
      {!data && error && <ErrorNote>{error}</ErrorNote>}
      {c && (
        <div className="space-y-5">
          <div>
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={c.status} /><PriorityBadge priority={c.priority} />{c.anonymous && <span className="inline-flex items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 text-xs font-medium text-ink-700"><EyeOff className="h-3 w-3" /> {t('detail.anonymous', 'Anonymous')}</span>}{isOverdue(c) && <span className="inline-flex items-center gap-1 text-xs font-medium text-danger-700"><AlertTriangle className="h-3.5 w-3.5" /> Overdue</span>}</div>
            <h2 className="mt-2 text-lg font-semibold text-ink-900">{c.title}</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm text-ink-700">{c.description}</p>
            <dl className="mt-3 grid gap-2 text-sm text-ink-600 sm:grid-cols-2">
              <div className="flex items-center gap-2"><Wrench className="h-4 w-4" /> {c.category}{c.department ? ` · ${c.department}` : ''}</div>
              {c.location && <div className="flex items-center gap-2"><MapPin className="h-4 w-4" /> {c.location}</div>}
              <div className="flex items-center gap-2"><User className="h-4 w-4" /> {c.userId?.name} {c.userId?.rollNumber ? `(${c.userId.rollNumber})` : ''}</div>
              <div className="flex items-center gap-2"><Clock className="h-4 w-4" /> Submitted {formatDateTime(c.createdAt)}</div>
              {c.assignedTo && <div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> {c.assignedTo.name} — {c.assignment?.status === 'PENDING' ? 'awaiting response' : c.assignment?.status?.toLowerCase()}</div>}
              {c.dueAt && <div className="flex items-center gap-2"><Clock className="h-4 w-4" /> Due {formatDateTime(c.dueAt)}</div>}
            </dl>
          </div>
          <Files title="Attachments" complaint={c} files={c.attachments} />
          {c.resolutionDetails && <div className="rounded-xl bg-success-50 p-4"><h4 className="text-sm font-semibold text-success-700">Resolution notes</h4><p className="mt-1 whitespace-pre-wrap text-sm text-ink-700">{c.resolutionDetails}</p></div>}
          <Files title="Resolution evidence" complaint={c} files={c.resolutionEvidence} />
          {data.feedback && <div className="rounded-xl border border-ink-200 p-4"><h4 className="mb-1 text-sm font-semibold text-ink-800">Requester feedback</h4><StarRating value={data.feedback.rating} readOnly />{data.feedback.comment && <p className="mt-1 text-sm text-ink-600">{data.feedback.comment}</p>}</div>}
          <ErrorNote>{error}</ErrorNote>

          {/* Admin: manual assignment + status */}
          {p.canManage && !['RESOLVED', 'CLOSED', 'REJECTED'].includes(c.status) && (
            <div className="space-y-3 rounded-xl border border-ink-200 p-4">
              <h4 className="text-sm font-semibold text-ink-800">{c.assignedTo ? 'Reassign complaint' : 'Assign to staff'}</h4>
              <div className="flex flex-wrap gap-2">
                <select aria-label="Staff member" className={`${inputClass} flex-1`} value={staffId} onChange={e => setStaffId(e.target.value)}><option value="">Select staff…</option>{staff.map(s => <option key={s.id} value={s.id}>{s.name}{s.department ? ` — ${s.department}` : ''} ({s.assignedComplaints} active){s.phone ? '' : ' · no mobile: no SMS'}</option>)}</select>
                <Button disabled={!staffId || busy} onClick={() => run(() => assignComplaint(c._id, staffId, remarks), 'Complaint assigned')}>Assign</Button>
              </div>
              <input aria-label="Assignment remarks" className={inputClass} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Remarks for the staff member (optional)" />
            </div>
          )}
          {options.length > 0 && (
            <div className="space-y-2 rounded-xl border border-ink-200 p-4">
              <h4 className="text-sm font-semibold text-ink-800">Update status</h4>
              <div className="flex flex-wrap gap-2">{options.filter(s => !(s === 'RESOLVED')).map(s => <Button key={s} size="sm" variant={s === 'REJECTED' ? 'danger' : 'secondary'} disabled={busy} onClick={() => { if (s === 'REJECTED') setNextStatus(s); else run(() => updateComplaintStatus(c._id, s, remarks), `Marked ${statusLabel(s).toLowerCase()}`); }}>{statusLabel(s)}</Button>)}</div>
              {nextStatus === 'REJECTED' && <div className="flex gap-2"><input aria-label="Rejection reason" className={inputClass} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Reason for rejection (required)" /><Button variant="danger" disabled={!remarks.trim() || busy} onClick={() => run(() => updateComplaintStatus(c._id, 'REJECTED', remarks), 'Complaint rejected')}>Confirm</Button></div>}
            </div>
          )}

          {/* Staff: accept / reject */}
          {p.canRespond && (
            <div className="space-y-3 rounded-xl border border-primary-200 bg-primary-50 p-4">
              <h4 className="text-sm font-semibold text-ink-800">This complaint was assigned to you</h4>
              <div className="flex flex-wrap gap-2"><Button variant="success" disabled={busy} onClick={() => run(() => respondToAssignment(c._id, 'accept'), 'Assignment accepted')}>Accept</Button><Button variant="danger" disabled={busy} onClick={() => setPanel(panel === 'reject' ? '' : 'reject')}>Reject…</Button></div>
              {panel === 'reject' && <div className="flex gap-2"><input aria-label="Reason" className={inputClass} value={reason} onChange={e => setReason(e.target.value)} placeholder="Why can't you take this? (required)" /><Button variant="danger" disabled={reason.trim().length < 3 || busy} onClick={() => run(() => respondToAssignment(c._id, 'reject', reason), 'Assignment rejected')}>Send</Button></div>}
            </div>
          )}

          {/* Staff/admin: resolution */}
          {(p.canWork || (p.canManage && ['ACCEPTED', 'IN_PROGRESS', 'ON_HOLD', 'REOPENED'].includes(c.status))) && (
            <div className="space-y-3 rounded-xl border border-ink-200 p-4">
              <h4 className="text-sm font-semibold text-ink-800">Resolution notes and evidence</h4>
              <textarea aria-label="Resolution notes" className={`${inputClass} min-h-24`} value={notes} onChange={e => setNotes(e.target.value)} placeholder="What was done to fix the problem?" />
              <ImagePicker files={files} setFiles={setFiles} error={fileError} setError={setFileError} />
              <label className="flex items-center gap-2 text-sm text-ink-700"><input type="checkbox" checked={markResolved} onChange={e => setMarkResolved(e.target.checked)} /> Mark as resolved</label>
              <Button disabled={notes.trim().length < 5 || busy} onClick={() => run(() => addResolution(c._id, notes.trim(), markResolved, files), markResolved ? 'Marked resolved' : 'Notes saved')}>{markResolved ? 'Save and resolve' : 'Save notes'}</Button>
            </div>
          )}

          {/* Owner: close / reopen / feedback */}
          {role === 'owner' && (p.canReopen || p.canGiveFeedback || c.status === 'RESOLVED') && (
            <div className="space-y-3 rounded-xl border border-ink-200 p-4">
              {p.canGiveFeedback && <div><h4 className="mb-1 text-sm font-semibold text-ink-800">How did we do?</h4><StarRating value={rating} onChange={setRating} /><textarea aria-label="Feedback comment" className={`${inputClass} mt-2`} value={comment} onChange={e => setComment(e.target.value)} placeholder="Comments (optional)" /><Button className="mt-2" disabled={!rating || busy} onClick={() => run(() => submitFeedback(c._id, rating, comment), 'Thanks for your feedback')}>Submit feedback</Button></div>}
              <div className="flex flex-wrap gap-2">
                {c.status === 'RESOLVED' && <Button variant="success" disabled={busy} onClick={() => run(() => closeComplaint(c._id), 'Complaint closed')}><CheckCircle2 className="h-4 w-4" /> Confirm resolved</Button>}
                {p.canReopen && <Button variant="danger" disabled={busy} onClick={() => setPanel(panel === 'reopen' ? '' : 'reopen')}><RotateCcw className="h-4 w-4" /> Reopen</Button>}
              </div>
              {panel === 'reopen' && <div className="flex gap-2"><input aria-label="Reopen reason" className={inputClass} value={reason} onChange={e => setReason(e.target.value)} placeholder="Why is it not resolved? (required)" /><Button variant="danger" disabled={reason.trim().length < 5 || busy} onClick={() => run(() => reopenComplaint(c._id, reason), 'Complaint reopened')}>Reopen</Button></div>}
            </div>
          )}

          {p.canManage && (data.duplicates?.length > 0 || data.duplicateOf) && (
            <div className="rounded-xl border border-ink-200 p-4 text-sm">
              {data.duplicateOf && <p>{t('merge.mergedInto', 'Merged into')}: <span className="font-medium">{data.duplicateOf.complaintId}</span> · {data.duplicateOf.title}</p>}
              {data.duplicates?.length > 0 && <><h4 className="mb-1 font-semibold text-ink-800">{t('merge.duplicates', 'Duplicates merged into this complaint')}</h4><ul className="space-y-1">{data.duplicates.map(d => <li key={d._id}><span className="font-medium">{d.complaintId}</span> · {d.title}</li>)}</ul></>}
            </div>
          )}
          {p.canManage && !['RESOLVED', 'CLOSED', 'REJECTED'].includes(c.status) && !c.duplicateOf && (
            <div className="space-y-2 rounded-xl border border-ink-200 p-4">
              <h4 className="flex items-center gap-2 text-sm font-semibold text-ink-800"><GitMerge className="h-4 w-4" /> {t('merge.title', 'Merge duplicate')}</h4>
              <p className="text-xs text-ink-500">{t('merge.help', 'Merge this complaint into the one already being handled. The reporter keeps getting updates.')}</p>
              <div className="flex flex-wrap gap-2">
                <select aria-label="Main complaint" className={`${inputClass} flex-1`} value={mergeTarget} onFocus={loadMergeChoices} onChange={e => setMergeTarget(e.target.value)}><option value="">{t('merge.pick', 'Choose the main complaint…')}</option>{mergeChoices.map(m => <option key={m._id} value={m._id}>{m.complaintId} · {m.title}</option>)}</select>
                <Button variant="secondary" disabled={!mergeTarget || busy} onClick={() => run(() => mergeComplaint(c._id, mergeTarget), 'Complaint merged')}>{t('merge.button', 'Merge')}</Button>
              </div>
            </div>
          )}
          <Conversation complaint={c} staffSide={Boolean(p.canManage || p.canWork || p.canRespond)} onChanged={onChanged} />

          <div>
            <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-800"><History className="h-4 w-4" /> {t('detail.timeline', 'Tracking timeline')}</h4>
            <ol className="space-y-4 border-l-2 border-ink-200 pl-4">
              {data.history.map(h => (
                <li key={h._id} className="relative"><span className="absolute -left-[22px] top-1 h-3 w-3 rounded-full bg-primary-600 ring-4 ring-surface" />
                  <p className="text-sm font-medium text-ink-900">{ACTION_LABELS[h.action] || h.action}{h.toStatus ? ` → ${statusLabel(h.toStatus)}` : ''}{h.toAssignedTo && h.action.startsWith('assign') || h.action === 'reassigned' ? ` (${h.toAssignedTo})` : ''}</p>
                  {h.remarks && <p className="text-sm text-ink-600">{h.remarks}</p>}
                  <p className="text-xs text-ink-400">{h.performedByName}{h.performedByRole ? ` (${h.performedByRole})` : ''} · {formatDateTime(h.createdAt)}</p></li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Modal>
  );
}
