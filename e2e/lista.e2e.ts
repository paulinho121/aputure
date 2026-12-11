import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

const chip = (page: import('@playwright/test').Page, name: RegExp) => page.getByRole('group', { name: 'Filtrar por situação' }).getByRole('button', { name });
const count = async (page: import('@playwright/test').Page) => Number((await page.getByText(/^\d+ (ordem|ordens|resultado|resultados)/).textContent())!.match(/^(\d+)/)![1]);

test.describe('lista de OS: filtros e busca', () => {
  test('começa em "Em aberto" e os chips filtram por situação, com contador', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await expect(chip(page, /^Em aberto/)).toHaveAttribute('aria-pressed', 'true');
    const abertas = await count(page);
    expect(abertas).toBeGreaterThan(5);

    await chip(page, /^Em Reparo/).click();
    await expect(chip(page, /^Em Reparo/)).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/filtro=Em(\+|%20)Reparo/);
    const rows = page.getByRole('row').filter({ hasText: /OS-\d{4}-\d{4}/ });
    await expect(rows.first()).toBeVisible();
    for (const r of await rows.all()) await expect(r).toContainText('Em Reparo');

    await chip(page, /^Todas/).click();
    await expect(chip(page, /^Todas/)).toHaveAttribute('aria-pressed', 'true');
    expect(await count(page)).toBeGreaterThanOrEqual(abertas);
  });

  test('"Atrasadas" mostra só OS com selo de atraso e bate com o contador do menu', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await chip(page, /^Atrasadas/).click();
    await expect(chip(page, /^Atrasadas/)).toHaveAttribute('aria-pressed', 'true');
    const n = await count(page);
    expect(n).toBeGreaterThan(0);
    await expect(page.getByLabel(`${n} OS atrasadas`)).toBeVisible();
    for (const r of await page.getByRole('row').filter({ hasText: /OS-\d{4}-\d{4}/ }).all()) await expect(r).toContainText(/Atrasada há|venceu hoje/);
  });

  test('o filtro vai na URL: abrir o link já mostra a lista filtrada', async ({ page }) => {
    await openAs(page, 'atendente', '/orders?filtro=Pronto');
    await expect(chip(page, /^Pronto/)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('row').filter({ hasText: 'OS-2026-0009' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'OS-2026-0001' })).toHaveCount(0);
  });

  test('a busca acha por cliente, ignora acento e procura em todas as situações', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await page.getByPlaceholder('Buscar OS, cliente ou modelo...').fill('estudio luz');
    await expect(page.getByText(/resultados? em todas as OS/)).toBeVisible();
    const rows = page.getByRole('row').filter({ hasText: /OS-\d{4}-\d{4}/ });
    await expect(rows.first()).toBeVisible();
    for (const r of await rows.all()) await expect(r).toContainText('Estúdio Luz');

    await page.getByPlaceholder('Buscar OS, cliente ou modelo...').fill('zzzz');
    await expect(page.getByText('Nenhuma OS encontrada para essa busca.')).toBeVisible();
    await page.getByRole('button', { name: 'Ver todas as OS' }).click();
    await expect(chip(page, /^Todas/)).toHaveAttribute('aria-pressed', 'true');
  });

  test('clicar na linha abre o detalhe; a exclusão não fica mais na lista, só no detalhe e para quem pode', async ({ page }) => {
    await openAs(page, 'admin', '/orders');
    await expect(page.getByTitle('Excluir Ordem')).toHaveCount(0);
    await page.getByRole('row').filter({ hasText: 'OS-2026-0001' }).click();
    await expect(page.getByRole('heading', { name: /Ordem de Serviço #OS-2026-0001/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Excluir OS' })).toBeVisible();
    await page.getByRole('button', { name: 'Excluir OS' }).click();
    await page.getByRole('button', { name: 'Cancelar' }).last().click(); // pede confirmação
    await expect(page.getByRole('heading', { name: /Ordem de Serviço #OS-2026-0001/ })).toBeVisible();

    await openAs(page, 'atendente', '/orders');
    await page.getByRole('row').filter({ hasText: 'OS-2026-0001' }).click();
    await expect(page.getByRole('button', { name: 'Excluir OS' })).toHaveCount(0);
  });
});
