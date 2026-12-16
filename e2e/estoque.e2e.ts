import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

const local = (page: import('@playwright/test').Page) => page.getByLabel('Local', { exact: true });

test.describe('inventário: filtro por local', () => {
  test('lista do estoque: filtra por área e por prateleira, com contagem de peças', async ({ page }) => {
    await openAs(page, 'almoxarife', '/inventory');
    await expect(page.getByText('20 peças')).toBeVisible();

    await local(page).selectOption({ label: 'Toda a área A1 (4)' });
    await expect(page.getByText('4 de 20 peças')).toBeVisible();
    const cells = page.getByRole('row').filter({ hasText: /MCI-\d{4}/ });
    await expect(cells).toHaveCount(4);
    for (const r of await cells.all()) await expect(r).toContainText(/A1-\d\d/);
    await expect(cells.nth(0)).toContainText('A1-02'); // na ordem da prateleira
    await expect(cells.nth(3)).toContainText('A1-07');

    await local(page).selectOption({ label: 'A1-04 (1)' });
    await expect(page.getByText('1 de 20 peças')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: /MCI-\d{4}/ })).toHaveCount(1);

    await local(page).selectOption({ label: 'Todos os locais (20)' });
    await expect(page.getByText('20 peças')).toBeVisible();
  });

  test('a busca também acha pelo local', async ({ page }) => {
    await openAs(page, 'almoxarife', '/inventory');
    await page.getByLabel('Buscar peça').fill('b1-0');
    await expect(page.getByText('2 de 20 peças')).toBeVisible();
  });

  test('a Contagem do estoque conta só as peças do local escolhido', async ({ page }) => {
    await openAs(page, 'almoxarife', '/inventory');
    await local(page).selectOption({ label: 'Toda a área C2 (3)' });
    await page.getByRole('button', { name: 'Contagem' }).click();
    const dialog = page.getByRole('dialog', { name: 'Contagem de inventário' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('spinbutton')).toHaveCount(3);
  });

  test('inventário no celular: local por área, andamento por local e peças na ordem da prateleira', async ({ page }) => {
    await openAs(page, 'almoxarife', '/inventory/take');
    await local(page).selectOption({ label: 'Toda a área C2 (0/3)' });
    await expect(page.getByText('0 de 3 contadas')).toBeVisible();

    const places = page.getByText(/· Local C2-\d\d/);
    await expect(places).toHaveText([/Local C2-01/, /Local C2-02/, /Local C2-04/]); // ordem da prateleira

    await page.getByRole('textbox', { name: /Quantidade contada de/ }).first().fill('5');
    await expect(page.getByText('1 de 3 contadas')).toBeVisible();
    await expect(local(page).locator('option', { hasText: 'Toda a área C2 (1/3)' })).toHaveCount(1);

    await page.getByRole('button', { name: 'Limpar local' }).click();
    await expect(page.getByText(/de 3 contadas/)).toHaveCount(0);
  });

  test('sem permissão de contar, o filtro de local mostra só a quantidade de peças', async ({ page }) => {
    await openAs(page, 'atendente', '/inventory/take');
    await local(page).selectOption({ label: 'Toda a área A1 (4)' });
    await expect(page.getByText('4 peças', { exact: true })).toBeVisible();
  });
});

test.describe('ficha da peça', () => {
  test('foto em destaque: adicionar, ampliar e fechar', async ({ page }) => {
    await openAs(page, 'admin', '/inventory');
    await page.locator('h3 button, button[title="Abrir ficha da peça"]').first().click();
    const ficha = page.getByRole('dialog', { name: /Ficha da peça/ });
    await expect(ficha.getByText('Este produto ainda não tem foto')).toBeVisible();

    // PNG 1×1 válido
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await ficha.locator('input[type=file]').setInputFiles({ name: 'peca.png', mimeType: 'image/png', buffer: png });

    const ampliar = ficha.getByRole('button', { name: /Ampliar a foto de/ });
    await expect(ampliar).toBeVisible();
    await expect(ficha.getByRole('button', { name: 'Trocar a foto do produto' })).toBeVisible();
    const box = await ampliar.boundingBox();
    expect(box!.height).toBeGreaterThan(240); // foto grande, não mais a miniatura de 80px

    await ampliar.click();
    const zoom = page.getByRole('dialog', { name: /Foto ampliada de/ });
    await expect(zoom).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(zoom).toBeHidden();
    await expect(ficha).toBeVisible();
  });
});
