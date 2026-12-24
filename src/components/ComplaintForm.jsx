
import { useEffect, useState } from 'react';
import { Send, ImagePlus, X, AlertTriangle, EyeOff } from 'lucide-react';
import { Card, Button, Field, inputClass, ErrorNote, PageHeader, useToast } from '@/components/ui';
import { createComplaint, getDepartments, findSimilarComplaints } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { CATEGORIES, LOCATIONS, statusLabel } from '@/lib/utils';

const MAX_FILES = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function ImagePicker({ files, setFiles, error, setError }) {
  function add(list) {
    const next = [...files];

    for (const f of list) {
      if (!TYPES.includes(f.type)) {
        return setError('Only JPEG, PNG or WebP images are allowed.');
      }

      if (f.size > MAX_BYTES) {
        return setError('Each image must be 5 MB or smaller.');
      }

      if (next.length >= MAX_FILES) {
        return setError(`You can attach up to ${MAX_FILES} images.`);
      }

      next.push(f);
    }

    setError('');
    setFiles(next);
  }

  return (
    <div>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-ink-300 px-4 py-3 text-sm text-ink-600 hover:bg-ink-50">
        <ImagePlus className="h-4 w-4" />
        Attach images (up to {MAX_FILES}, 5 MB each)

        <input
          type="file"
          accept={TYPES.join(',')}
          multiple
          className="sr-only"
          onChange={e => {
            add([...e.target.files]);
            e.target.value = '';
          }}
        />
      </label>

      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li
              key={`${f.name}${i}`}
              className="flex items-center gap-1 rounded-full bg-ink-100 px-3 py-1 text-xs text-ink-700"
            >
              {f.name}
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                onClick={() => setFiles(files.filter((_, j) => j !== i))}
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2">
        <ErrorNote>{error}</ErrorNote>
      </div>
    </div>
  );
}

