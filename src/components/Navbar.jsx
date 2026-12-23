import { useState } from 'react';
import { Menu, X, Sun, Moon } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { useT, LanguageToggle } from '@/lib/i18n';

export function ThemeToggle({ className = '' }) {
  const { dark, toggle } = useTheme();
  return <button type="button" onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} className={`rounded-lg p-2 ${className || 'text-ink-600 hover:bg-ink-100'}`}>{dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>;
}

const NAV_ITEMS = [{ id: 'home', label: 'Home' }, { id: 'about', label: 'About' }];

// Public (logged-out) header + navigation. Signed-in users get the sidebar layout in AppShell.
export function Navbar({ current, onNavigate, onLogin, onRegister, signedIn = false }) {
  const { t } = useT(); const [mobileOpen, setMobileOpen] = useState(false);
  const go = id => { onNavigate(id); setMobileOpen(false); };
  return (
    <header>
      <nav className="sticky top-0 z-50 border-b border-ink-200/70 bg-ink-50/80 text-ink-900 backdrop-blur" aria-label="Main">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 md:px-6">
          <button type="button" onClick={() => go('home')} className="whitespace-nowrap py-3 text-base font-bold tracking-wide sm:text-lg" aria-label="Campus Care home">Campus Care</button>
          <div className="hidden flex-1 items-center lg:flex">
            {NAV_ITEMS.map(item => <button key={item.id} onClick={() => go(item.id)} aria-current={current === item.id ? 'page' : undefined} className={`px-4 py-3.5 text-sm font-medium uppercase tracking-wide transition-colors hover:bg-ink-100 ${current === item.id ? 'bg-ink-100 shadow-[inset_0_-3px_0_#fff]' : ''}`}>{t(`nav.${item.id}`, item.label)}</button>)}
          </div>
          <button aria-label="Menu" aria-expanded={mobileOpen} className="rounded p-2 hover:bg-ink-100 lg:hidden" onClick={() => setMobileOpen(!mobileOpen)}>{mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <div className="flex items-center gap-1 py-2 sm:gap-2">
            <LanguageToggle /><ThemeToggle />
            {!signedIn && <button onClick={onRegister} className="hidden rounded-full border border-ink-300 sm:block px-4 py-1.5 text-sm font-medium hover:bg-ink-100">{t('nav.register', 'Register')}</button>}
            <button onClick={onLogin} className="rounded-full bg-primary-600 px-3.5 py-1.5 text-sm font-semibold text-on-primary hover:bg-primary-700 sm:px-4">{signedIn ? t('nav.dashboard', 'Dashboard') : t('nav.login', 'Login')}</button>
          </div>
        </div>
        {mobileOpen && (
          <div className="border-t border-ink-200 bg-surface lg:hidden">
            {NAV_ITEMS.map(item => <button key={item.id} onClick={() => go(item.id)} aria-current={current === item.id ? 'page' : undefined} className={`block w-full px-5 py-3 text-left text-sm font-medium uppercase tracking-wide ${current === item.id ? 'bg-ink-100' : 'hover:bg-ink-100'}`}>{t(`nav.${item.id}`, item.label)}</button>)}
          </div>
        )}
      </nav>
    </header>
  );
}

export function SiteFooter({ onNavigate }) {
  return (
    <footer className="border-t border-ink-200 bg-surface text-sm text-ink-600">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-6 py-5 md:flex-row">
        <p>&copy; {new Date().getFullYear()} Campus Care</p>
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">{[...NAV_ITEMS, { id: 'privacy', label: 'Privacy' }, { id: 'terms', label: 'Terms' }, { id: 'contact', label: 'Contact' }].map(i => <button key={i.id} onClick={() => { onNavigate(i.id); }} className="hover:text-ink-900 hover:underline">{i.label}</button>)}</div>
      </div>
    </footer>
  );
}
