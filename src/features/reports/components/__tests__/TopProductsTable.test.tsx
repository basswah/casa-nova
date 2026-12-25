import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { TopProductsTable } from '../TopProductsTable';
import type { TopProduct } from '@/types/reports';

const mockProducts: TopProduct[] = [
  { productId: '1', productName: 'Espresso Beans', sku: 'ESP-001', quantitySold: 50, totalUsd: 1250.00, totalSyp: 15625000, profitUsd: 625.00 },
  { productId: '2', productName: 'Latte Cup', sku: 'LAT-002', quantitySold: 30, totalUsd: 300.00, totalSyp: 3750000, profitUsd: 150.00 },
];

describe('TopProductsTable', () => {
  const renderTable = (props = {}) => {
    return render(
      <I18nextProvider i18n={i18n}>
        <TopProductsTable loading={false} {...props} />
      </I18nextProvider>
    );
  };

  it('shows loading state', () => {
    renderTable({ loading: true });
    expect(document.querySelector('.animate-pulse')).toBeInTheDocument();
  });

  it('shows no sales when data is empty', () => {
    renderTable({ data: [] });
    expect(screen.getByText(i18n.t('reports.noSales'))).toBeInTheDocument();
  });

  it('shows no sales when data is undefined', () => {
    renderTable({ data: undefined });
    expect(screen.getByText(i18n.t('reports.noSales'))).toBeInTheDocument();
  });

  it('renders table headers', () => {
    renderTable({ data: mockProducts });
    expect(screen.getByText(i18n.t('reports.product'))).toBeInTheDocument();
    expect(screen.getAllByText(i18n.t('reports.sold')).length).toBeGreaterThan(1);
  });

  it('displays product names', () => {
    renderTable({ data: mockProducts });
    expect(screen.getByText('Espresso Beans')).toBeInTheDocument();
    expect(screen.getByText('Latte Cup')).toBeInTheDocument();
  });

  it('displays rank numbers', () => {
    renderTable({ data: mockProducts });
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('#2')).toBeInTheDocument();
  });

  it('displays quantities and totals', () => {
    renderTable({ data: mockProducts });
    expect(screen.getAllByText('50').length).toBeGreaterThan(0);
    expect(screen.getAllByText('30').length).toBeGreaterThan(0);
  });

  it('identifies profit with incomplete historical cost coverage', () => {
    renderTable({ data: [{ ...mockProducts[0], profitUsd: 0, profitCoverageRatio: 0 }] });
    expect(screen.getAllByText(i18n.t('reports.legacyCostCoverage', { percent: 0 })).length).toBeGreaterThan(0);
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
  });
});
