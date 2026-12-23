import { SERVICE_META } from '@/lib/utils';
import { Announcements, useAnnouncements } from '@/components/Announcements';
import { useT } from '@/lib/i18n';

const SERVICES = [
  { id: 'water', examples: 'Leaking tap, no supply, dirty tank' },
  { id: 'food', examples: 'Mess quality, hygiene, timings' },
  { id: 'electricity', examples: 'Fan, light, socket, power cut' },
  { id: 'maintenance', examples: 'Furniture, doors, cleaning, repairs' }
];

export function Home({ onLogin, onRegister, signedIn = false }) {
  const { t } = useT();
  const announcements = useAnnouncements();
  return (
    <div className="overflow-hidden">
      <section className="cc-hero relative px-5 pb-20 pt-20 text-center md:pb-28 md:pt-32">
        <h1 className="mx-auto max-w-3xl text-4xl font-bold leading-[1.05] tracking-tight text-ink-900 md:text-6xl lg:text-7xl">{t('home.title', 'Campus problems, followed up until they are fixed.')}</h1>
        <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-ink-600 md:text-lg">{t('home.lead', 'Report a water, food, electricity or maintenance issue in a minute. See who is handling it and get a message at every step.')}</p>
        <div aria-label="Complaint portal" className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <button onClick={onLogin} className="rounded-full bg-primary-600 px-8 py-3 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600">{signedIn ? t('home.toDashboard', 'Go to dashboard') : t('nav.login', 'Login')}</button>
          {!signedIn && <button onClick={onRegister} className="rounded-full border border-ink-300 px-7 py-3 text-sm font-semibold text-ink-900 transition-colors hover:bg-ink-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900">{t('home.register', 'New student? Register')}</button>}
        </div>
        {!signedIn && <p className="mt-4 text-sm text-ink-500">{t('home.note', 'Registration needs your college email and roll number.')}</p>}
      </section>

      <section className="mx-auto max-w-4xl px-5 pb-20" aria-labelledby="report-heading">
        <h2 id="report-heading" className="text-2xl font-bold tracking-tight text-ink-900 md:text-3xl">{t('home.reportAbout', 'What do you want to report?')}</h2>
        <p className="mt-2 text-ink-600">{t('home.reportHint', 'You can report any of these after you log in.')}</p>
        <ul className="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-ink-100/50">
          {SERVICES.map((s, i) => {
            const meta = SERVICE_META[s.id]; const Icon = meta.icon;
            return (
              <li key={s.id} className={i ? 'border-t border-white/10' : ''}>
                <div className="flex w-full items-center gap-4 px-5 py-5 text-left md:px-6">
                  <Icon className="h-6 w-6 shrink-0 text-primary-600" aria-hidden="true" />
                  <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                    <span className="block text-xl font-semibold text-ink-900 sm:w-56 sm:shrink-0">{meta.label}</span>
                    <span className="mt-0.5 block text-sm text-ink-500 sm:mt-0 sm:text-base">{s.examples}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {announcements?.length > 0 && <section className="mx-auto max-w-4xl px-5 pb-16"><Announcements items={announcements} /></section>}
    </div>
  );
}
