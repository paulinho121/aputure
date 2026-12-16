import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

test.describe('painel clicável', () => {
  test('"Prontos p/ entrega" abre a lista de OS prontas', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.getByRole('link', { name: /Prontos p\/ entrega/ }).click();
    await expect(page).toHaveURL(/orders\?filtro=Pronto/);
    await expect(page.getByRole('group', { name: 'Filtrar por situação' }).getByRole('button', { name: /^Pronto/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('cada etapa do fluxo leva às OS daquela situação', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.getByRole('link', { name: /^Em Reparo:/ }).click();
    await expect(page).toHaveURL(/filtro=Em(\+|%20)Reparo/);
    const rows = page.getByRole('row').filter({ hasText: /OS-\d{4}-\d{4}/ });
    await expect(rows.first()).toContainText('Em Reparo');
  });

  test('uma entrada recente abre direto o detalhe da OS', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.getByRole('link', { name: /OS-2026-0001/ }).first().click();
    await expect(page.getByRole('heading', { name: /Ordem de Serviço #OS-2026-0001/ })).toBeVisible();
  });
});

test.describe('relatórios: gráficos legíveis', () => {
  test('a receita mostra o valor escrito em cada barra, sem eixo "0k"', async ({ page }) => {
    await openAs(page, 'admin', '/reports');
    const chart = page.getByRole('img', { name: 'Gráfico de barras da composição da receita' });
    await expect(chart).toBeVisible({ timeout: 30_000 }); // 1ª abertura compila o gráfico
    // os valores do seed mudam com a data: o que importa é haver 3 rótulos em reais e nenhum eixo em "k"
    await expect(chart.getByText(/^R\$\s?[\d.]+,\d{2}$/)).toHaveCount(3);
    await expect(chart.getByText(/\d+k$/)).toHaveCount(0);
  });

  test('os indicadores não cortam o valor (nem "R$ 5.043…")', async ({ page }) => {
    await openAs(page, 'admin', '/reports');
    for (const label of ['Receita de serviços', 'Ticket médio', 'Custo de garantias', 'Previsto (em andamento)']) {
      const value = page.getByText(label, { exact: true }).locator('xpath=following::p[1]');
      await expect(value).toBeVisible({ timeout: 30_000 });
      const clipped = await value.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      expect(clipped, `${label} cortado`).toBe(false);
      await expect(value).not.toContainText('…');
    }
  });

  test('a pizza traz a quantidade na legenda ("Pago: 1")', async ({ page }) => {
    await openAs(page, 'admin', '/reports');
    await expect(page.getByText(/^Pago: \d+$/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/^Garantia: \d+$/)).toBeVisible();
  });

  test('sem serviços concluídos no período, o gráfico de pizza explica em vez de ficar vazio', async ({ page }) => {
    await openAs(page, 'admin', '/reports');
    await page.getByLabel('Período').selectOption({ label: 'Personalizado' }, { timeout: 30_000 });
    await page.getByLabel('De', { exact: true }).fill('2020-01-01');
    await page.getByLabel('Até', { exact: true }).fill('2020-01-31');
    await expect(page.getByText('Nenhum serviço concluído neste período')).toBeVisible();
  });
});
