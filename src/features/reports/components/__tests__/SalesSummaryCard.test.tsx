import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { SalesSummaryCard } from '../SalesSummaryCard';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

describe('SalesSummaryCard', () => {
  const renderCard = (props = {}) => {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nextProvider i18n={i18n}>
          <SalesSummaryCard loading={false} {...props} />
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

  it('displays sales totals', () => {
    renderCard({
      data: { totalSalesUsd: 1250.50, transactionCount: 42 },
    });
    expect(screen.getByText((_text, element) => element?.textContent?.replace(/\s+/g, ' ').trim() === '42 tx')).toBeInTheDocument();
    expect(screen.queryByText(i18n.t('common.noData'))).not.toBeInTheDocument();
  });

  it('displays transaction count', () => {
    renderCard({
      data: { totalSalesUsd: 100, transactionCount: 5 },
    });
    expect(screen.getByText((_text, element) => element?.textContent?.replace(/\s+/g, ' ').trim() === '5 tx')).toBeInTheDocument();
  });

  it('displays card title', () => {
    renderCard();
    expect(screen.getAllByText(i18n.t('reports.totalSales', 'Total Sales')).length).toBeGreaterThan(0);
  });
});
