import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { UsersTable } from '../UsersTable';

describe('UsersTable', () => {
  it('marks accounts without a store profile for review and prevents editing', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <UsersTable users={[{ id: '1', email: 'account@example.com', createdAt: '', lastSignIn: null, profile: null }]}
          loading={false} error={null} onEdit={vi.fn()} onRefresh={vi.fn()} />
      </I18nextProvider>,
    );
    expect(screen.getAllByText(i18n.t('users.missingProfile'), { exact: false }).length).toBeGreaterThan(0);
    for (const button of screen.getAllByRole('button', { name: i18n.t('common.edit') })) expect(button).toBeDisabled();
    expect(screen.queryByText(i18n.t('users.active'))).not.toBeInTheDocument();
  });
});
