import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

// Roda no projeto "celular" (Pixel 7): o menu vira gaveta e as telas não podem ficar mais largas que a tela.
test.describe('no celular', () => {
  test('menu em gaveta, navegação e nada estourando a largura', async ({ page }) => {
    await openAs(page, 'atendente', '/');
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Prazos' }).click();
    await expect(page.getByRole('heading', { name: 'Prazos' })).toBeVisible();

    for (const hash of ['/orders', '/avisos', '/prazos', '/bench', '/']) {
      await page.goto(`/#${hash}`);
      await expect(page.getByRole('main')).toBeVisible();
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `rolagem horizontal em ${hash}`).toBeLessThanOrEqual(1);
    }
  });

  test('assinatura funciona com toque', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await page.getByRole('row').filter({ hasText: 'OS-2026-0001' }).getByRole('button', { name: 'Detalhes' }).click();
    await page.getByRole('button', { name: 'Coletar assinatura' }).first().click();
    const canvas = page.getByRole('img', { name: /Quadro de assinatura/ });
    await expect(canvas).toBeVisible();
    const box = (await canvas.boundingBox())!;
    await page.touchscreen.tap(box.x + 20, box.y + 20); // um toque solto não conta como assinatura
    await expect(page.getByText('Assine no quadro acima.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar assinatura' })).toBeDisabled();
  });
});
