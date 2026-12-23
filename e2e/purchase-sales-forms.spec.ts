import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('invoice rows retain their identity and a rejected invoice remains editable', async ({ page }) => {
  test.setTimeout(120_000);
  await mockBusiness(page, 'manager');
  await page.route('**/rest/v1/rpc/create_purchase_invoice_v2', route =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Invoice denied' }) }));
  await login(page);
  await page.goto('/purchases');
  await page.getByRole('button', { name: /New Invoice/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Supplier', { exact: true }).selectOption({ label: 'Test supplier' });
  for (let i = 0; i < 3; i++) await dialog.getByRole('button', { name: /Add Item/ }).click();
  for (const [index, input] of (await dialog.getByLabel('Product Name', { exact: true }).all()).entries()) {
    await input.fill(`Row ${index + 1}`);
  }
  await dialog.getByRole('button', { name: 'Remove', exact: true }).nth(0).click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).nth(1).click();
  await expect(dialog.getByLabel('Product Name', { exact: true })).toHaveCount(2);
  await expect(dialog.getByLabel('Product Name', { exact: true }).nth(0)).toHaveValue('Row 2');
  await expect(dialog.getByLabel('Product Name', { exact: true }).nth(1)).toHaveValue('Row 4');
  await dialog.getByRole('button', { name: 'Remove', exact: true }).nth(1).click();
  await dialog.getByLabel('Quantity', { exact: true }).fill('2');
  await dialog.getByLabel('Unit price (USD)', { exact: true }).fill('3');
  await dialog.getByRole('button', { name: 'Create Invoice', exact: true }).click();
  await expect(dialog.getByText('Invoice denied', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Product Name', { exact: true })).toHaveValue('Row 2');
});

test('return confirmation shows full quantity and both refund currencies', async ({ page }) => {
  await mockBusiness(page, 'manager');
  await login(page);
  await page.goto('/sales');
  await page.getByRole('button', { name: /Completed/ }).first().click();
  await page.locator('tbody tr').first().getByRole('button', { name: 'Return', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('The full available quantity of each selected item will be returned.')).toBeVisible();
  await expect(dialog.getByText('$50.00', { exact: true })).toHaveCount(2);
  await expect(dialog.getByText('625,000.00 SYP', { exact: true })).toHaveCount(2);
});
