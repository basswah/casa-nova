import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SettlementReviewDialog } from '../SettlementReviewDialog';

it('requires explicit confirmation and allows cancellation', async () => {
  const confirm = vi.fn();
  const close = vi.fn();
  const user = userEvent.setup();
  render(<SettlementReviewDialog open supplier="Supplier" usd={12.5} syp={150000} items={['Lamp']}
    onClose={close} onConfirm={confirm} />);
  expect(screen.getByText('Lamp')).toBeInTheDocument();
  expect(confirm).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: /cancel/i }));
  expect(close).toHaveBeenCalledOnce();
  await user.click(screen.getByRole('button', { name: /confirm/i }));
  expect(confirm).toHaveBeenCalledOnce();
});
