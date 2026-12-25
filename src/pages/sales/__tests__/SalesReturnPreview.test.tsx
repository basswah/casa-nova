import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SalesHistoryPage } from '../SalesHistoryPage';
import { MemoryRouter } from 'react-router-dom';

const { order, line, lines, mutate } = vi.hoisted(() => ({
  order: { id: 'o1', order_date: '2026-12-20', business_date: '2026-12-20', total_usd: 1, total_syp: 1000, status: 'completed', payment_method: 'cash', created_at: '2026-12-20' },
  line: { id: 'l1', so_id: 'o1', product_id: 'p1', quantity: 3, unit_price_usd: 0.333333, unit_price_syp: 333.333333, line_total_usd: 1, line_total_syp: 1000, created_at: '2026-12-20' },
  lines: [] as { id: string; so_id: string; product_id: string; quantity: number; unit_price_usd: number; unit_price_syp: number; line_total_usd: number; line_total_syp: number; created_at: string; product_name_snapshot?: string }[],
  mutate: vi.fn(),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/features/sales/hooks/useSalesOrders', () => ({
  useSalesOrders: () => ({ data: [order] }), useSalesOrdersItems: () => ({ data: new Map([['o1', lines.length ? lines : [line]]]) }),
}));
vi.mock('@/features/sales/hooks/useCreateReturn', () => ({ useCreateReturn: () => ({ mutate, isPending: false }) }));
vi.mock('@/features/inventory/hooks/useProductNames', () => ({ useProductNames: () => ({ data: [{ id: 'p1', name: 'Coffee' }, { id: 'p2', name: 'Tea' }] }) }));
vi.mock('@/features/shared/store/toastSlice', () => ({ useToastStore: () => vi.fn() }));

describe('sales return confirmation', () => {
  it('returns only the clicked line even when another line is selected', () => {
    lines.push(line, { ...line, id: 'l2', product_id: 'p2' });
    try {
      render(<MemoryRouter><SalesHistoryPage /></MemoryRouter>);
      fireEvent.click(screen.getAllByText('$1.00').find(element => element.closest('button'))!.closest('button')!);
      fireEvent.click(screen.getByRole('button', { name: 'common.select: Coffee' }));
      const teaRow = screen.getByText('Tea').closest('tr')!;
      fireEvent.click(within(teaRow).getByRole('button', { name: 'sales.return' }));
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.getByText('Tea')).toBeInTheDocument();
      expect(dialog.queryByText('Coffee')).not.toBeInTheDocument();
    } finally { lines.length = 0; }
  });
  it('shows the full available quantity and stored line refund in both currencies', () => {
    render(<MemoryRouter><SalesHistoryPage /></MemoryRouter>);
    fireEvent.click(screen.getAllByText('$1.00').find(element => element.closest('button'))!.closest('button')!);
    fireEvent.click(screen.getByRole('button', { name: 'sales.return' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Coffee')).toBeInTheDocument();
    expect(dialog.getByRole('spinbutton')).toHaveValue(3);
    expect(dialog.getAllByText('$1.00')).toHaveLength(2);
    expect(dialog.getAllByText('1,000.00 SYP')).toHaveLength(2);
    expect(dialog.getByText('sales.chooseReturnQuantity')).toBeInTheDocument();
    fireEvent.change(dialog.getByRole('spinbutton'), { target: { value: '1' } });
    expect(dialog.getAllByText('$0.33')).toHaveLength(2);
  });

  it('uses the historical name and submits the selected partial quantity', () => {
    lines.push({ ...line, product_name_snapshot: 'Original coffee' });
    mutate.mockClear();
    try {
      render(<MemoryRouter><SalesHistoryPage /></MemoryRouter>);
      fireEvent.click(screen.getAllByText('$1.00').find(element => element.closest('button'))!.closest('button')!);
      expect(screen.getByText('Original coffee')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'sales.return' }));
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.change(dialog.getByRole('spinbutton'), { target: { value: '1' } });
      fireEvent.click(dialog.getByRole('button', { name: 'sales.confirmReturn' }));
      expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
        items: [expect.objectContaining({ item_id: 'l1', quantity: 1 })],
      }), expect.any(Object));
    } finally { lines.length = 0; }
  });
});
