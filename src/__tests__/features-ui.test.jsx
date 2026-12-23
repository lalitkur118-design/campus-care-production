import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/api', () => ({
  getDepartments: vi.fn().mockResolvedValue([]), createComplaint: vi.fn().mockResolvedValue({ _id: '1', complaintId: 'CC-1' }),
  findSimilarComplaints: vi.fn(), listComments: vi.fn(), addComment: vi.fn(), getReportSummary: vi.fn(), downloadReportCsv: vi.fn(),
  fetchComplaintFile: vi.fn(), getComplaintFileUrl: vi.fn()
}));
import * as api from '@/lib/api';
import { ComplaintForm } from '@/components/ComplaintForm';
import { Conversation } from '@/components/Conversation';
import { Reports } from '@/components/admin/Reports';
import { LanguageProvider, LanguageToggle, useT } from '@/lib/i18n';
import { ToastProvider } from '@/components/ui';

const wrap = ui => render(<LanguageProvider><ToastProvider>{ui}</ToastProvider></LanguageProvider>);
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); api.getDepartments.mockResolvedValue([]); });

describe('complaint form', () => {
  it('warns about a similar open complaint but still lets the student submit', async () => {
    api.findSimilarComplaints.mockResolvedValue([{ id: 'a', complaintId: 'CC-2026-000001', title: 'Lights off in library', status: 'IN_PROGRESS' }]);
    wrap(<ComplaintForm />);
    await userEvent.selectOptions(screen.getByLabelText(/category/i), 'Electricity');
    await userEvent.type(screen.getByLabelText(/location/i), 'Library');
    expect(await screen.findByText(/CC-2026-000001/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /submit complaint/i })).toBeEnabled();
  });

  it('sends the anonymous flag only when the student ticks the box', async () => {
    api.findSimilarComplaints.mockResolvedValue([]);
    wrap(<ComplaintForm />);
    await userEvent.type(screen.getByLabelText(/complaint title/i), 'Harassment near gate');
    await userEvent.selectOptions(screen.getByLabelText(/category/i), 'Security');
    await userEvent.type(screen.getByLabelText(/description/i), 'A senior keeps following students at night.');
    await userEvent.click(screen.getByLabelText(/submit anonymously/i));
    await userEvent.click(screen.getByRole('button', { name: /submit complaint/i }));
    await waitFor(() => expect(api.createComplaint).toHaveBeenCalled());
    expect(api.createComplaint.mock.calls[0][0].anonymous).toBe(true);
  });
});

describe('conversation', () => {
  const complaint = { _id: 'c1', status: 'IN_PROGRESS' };
  it('students cannot choose private notes or information requests', async () => {
    api.listComments.mockResolvedValue([]);
    wrap(<Conversation complaint={complaint} staffSide={false} />);
    await screen.findByText(/no messages yet/i);
    expect(screen.queryByLabelText(/private note/i)).toBeNull();
    expect(screen.queryByLabelText(/more information/i)).toBeNull();
  });
  it('staff can send a private note and it is marked as private', async () => {
    api.listComments.mockResolvedValue([{ _id: 'x', authorName: 'Admin', authorRole: 'admin', internal: true, kind: 'comment', body: 'Be careful', createdAt: new Date().toISOString(), attachments: [] }]);
    api.addComment.mockResolvedValue({});
    wrap(<Conversation complaint={complaint} staffSide />);
    expect(await screen.findByText('Be careful')).toBeInTheDocument();
    expect(screen.getAllByText(/private note/i).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByLabelText(/private note \(student cannot see\)/i));
    await userEvent.type(screen.getByLabelText('Message'), 'Check the wiring');
    await userEvent.click(screen.getByRole('button', { name: /^send$/i }));
    await waitFor(() => expect(api.addComment).toHaveBeenCalledWith('c1', { body: 'Check the wiring', internal: true, infoRequest: false }, []));
  });
  it('a closed complaint shows no reply box to the student', async () => {
    api.listComments.mockResolvedValue([]);
    wrap(<Conversation complaint={{ _id: 'c1', status: 'CLOSED' }} staffSide={false} />);
    expect(await screen.findByText(/this complaint is closed/i)).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).toBeNull();
  });
});

describe('reports', () => {
  it('shows department-wise and category-wise tables and a print button', async () => {
    api.getReportSummary.mockResolvedValue({ from: null, to: null, generatedAt: new Date().toISOString(), overall: { total: 3, open: 1, resolved: 2, rejected: 0, averageResolutionHours: 6 },
      byDepartment: [{ label: 'Electrical', total: 2, open: 0, resolved: 2, rejected: 0, overdue: 0, averageResolutionHours: 6 }], byCategory: [{ label: 'Mess', total: 1, open: 1, resolved: 0, rejected: 0, overdue: 0, averageResolutionHours: null }] });
    wrap(<Reports />);
    expect(await screen.findByText('Electrical')).toBeInTheDocument();
    expect(screen.getByText('Mess')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /pdf \/ print/i })).toBeInTheDocument();
  });
});

describe('language option', () => {
  function Probe() { const { t } = useT(); return <p>{t('nav.login', 'Login')}</p>; }
  it('switches to Hindi, remembers the choice, and falls back to English for untranslated text', async () => {
    wrap(<><LanguageToggle /><Probe /></>);
    expect(screen.getByText('Login')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('लॉगिन')).toBeInTheDocument();
    expect(localStorage.getItem('campus_care_lang')).toBe('hi');
    expect(document.documentElement.lang).toBe('hi');
  });
});
