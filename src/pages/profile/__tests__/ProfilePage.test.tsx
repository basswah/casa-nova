import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProfilePage } from '../ProfilePage';
import { formatStoreDisplayDate } from '@/lib/display-date';

const state = vi.hoisted(() => ({
  profile: { display_name: 'Test User', role: 'admin', created_at: '2026-11-04T00:00:00Z' } as
    { display_name: string; role: string; created_at: string } | null,
  error: null as Error | null,
  refresh: vi.fn(),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'ar' } }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ user: { email: 'test@example.com' }, loading: false, signOut: vi.fn() }) }));
vi.mock('@/features/admin/hooks/useUsers', () => ({ useProfile: () => ({ ...state, loading: false }) }));

describe('profile account details', () => {
  it('formats the date in the interface language', () => {
    render(<ProfilePage />);
    expect(screen.getAllByText(formatStoreDisplayDate('2026-11-04T00:00:00Z', 'ar')).length).toBeGreaterThan(0);
  });
  it('offers retry on a failed profile read without inventing a role', () => {
    state.profile = null;
    state.error = new Error('offline');
    render(<ProfilePage />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.retry' })).toBeInTheDocument();
    state.error = null;
  });
});
