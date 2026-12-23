import { describe, it, expect, vi } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '@/App';

vi.mock('@/lib/auth', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({ loading: false, profile: { role: 'student', name: 'Riya', email: 'r@recb.ac.in' }, mustChangePassword: false, logout: vi.fn() })
}));

describe('back button when signed in', () => {
  it('Back from the dashboard shows the home page while signed in, with a Go to dashboard button', async () => {
    render(<App />);
    expect(document.body.textContent).not.toMatch(/followed up until they are fixed/i);
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(document.body.textContent).toMatch(/followed up until they are fixed/i);
    expect(screen.queryByRole('button', { name: /register/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Go to dashboard' }));
    expect(document.body.textContent).not.toMatch(/followed up until they are fixed/i);
  });
});
