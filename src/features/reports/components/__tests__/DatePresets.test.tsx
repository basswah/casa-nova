import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DatePresets } from '../DatePresets';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/features/reports/hooks/useReports', () => ({
  useAvailableMonths: () => ({ data: [{ year: 2025, month: 1 }, { year: 2025, month: 12 }] }),
}));

describe('report month selection', () => {
  it.each([
    ['reports.january', '2025-01-01', '2025-01-31'],
    ['reports.december', '2025-12-01', '2025-12-31'],
  ])('selects %s using the database month number', (month, start, end) => {
    const change = vi.fn();
    render(<DatePresets value={{ start: '2025-01-01', end: '2025-01-01' }} onChange={change} />);
    fireEvent.click(screen.getByRole('button', { name: 'reports.customRange' }));
    fireEvent.click(screen.getByRole('button', { name: 'reports.byMonth' }));
    fireEvent.click(screen.getByRole('button', { name: '2025' }));
    fireEvent.click(screen.getByRole('button', { name: month }));
    fireEvent.click(screen.getByRole('button', { name: /reports.viewMonth/ }));
    expect(change).toHaveBeenCalledWith({ start, end });
  });
});

it('applies arbitrary dates and rejects reversed ranges', () => {
  const change = vi.fn();
  render(<DatePresets value={{ start: '2025-01-01', end: '2025-01-01' }} onChange={change} />);
  fireEvent.click(screen.getByRole('button', { name: 'reports.customRange' }));
  fireEvent.change(screen.getByLabelText('reports.startDate'), { target: { value: '2025-02-10' } });
  expect(screen.getByRole('button', { name: 'reports.apply' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('reports.endDate'), { target: { value: '2025-03-04' } });
  fireEvent.click(screen.getByRole('button', { name: 'reports.apply' }));
  expect(change).toHaveBeenCalledWith({ start: '2025-02-10', end: '2025-03-04' });
});
