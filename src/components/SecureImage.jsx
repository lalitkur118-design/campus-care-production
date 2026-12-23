import { useEffect, useState } from 'react';
import { fetchComplaintFile, getComplaintFileUrl } from '@/lib/api';

export function SecureImage({ complaintId, file }) {
  const [url, setUrl] = useState(null); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let revoked = false; let objectUrl;
    // Object storage: the API authorises first and hands out a short-lived signed URL. Local storage: the API streams the bytes.
    getComplaintFileUrl(complaintId, file.filename).then(r => r?.url ? r.url : fetchComplaintFile(complaintId, file.filename).then(blob => { objectUrl = URL.createObjectURL(blob); return objectUrl; }))
      .then(src => { if (!revoked) setUrl(src); }).catch(() => setFailed(true));
    return () => { revoked = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [complaintId, file.filename]);
  if (failed) return <div className="flex h-24 w-24 items-center justify-center rounded-lg bg-ink-100 text-xs text-ink-500">Unavailable</div>;
  if (!url) return <div className="h-24 w-24 animate-pulse rounded-lg bg-ink-100" />;
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={file.originalName || 'Attachment'} className="h-24 w-24 rounded-lg border border-ink-200 object-cover" /></a>;
}
