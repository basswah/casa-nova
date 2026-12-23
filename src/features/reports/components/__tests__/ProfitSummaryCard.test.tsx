import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { ProfitSummaryCard } from '../ProfitSummaryCard';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

describe('ProfitSummaryCard', () => {
  const renderCard = (props = {}) => {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nextProvider i18n={i18n}>
          <ProfitSummaryCard loading={false} {...props} />
        </I18nextProvider>
      </QueryClientProvider>
    );
  };

  it('shows loading state', () => {
    renderCard({ loading: true });
    expect(document.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('shows no data when data is undefined', () => {
    renderCard({ data: undefined });
    expect(screen.getAllByText('0.00').length).toBeGreaterThan(0);
  });

  it('displays positive profit in green', () => {
    renderCard({ data: { profitUsd: 500.00 } });
    const usdEl = screen.getByText('500.00');
    expect(usdEl).toHaveClass('text-status-success');
  });

  it('displays negative profit in red', () => {
    renderCard({ data: { profitUsd: -100.00 } });
    const usdElements = screen.getAllByText(/100\.00/);
    expect(usdElements.some((element) => element.classList.contains('text-status-danger'))).toBe(true);
  });

  it('displays card title', () => {
    renderCard();
    expect(screen.getByText(i18n.t('reports.profit', 'Profit'))).toBeInTheDocument();
  });

  it('does not present unknown cost as zero profit', () => {
    renderCard({ data: { profitUsd: 0, costCoverageRatio: 0 } });
    expect(screen.getByText(i18n.t('reports.legacyCostCoverage', { percent: 0 }))).toBeInTheDocument();
    expect(screen.queryAllByText('0.00')).toHaveLength(0);
  });
});
