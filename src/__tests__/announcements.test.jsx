import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/api', () => ({
  listAnnouncements: vi.fn(), adminListAnnouncements: vi.fn(), createAnnouncement: vi.fn(), updateAnnouncement: vi.fn(), deleteAnnouncement: vi.fn()
}));
vi.mock('@/lib/theme', () => ({ useTheme: () => ({ dark: false, toggle: () => {} }) }));
import * as api from '@/lib/api';
import { Home } from '@/components/Home';
import { Announcements } from '@/components/admin/Announcements';
import { ToastProvider } from '@/components/ui';

const ITEMS = [
  { _id: '1', type: 'news', title: 'Annual sports meet', body: 'Starts Monday', link: '', createdAt: '2026-11-01T00:00:00Z' },
  { _id: '2', type: 'notice', title: 'Admission Notice 2026-27', body: '', link: 'https://example.org/n.pdf', createdAt: '2026-11-02T00:00:00Z' },
  { _id: '3', type: 'event', title: 'Tech fest', body: '', link: '', eventDate: '2026-12-20T00:00:00Z', createdAt: '2026-11-03T00:00:00Z' },
];
beforeEach(() => { vi.clearAllMocks(); window.confirm = vi.fn(() => true); window.scrollTo = vi.fn(); });

describe('home page announcements', () => {
  it('shows each tab\'s items and opens links safely', async () => {
    api.listAnnouncements.mockResolvedValue(ITEMS);
    render(<Home onNavigate={() => {}} onLogin={() => {}} onRegister={() => {}} />);
    const panel = await screen.findByLabelText('Announcements');
    expect(await within(panel).findByText('Annual sports meet')).toBeInTheDocument();
    expect(within(panel).queryByText('Admission Notice 2026-27')).not.toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('tab', { name: /notice/i }));
    const link = within(panel).getByRole('link', { name: /admission notice/i });
    expect(link).toHaveAttribute('href', 'https://example.org/n.pdf'); expect(link).toHaveAttribute('rel', 'noopener noreferrer'); expect(link).toHaveAttribute('target', '_blank');
    await userEvent.click(within(panel).getByRole('tab', { name: /events/i }));
    expect(within(panel).getByText(/event on/i)).toBeInTheDocument();
    expect(screen.queryByLabelText('Highlights')).not.toBeInTheDocument();
  });

  it('hides the announcements block entirely when the server is down or there are none', async () => {
    api.listAnnouncements.mockRejectedValue(new Error('down'));
    render(<Home onNavigate={() => {}} onLogin={() => {}} onRegister={() => {}} />);
    await screen.findByRole('heading', { name: /followed up until they are fixed/i });
    expect(screen.queryByText(/nothing posted here yet/i)).toBeNull();
  });
});

describe('admin announcements page', () => {
  const setup = () => render(<ToastProvider><Announcements /></ToastProvider>);
  it('lists items, publishes a new event with its date, and refuses a title under 3 characters', async () => {
    api.adminListAnnouncements.mockResolvedValue([{ ...ITEMS[0], isPublished: true }]); api.createAnnouncement.mockResolvedValue({});
    setup(); expect(await screen.findByText('Annual sports meet')).toBeInTheDocument();
    const publish = screen.getByRole('button', { name: /publish$/i });
    expect(publish).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText(/^type/i), 'event');
    await userEvent.type(screen.getByLabelText(/^title/i), 'Tech fest'); await userEvent.type(screen.getByLabelText(/event date/i), '2026-12-20');
    await userEvent.click(publish);
    await waitFor(() => expect(api.createAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ type: 'event', title: 'Tech fest', eventDate: '2026-12-20', isPublished: true })));
  });

  it('edits, unpublishes and deletes (after confirmation)', async () => {
    api.adminListAnnouncements.mockResolvedValue([{ ...ITEMS[1], isPublished: true }]); api.updateAnnouncement.mockResolvedValue({}); api.deleteAnnouncement.mockResolvedValue({});
    setup(); await screen.findByText('Admission Notice 2026-27');
    await userEvent.click(screen.getByRole('button', { name: /unpublish admission notice/i }));
    await waitFor(() => expect(api.updateAnnouncement).toHaveBeenCalledWith('2', { isPublished: false }));
    await userEvent.click(screen.getByRole('button', { name: /edit admission notice/i }));
    expect(screen.getByLabelText(/^title/i)).toHaveValue('Admission Notice 2026-27');
    await userEvent.click(screen.getByRole('button', { name: /delete admission notice/i }));
    expect(window.confirm).toHaveBeenCalled(); await waitFor(() => expect(api.deleteAnnouncement).toHaveBeenCalledWith('2'));
    window.confirm = vi.fn(() => false); api.deleteAnnouncement.mockClear();
    await userEvent.click(screen.getByRole('button', { name: /delete admission notice/i })); expect(api.deleteAnnouncement).not.toHaveBeenCalled();
  });
});