export function SimilarComplaints({ category, location }) {
  const { t } = useT();
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (!category || location.trim().length < 2) {
      setItems([]);
      return undefined;
    }

    let live = true;

    const timer = setTimeout(() => {
      findSimilarComplaints(category, location.trim())
        .then(list => {
          if (live) setItems(list);
        })
        .catch(() => {
          if (live) setItems([]);
        });
    }, 400);

    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [category, location]);

  if (!items.length) return null;

  return (
    <div
      role="status"
      className="rounded-xl border border-warning-600/30 bg-warning-100 p-4 text-sm text-ink-800"
    >
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4" />
        {t('form.similarTitle', 'A similar complaint is already open for this place')}
      </p>

      <ul className="mt-2 space-y-1">
        {items.map(i => (
          <li key={i.id}>
            <span className="font-medium">{i.complaintId}</span>
            {' · '}
            {i.title}
            <span className="text-ink-500">
              {' '}({statusLabel(i.status)})
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-2 text-xs text-ink-600">
        {t(
          'form.similarHelp',
          'If this is the same problem you may not need a new complaint. You can still submit it.'
        )}
      </p>
    </div>
  );
}

export function ComplaintForm({ presetCategory = '', onCreated }) {
  const toast = useToast();
  const { t } = useT();

  const [form, setForm] = useState({
    title: '',
    category: presetCategory,
    department: '',
    location: '',
    description: '',
    priority: 'medium',
    anonymous: false
  });

  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [departments, setDepartments] = useState([]);

  useEffect(() => {
    getDepartments().then(setDepartments).catch(() => {});
  }, []);

  const set = key => e =>
    setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');

    if (form.title.trim().length < 4) {
      return setError('Give the complaint a title of at least 4 characters.');
    }

    if (!form.category) {
      return setError('Choose a category.');
    }

    // Location is mandatory
    if (!form.location.trim()) {
      return setError('Enter the complaint location.');
    }

    if (form.description.trim().length < 10) {
      return setError('Describe the issue in at least 10 characters.');
    }

    setBusy(true);

    try {
      const c = await createComplaint(
        {
          ...form,
          title: form.title.trim(),
          location: form.location.trim(),
          description: form.description.trim()
        },
        files
      );

      toast(`Complaint ${c.complaintId} submitted`);
      onCreated?.(c);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={t('form.title', 'New complaint')}
        subtitle={t(
          'form.subtitle',
          'Tell us what is wrong and where. You will be notified at every step.'
        )}
      />

      <Card className="p-5 md:p-6">
        <form onSubmit={submit} className="space-y-4">
          <Field
            label={t('form.complaintTitle', 'Complaint title')}
            required
          >
            <input
              className={inputClass}
              maxLength={160}
              value={form.title}
              onChange={set('title')}
              placeholder={t('form.titlePlaceholder', 'Briefly describe the issue')}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('form.category', 'Category')}
              required
            >
              <select
                className={inputClass}
                value={form.category}
                onChange={set('category')}
              >
                <option value="">{t('form.select', 'Select…')}</option>
                {CATEGORIES.map(c => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>

            <Field label={t('form.department', 'Department')}>
              <select
                className={inputClass}
                value={form.department}
                onChange={set('department')}
              >
                <option value="">
                  {t('form.anyDepartment', 'Not sure / any')}
                </option>
                {departments.map(d => (
                  <option key={d._id}>{d.name}</option>
                ))}
              </select>
            </Field>

            {/* Mandatory Location Field */}
            <Field
              label={t('form.location', 'Location')}
              required
            >
              <input
                type="text"
                required
                list="cc-locations"
                className={inputClass}
                value={form.location}
                onChange={set('location')}
                placeholder={t(
                  'form.locationPlaceholder',
                  'Block, room or area'
                )}
              />

              <datalist id="cc-locations">
                {LOCATIONS.map(l => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </Field>

            <Field label={t('form.priority', 'Priority')}>
              <select
                className={inputClass}
                value={form.priority}
                onChange={set('priority')}
              >
                <option value="low">{t('priority.low', 'Low')}</option>
                <option value="medium">{t('priority.medium', 'Medium')}</option>
                <option value="high">
                  {t('form.priorityHigh', 'High (safety or urgent)')}
                </option>
              </select>
            </Field>
          </div>

          <SimilarComplaints
            category={form.category}
            location={form.location}
          />

          <Field
            label={t('form.description', 'Description')}
            required
          >
            <textarea
              className={`${inputClass} min-h-32`}
              maxLength={5000}
              value={form.description}
              onChange={set('description')}
              placeholder={t(
                'form.descriptionPlaceholder',
                'What happened, since when, and how it affects you'
              )}
            />
          </Field>

          <ImagePicker
            files={files}
            setFiles={setFiles}
            error={fileError}
            setError={setFileError}
          />

          <div className="rounded-xl border border-ink-200 p-3">
            <label className="flex items-start gap-2 text-sm font-medium text-ink-800">
              <input
                type="checkbox"
                className="mt-1"
                checked={form.anonymous}
                onChange={e =>
                  setForm({ ...form, anonymous: e.target.checked })
                }
              />

              <span className="flex items-center gap-1">
                <EyeOff className="h-4 w-4" />
                {t(
                  'form.anonymous',
                  'Submit anonymously (hide my name from staff)'
                )}
              </span>
            </label>

            <p className="mt-1 pl-6 text-xs text-ink-500">
              {t(
                'form.anonymousHelp',
                'Staff and other people will not see who you are. An administrator can still see it to prevent misuse. Only a few anonymous complaints are allowed per day. Do not write your name in the description or photos.'
              )}
            </p>
          </div>

          <ErrorNote>{error}</ErrorNote>

          <Button type="submit" disabled={busy}>
            <Send className="h-4 w-4" />
            {busy
              ? t('form.submitting', 'Submitting…')
              : t('form.submit', 'Submit complaint')}
          </Button>
        </form>
      </Card>
    </div>
  );
}
