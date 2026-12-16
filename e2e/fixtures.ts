import { test, expect, type Page } from '@playwright/test';

export { test, expect };

export const openEnglishLogin = async (page: Page) => {
  await page.goto('/login');
  const switchToEnglish = page.getByRole('button', { name: 'Switch to English', exact: true });
  const email = page.getByLabel(/email/i);
  await switchToEnglish.or(email).first().waitFor({ state: 'visible' });
  if (await switchToEnglish.isVisible()) await switchToEnglish.click();
  await email.waitFor({ state: 'visible' });
};
