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
    expect(screen.getByText('42 transactions')).toBeInTheDocument();
    expect(screen.queryByText(i18n.t('common.noData'))).not.toBeInTheDocument();
  });

  it('displays transaction count', () => {
    renderCard({
      data: { totalSalesUsd: 100, transactionCount: 5 },
    });
    expect(screen.getByText('5 transactions')).toBeInTheDocument();
  });

  it('displays the recorded lira total', () => {
    renderCard({ data: { totalSalesUsd: 10, totalSalesSyp: 987.65, transactionCount: 1 } });
    expect(screen.getByText('987.65')).toBeInTheDocument();
  });

  it('displays card title', () => {
    renderCard();
    expect(screen.getAllByText(i18n.t('reports.totalSales', 'Total Sales')).length).toBeGreaterThan(0);
  });
});
