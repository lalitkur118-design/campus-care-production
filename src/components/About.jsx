import { SERVICE_META } from '@/lib/utils';

export function About({ onNavigate }) {
  return (
    <div className="animate-fade-in">
      <div className="cc-hero border-b border-ink-200 px-6 py-14 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-ink-900 md:text-4xl">About Campus Care</h1>
        <p className="mx-auto mt-2 max-w-2xl text-ink-600">The complaint management and tracking portal.</p>
      </div>
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-8 text-sm leading-relaxed text-ink-700 md:text-base">
        <section>
          <h2 className="mb-3 border-b border-ink-200 pb-1.5 text-xl font-bold tracking-tight text-brand-text">What it does</h2>
          <p>Campus Care lets students report problems with water, food, electricity and maintenance on campus and follow each complaint until it is resolved. Administrators review complaints and assign them to the responsible staff, who accept, work on and resolve them. Students are notified at every step and can rate the outcome or reopen a complaint that is not fixed.</p>
        </section>
        <section>
          <h2 className="mb-3 border-b border-ink-200 pb-1.5 text-xl font-bold tracking-tight text-brand-text">Who can use it</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li><strong>Students</strong> register with their college email (<span className="font-mono text-sm">name.branch.number@recb.ac.in</span>) and roll number, and confirm the code sent to their email. The account is active immediately.</li>
            <li><strong>Faculty</strong> register with their college email on the college domain and their faculty ID, and confirm the code sent to their email. They can report problems the same way students do.</li>
            <li><strong>Staff and administrators</strong> receive their accounts from the college administrator.</li>
          </ul>
        </section>
        <section>
          <h2 className="mb-3 border-b border-ink-200 pb-1.5 text-xl font-bold tracking-tight text-brand-text">Services</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {['water', 'food', 'electricity', 'maintenance'].map(type => { const meta = SERVICE_META[type]; const Icon = meta.icon; return (
              <button key={type} onClick={() => onNavigate(type)} className="flex items-center gap-3 rounded-lg border border-ink-200 bg-surface p-3 text-left hover:shadow-md">
                <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${meta.light} ${meta.color}`}><Icon className="h-5 w-5" /></span>
                <span className="font-semibold text-ink-900">{meta.label}</span>
              </button>
            ); })}
          </div>
        </section>
      </div>
    </div>
  );
}
