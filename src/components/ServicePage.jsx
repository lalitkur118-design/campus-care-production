import { Card, Button } from '@/components/ui';
import { SERVICE_META } from '@/lib/utils';
import { FileText } from 'lucide-react';

const DESCRIPTIONS = {
  water: 'Leaks, low pressure, drinking-water quality and supply interruptions across hostels and blocks.',
  food: 'Mess hygiene, food quality, timings and cafeteria concerns.',
  electricity: 'Power cuts, faulty fittings, lighting and electrical safety hazards.',
  maintenance: 'Repairs, furniture, plumbing, cleaning and general upkeep of campus facilities.',
};

// Public information page for a service area. Complaints are filed from the signed-in dashboard.
export function ServicePage({ type, onLogin }) {
  const meta = SERVICE_META[type];
  const Icon = meta.icon;
  return (
    <div className="animate-fade-in">
      <section className="cc-hero border-b border-ink-200 px-6 py-14 text-center">
        <Icon className="mx-auto mb-3 h-10 w-10 text-primary-600" />
        <h1 className="text-3xl font-bold tracking-tight text-ink-900 md:text-4xl">{meta.label} Complaints</h1>
        <p className="mx-auto mt-2 max-w-xl text-ink-600">{DESCRIPTIONS[type]}</p>
      </section>
      <div className="mx-auto max-w-3xl px-6 py-8">
        <Card className="p-6 text-center">
          <FileText className={`mx-auto mb-3 h-8 w-8 ${meta.color}`} />
          <h2 className="text-base font-semibold text-ink-900">Report a {meta.label.toLowerCase()} issue</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">Sign in with your college account to file a complaint, attach photos and follow it through to resolution.</p>
          <Button className="mt-4" onClick={onLogin}>Login to submit a complaint</Button>
        </Card>
      </div>
    </div>
  );
}
