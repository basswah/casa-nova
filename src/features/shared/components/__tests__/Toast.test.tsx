import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ToastContainer } from '../Toast';
import { useToastStore } from '@/features/shared/store/toastSlice';

describe('toast announcements', () => {
  it('announces errors without moving focus and provides a named close button', async () => {
    const user = userEvent.setup();
    render(<><input aria-label="Search" /><ToastContainer /></>);
    const search = screen.getByRole('textbox', { name: 'Search' });
    await user.click(search);
    act(() => useToastStore.getState().addToast('Save failed', 'error'));
    expect(screen.getByRole('alert')).toHaveTextContent('Save failed');
    expect(search).toHaveFocus();
    await user.click(screen.getByRole('button', { name: /close|إغلاق/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
