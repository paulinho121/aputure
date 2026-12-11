import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

test.describe('acompanhamento do cliente', () => {
  test('a página pública mostra a OS com o link certo e recusa token errado', async ({ page }) => {
    await openAs(page, 'atendente', '/tracking/OS-2026-0001?token=00000000-0000-4000-8000-000000000001');
    await expect(page.getByRole('heading', { name: 'Acompanhamento' })).toBeVisible();
    await expect(page.getByText('OS-2026-0001').first()).toBeVisible();
    await expect(page.getByText('LS 600d Pro').first()).toBeVisible();
    // Dados internos não aparecem para o cliente.
    await expect(page.getByText(/Assinaturas do cliente/)).toHaveCount(0);
    await expect(page.getByText(/Prazos/)).toHaveCount(0);

    await page.goto('/#/tracking/OS-2026-0001?token=token-errado');
    await page.reload();
    await expect(page.getByText('LS 600d Pro')).toHaveCount(0);
  });
});
