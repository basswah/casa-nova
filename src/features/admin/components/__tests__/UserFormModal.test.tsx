import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { UserFormModal } from '../UserFormModal';
import type { AdminUser } from '@/types/user-management';

const admin: AdminUser = { id: 'a', email: 'admin@example.com', createdAt: '', lastSignIn: null,
  profile: { id: 'a', email: 'admin@example.com', display_name: 'Admin', role: 'admin', is_active: true, created_at: '', updated_at: '' } };

describe('protected admin editing', () => {
  it('explains why an admin cannot be demoted or disabled', () => {
    render(<QueryClientProvider client={new QueryClient()}><I18nextProvider i18n={i18n}>
      <UserFormModal editUser={admin} onClose={vi.fn()} onSaved={vi.fn()} />
    </I18nextProvider></QueryClientProvider>);
    expect(screen.getByLabelText(i18n.t('users.role'))).toBeDisabled();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText(i18n.t('users.protectedAdmin'))).toBeInTheDocument();
  });
});
