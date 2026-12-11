import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

const menu = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Principal' });

test.describe('perfis e permissões', () => {
  test('administrador vê o menu de gestão', async ({ page }) => {
    await openAs(page, 'admin');
    for (const item of ['Equipe', 'Manutenção', 'Relatórios', 'Avisos', 'Prazos']) await expect(menu(page).getByRole('link', { name: item })).toBeVisible();
  });

  test('atendente vê a operação, mas não a gestão da equipe nem a manutenção do banco', async ({ page }) => {
    await openAs(page, 'atendente');
    await expect(menu(page).getByRole('link', { name: 'Ordens de Serviço' })).toBeVisible();
    await expect(menu(page).getByRole('link', { name: 'Equipe' })).toHaveCount(0);
    await expect(menu(page).getByRole('link', { name: 'Manutenção' })).toHaveCount(0);
    await page.goto('/#/team');
    await expect(page.getByRole('heading', { name: /Equipe e permissões|Equipe/ })).toHaveCount(0);
  });

  test('técnico entra na bancada', async ({ page }) => {
    await openAs(page, 'tecnico', '/bench');
    await expect(page.getByRole('heading', { name: 'Bancada do técnico' })).toBeVisible();
  });

  test('almoxarife cai direto no estoque e não acessa OS nem clientes', async ({ page }) => {
    await openAs(page, 'almoxarife');
    await expect(page).toHaveURL(/#\/inventory/);
    await expect(menu(page).getByRole('link', { name: 'Ordens de Serviço' })).toHaveCount(0);
    await expect(menu(page).getByRole('link', { name: 'Clientes' })).toHaveCount(0);
  });

  test('cliente é mandado para a área "Minha conta", sem o menu da equipe', async ({ page }) => {
    await openAs(page, 'cliente', '/orders');
    await expect(page).toHaveURL(/#\/minha-conta/);
    await expect(page.getByRole('link', { name: 'Ordens de Serviço' })).toHaveCount(0);
  });
});
