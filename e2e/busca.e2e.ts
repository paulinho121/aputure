import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

const palette = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Busca' });

test.describe('busca global (Ctrl+K)', () => {
  test('Ctrl+K abre, acha uma OS pelo cliente e Enter abre o detalhe', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    await page.getByRole('combobox', { name: 'Buscar no sistema' }).fill('luz cena');
    const opt = palette(page).getByRole('option').filter({ hasText: /OS-\d{4}-\d{4}/ }).first();
    await expect(opt).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/orders\?filtro=todas&os=OS-/);
    await expect(page.getByRole('heading', { name: /Ordem de Serviço #OS-/ })).toBeVisible();
  });

  test('o botão da barra lateral abre e Esc fecha; tela sem resultado explica', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.getByRole('button', { name: /Buscar no sistema/ }).first().click();
    await expect(palette(page)).toBeVisible();
    await palette(page).getByRole('combobox').fill('zzzzzz');
    await expect(palette(page).getByText(/Nada encontrado/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
  });

  test('peça: abre a ficha direto no estoque; "Ir para" leva à tela', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.keyboard.press('Control+k');
    await palette(page).getByRole('combobox').fill('V-Mount');
    await palette(page).getByRole('option').filter({ hasText: /V-Mount/ }).first().click();
    await expect(page).toHaveURL(/#\/inventory/);
    await expect(page.getByRole('dialog', { name: /Ficha da peça Bateria V-Mount/ })).toBeVisible();
    await expect(page).not.toHaveURL(/peca=/);

    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await palette(page).getByRole('combobox').fill('orcamento');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/quotes/);
  });

  test('almoxarife só encontra peças e telas, não OS nem clientes', async ({ page }) => {
    await openAs(page, 'almoxarife', '/inventory');
    await page.keyboard.press('Control+k');
    await palette(page).getByRole('combobox').fill('luz');
    await expect(palette(page).getByRole('option').filter({ hasText: /OS-\d/ })).toHaveCount(0);
    await expect(palette(page).getByText('Clientes', { exact: true })).toHaveCount(0);
  });
});

test.describe('listas já abrem o primeiro item', () => {
  test('Bancada: a primeira OS já vem aberta, e trocar de aba abre a primeira da aba', async ({ page }) => {
    await openAs(page, 'admin', '/bench');
    await expect(page).toHaveURL(/bench\?os=OS-/);
    await expect(page.getByText('Selecione um equipamento')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Detalhes do conserto' }).getByRole('heading').first()).toBeVisible();
    await page.getByRole('tab', { name: /^Fila/ }).click();
    await expect(page.getByRole('tab', { name: /^Fila/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/bench\?os=OS-/);
  });

  test('Orçamentos: a primeira OS pendente já vem aberta', async ({ page }) => {
    await openAs(page, 'admin', '/quotes');
    await expect(page.getByText('Selecione uma OS para montar o orçamento')).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'OS pendentes de orçamento' }).locator('[aria-current="true"]')).toHaveCount(1);
  });
});
