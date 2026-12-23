import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DashboardPage } from '../DashboardPage';
import * as useDashboardModule from '@/features/dashboard/hooks/useDashboard';

vi.mock('@/features/dashboard/hooks/useDashboard');

const mockUseDashboard = vi.mocked(useDashboardModule.useDashboard);
const refetch = vi.fn();

const mockData = {
  todaySalesUsd: 1250.50,
  todaySalesSyp: 15631250,
  todaySalesCount: 15,
  totalProducts: 42,
  lowStockCount: 3,
  recentSales: [
    { id: '1', total_usd: 50.00, total_syp: 625000, status: 'completed' },
    { id: '2', total_usd: 75.25, total_syp: 940625, status: 'completed' },
  ],
      recentPurchaseOrders: [
        { id: 'po-id-001', status: 'pending' },
        { id: 'po-id-002', status: 'received' },
      ],
};

describe('DashboardPage', () => {
  it('keeps the previous data visible when a refresh fails', () => {
    mockUseDashboard.mockReturnValue({
      data: mockData, isLoading: false, error: new Error('offline'), refetch,
    } as unknown as ReturnType<typeof useDashboardModule.useDashboard>);
    renderPage();
    expect(screen.getByText('$1,250.50')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
  beforeEach(() => {
    mockUseDashboard.mockReturnValue({
      data: mockData,
      isLoading: false,
      error: null,
    } as ReturnType<typeof useDashboardModule.useDashboard>);

    vi.clearAllMocks();
  });

  const renderPage = () => {
    const queryClient = new QueryClient();
    return render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter><DashboardPage /></MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>
    );
  };

  it('renders dashboard title', () => {
    renderPage();
    expect(screen.getByText(i18n.t('dashboard.title'))).toBeInTheDocument();
  });

  it('displays today sales in USD', () => {
    renderPage();
    expect(screen.getByText('$1,250.50')).toBeInTheDocument();
  });

  it('displays today sales in SYP', () => {
    renderPage();
    expect(screen.getByText('15,631,250 SYP')).toBeInTheDocument();
  });

  it('displays today transaction count', () => {
    renderPage();
    expect(screen.getByText('15')).toBeInTheDocument();
  });

  it('displays low stock items count', () => {
    renderPage();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('displays recent sales', () => {
    renderPage();
    expect(screen.getByText('$50.00')).toBeInTheDocument();
    expect(screen.getByText('$75.25')).toBeInTheDocument();
  });

  it('displays recent purchase orders', () => {
    renderPage();
    expect(screen.getByText(i18n.t('purchases.status.pending'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('purchases.status.received'))).toBeInTheDocument();
  });

  it('links activity and low-stock metrics to their details', () => {
    renderPage();
    expect(screen.getByText('$50.00').closest('a')).toHaveAttribute('href', '/sales?order=1');
    expect(screen.getByTitle('po-id-001').closest('a')).toHaveAttribute('href', '/purchases/po-id-001');
    expect(screen.getByText('3').closest('a')).toHaveAttribute('href', '/inventory?stock=low');
  });

  it('shows loading state', () => {
    mockUseDashboard.mockReturnValue({
      data: null,
      isLoading: true,
      error: null,
    } as unknown as ReturnType<typeof useDashboardModule.useDashboard>);

    renderPage();

    const skeletonElements = document.querySelectorAll('.animate-pulse');
    expect(skeletonElements.length).toBeGreaterThan(0);
  });

  it('shows error state', () => {
    mockUseDashboard.mockReturnValue({
      data: null,
      isLoading: false,
      error: new Error('Failed to load'),
    } as unknown as ReturnType<typeof useDashboardModule.useDashboard>);

    renderPage();

    expect(screen.getByText(i18n.t('common.error'))).toBeInTheDocument();
  });

  it('allows retrying a failed dashboard request', async () => {
    mockUseDashboard.mockReturnValue({
      data: undefined, isLoading: false, error: new Error('offline'),
      refetch, isFetching: false,
    } as unknown as ReturnType<typeof useDashboardModule.useDashboard>);
    renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: i18n.t('common.retry') }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
