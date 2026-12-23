import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CategoryManager } from '../CategoryManager';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('category deletion', () => {
  it('keeps the category draft when saving fails', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    render(<CategoryManager open onClose={vi.fn()} onAdd={onAdd} onUpdate={vi.fn()}
      onDelete={vi.fn()} categories={[]} />);
    const input = screen.getByRole('textbox', { name: 'inventory.category' });
    await user.type(input, 'Coffee');
    await user.click(screen.getByRole('button', { name: 'common.add' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(input).toHaveValue('Coffee');
    await user.click(screen.getByRole('button', { name: 'common.add' }));
    await waitFor(() => expect(input).toHaveValue(''));
  });
  it('keeps the confirmation open after failure and allows retry', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockRejectedValueOnce(new Error('Delete failed')).mockResolvedValueOnce(undefined);
    render(<CategoryManager open onClose={vi.fn()} onAdd={vi.fn()} onUpdate={vi.fn()}
      onDelete={onDelete} categories={[{ id: 'cat-1', name: 'Coffee', created_at: '2026-12-20' }]} />);
    await user.click(screen.getByRole('button', { name: 'common.delete: Coffee' }));
    const confirmation = screen.getByRole('dialog', { name: 'common.deleteConfirmTitle' });
    await user.click(within(confirmation).getByRole('button', { name: 'common.delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Delete failed');
    await user.click(within(confirmation).getByRole('button', { name: 'common.delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'common.deleteConfirmTitle' })).not.toBeInTheDocument());
    expect(onDelete).toHaveBeenCalledTimes(2);
    expect(onDelete).toHaveBeenCalledWith('cat-1');
  });
});
