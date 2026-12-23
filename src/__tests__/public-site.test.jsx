import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Navbar } from '@/components/Navbar';
import { Home } from '@/components/Home';
import { About } from '@/components/About';

vi.mock('@/lib/api', () => ({ listAnnouncements: vi.fn().mockResolvedValue([]) }));
vi.mock('@/lib/theme', () => ({ useTheme: () => ({ dark: false, toggle: () => {} }) }));

describe('public pages', () => {
  it('shows the Campus Care name and the Login / Register actions in the header', async () => {
    const onLogin = vi.fn(); const onRegister = vi.fn(); const onNavigate = vi.fn();
    render(<Navbar current="home" onNavigate={onNavigate} onLogin={onLogin} onRegister={onRegister} />);
    expect(screen.getByRole('button', { name: 'Campus Care home' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Rajkiya|राजकीय/);
    await userEvent.click(screen.getByRole('button', { name: 'Login' })); await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(onLogin).toHaveBeenCalledOnce(); expect(onRegister).toHaveBeenCalledOnce();
    await userEvent.click(screen.getAllByRole('button', { name: 'About' })[0]); expect(onNavigate).toHaveBeenCalledWith('about');
    expect(screen.getAllByRole('button', { name: 'Home' })[0]).toHaveAttribute('aria-current', 'page');
  });

  it('home page: services and portal actions, with no ticker and no made-up statistics', async () => {
    const onLogin = vi.fn(); const onRegister = vi.fn(); const onNavigate = vi.fn();
    render(<Home onNavigate={onNavigate} onLogin={onLogin} onRegister={onRegister} />);
    expect(screen.queryByLabelText('Highlights')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /followed up until they are fixed/i })).toBeInTheDocument();
    expect(screen.getByText('Food')).toBeInTheDocument(); expect(screen.queryByRole('button', { name: /food/i })).toBeNull(); // service list is informational only
    const portal = screen.getByLabelText('Complaint portal');
    await userEvent.click(portal.querySelector('button')); expect(onLogin).toHaveBeenCalledOnce();
    expect(document.querySelector('img')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /new student\? register/i })); expect(onRegister).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toMatch(/5000\+|98%|Satisfaction|Alex Smith|123 University/i);
  });

  it('about page has no placeholder team, address or statistics', () => {
    render(<About onNavigate={() => {}} />);
    expect(screen.getByRole('heading', { name: /about campus care/i })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/5000\+|98%|Alex Smith|123 University|\+1 \(800\)|support@campuscare\.com/i);
  });
});

describe('legal pages', () => {
  it('privacy, terms and contact render and the footer links to them', async () => {
    const { PrivacyPolicy, Terms, Contact } = await import('@/components/LegalPages');
    const { SiteFooter } = await import('@/components/Navbar');
    const onNavigate = vi.fn();
    const { unmount } = render(<SiteFooter onNavigate={onNavigate} />);
    for (const [name, id] of [['Privacy', 'privacy'], ['Terms', 'terms'], ['Contact', 'contact']]) { await userEvent.click(screen.getByRole('button', { name })); expect(onNavigate).toHaveBeenLastCalledWith(id); }
    unmount();
    render(<PrivacyPolicy />); expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument(); expect(screen.getByText(/never sent by SMS/i)).toBeInTheDocument();
    render(<Terms />); expect(screen.getByRole('heading', { name: 'Terms of Use' })).toBeInTheDocument();
    render(<Contact onNavigate={onNavigate} />); expect(screen.getByRole('heading', { name: 'Contact' })).toBeInTheDocument(); expect(screen.getByText(/has not added contact details yet/i)).toBeInTheDocument();
  });
});
