import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeToggle } from '@/components/Navbar';
import { initTheme } from '@/lib/theme';

describe('dark mode', () => {
  it('starts light by default, then toggles to dark and remembers the choice', async () => {
    render(<ThemeToggle />);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: /dark mode/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true); expect(localStorage.getItem('campus_care_theme')).toBe('dark');
    await userEvent.click(screen.getByRole('button', { name: /light mode/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
  it('restores a saved preference', () => { localStorage.setItem('campus_care_theme', 'dark'); initTheme(); expect(document.documentElement.classList.contains('dark')).toBe(true); });
});
