import { expect, test } from '@playwright/test';
import { openAs, osTab } from './helpers';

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

  test('lista de OS em cartões: situação e prazo visíveis sem rolar para o lado', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    const card = page.getByRole('button', { name: /OS-2026-0009/ });
    await expect(card).toContainText('Pronto');
    await expect(card).toContainText('Locadora Foco Alto');
    const box = (await card.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(page.getByRole('table')).toBeHidden();
    // Filtros em uma faixa que rola, sem estourar a página.
    await page.getByRole('button', { name: /^Prontas?\s|^Pronto\s/ }).click();
    await expect(page.getByRole('button', { name: /OS-2026-0001/ })).toHaveCount(0);
    await expect(card).toBeVisible();
  });

  test('detalhe da OS: ação principal e abas cabem na tela, sem rolar para o lado', async ({ page }) => {
    await openAs(page, 'atendente', '/orders?os=OS-2026-0001');
    const primary = page.getByRole('button', { name: 'Iniciar análise' });
    await expect(primary).toBeVisible();
    const vw = page.viewportSize()!.width;
    const box = (await primary.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
    expect(box.width).toBeGreaterThan(vw * 0.6); // largura total: fácil de tocar
    await expect(page.getByRole('button', { name: 'Mais ações' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Resumo' })).toBeVisible();
  });

  test('bancada: no celular a lista vem primeiro (não abre uma OS sozinha)', async ({ page }) => {
    await openAs(page, 'tecnico', '/bench');
    await expect(page.getByRole('region', { name: 'Fila da bancada' })).toBeVisible();
    await expect(page).not.toHaveURL(/os=/);
  });

  test('busca: o ícone do topo abre a busca', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.getByRole('banner').getByRole('button', { name: 'Buscar no sistema' }).click();
    await expect(page.getByRole('dialog', { name: 'Busca' })).toBeVisible();
  });

  test('painel: os 4 indicadores cabem em grade 2×2 e levam às listas', async ({ page }) => {
    await openAs(page, 'admin', '/');
    const kpis = page.getByRole('region', { name: 'Indicadores' }).getByRole('link');
    await expect(kpis).toHaveCount(4);
    const b = await Promise.all([0, 1, 2, 3].map(async (i) => (await kpis.nth(i).boundingBox())!));
    expect(Math.abs(b[0].y - b[1].y)).toBeLessThan(4);   // 1º e 2º na mesma linha
    expect(Math.abs(b[2].y - b[3].y)).toBeLessThan(4);   // 3º e 4º na mesma linha
    expect(b[2].y).toBeGreaterThan(b[0].y + b[0].height - 1);
    expect(b[1].x + b[1].width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await kpis.nth(2).click();
    await expect(page).toHaveURL(/filtro=Pronto/);
  });

  test('assinatura funciona com toque', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await page.getByRole('button', { name: /OS-2026-0001/ }).click();
    await osTab(page, 'Fotos e assinaturas');
    await page.getByRole('button', { name: 'Coletar assinatura' }).first().click();
    const canvas = page.getByRole('img', { name: /Quadro de assinatura/ });
    await expect(canvas).toBeVisible();
    const box = (await canvas.boundingBox())!;
    await page.touchscreen.tap(box.x + 20, box.y + 20); // um toque solto não conta como assinatura
    await expect(page.getByText('Assine no quadro acima.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar assinatura' })).toBeDisabled();
  });
});
