import { render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { PODetailInfo } from '../purchase-orders/PODetailInfo';

describe('purchase invoice detail language', () => {
  it.each(['ar', 'en'] as const)('translates status and date in %s', async language => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      lng: language, resources: { ar: { translation: ar }, en: { translation: en } },
    });
    render(<I18nextProvider i18n={i18n}><PODetailInfo order={{
      id: 'order', supplier_id: null, order_date: '2026-12-20', total_usd: 10,
      total_syp: 1000, status: 'pending', created_at: '2026-12-20T22:30:00Z',
    }} /></I18nextProvider>);
    expect(screen.getByText(language === 'ar' ? ar.purchases.status.pending : en.purchases.status.pending)).toBeVisible();
    const date = new Intl.DateTimeFormat(language, {
      calendar: 'gregory', timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric',
    }).format(new Date('2026-12-20T12:00:00Z'));
    expect(screen.getByText(date)).toBeVisible();
  });
});
