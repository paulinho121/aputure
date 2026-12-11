import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

test.describe('prazos (SLA)', () => {
  test('lista as OS atrasadas, mostra o selo na lista de OS e o contador no menu', async ({ page }) => {
    await openAs(page, 'atendente', '/prazos');
    const title = page.getByText(/Atrasadas \(\d+\)/);
    await expect(title).toBeVisible();
    const late = Number((await title.textContent())!.match(/Atrasadas \((\d+)\)/)![1]);
    expect(late).toBeGreaterThan(0);
    await expect(page.getByLabel(`${late} OS atrasadas`)).toBeVisible();
    await expect(page.getByText(/Atrasada há \d+ dias?/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Só atrasadas' }).click();
    await expect(page.getByText(/Vence (hoje|em \d+ dias?)/)).toHaveCount(0);

    // O mesmo selo na lista de OS.
    await page.goto('/#/orders');
    await expect(page.getByRole('row').filter({ hasText: /Atrasada há/ }).first()).toBeVisible();
  });

  test('atendente não edita prazos; o administrador ajusta e a OS sai do atraso', async ({ page }) => {
    await openAs(page, 'atendente', '/prazos');
    await expect(page.getByText(/Atrasadas \(\d+\)/)).toBeVisible();
    await expect(page.getByText('Prazos por situação')).toHaveCount(0);

    await openAs(page, 'admin', '/prazos');
    await expect(page.getByText(/Atrasadas \(\d+\)/)).toBeVisible();
    const before = Number((await page.getByText(/Atrasadas \(\d+\)/).textContent())!.match(/Atrasadas \((\d+)\)/)![1]);
    const box = page.getByLabel('Prazo em dias para Devolução');
    await box.fill('0');
    await expect(page.getByRole('alert')).toContainText('1 a 90');
    await box.fill('60');
    await box.locator('xpath=ancestor::li').getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText(/Atrasadas \(\d+\)/)).toContainText(`(${before - 1})`);
    await expect(page.getByText('Ajustado')).toBeVisible();
  });

  test('o Painel avisa quando há OS atrasadas e leva para a tela de Prazos', async ({ page }) => {
    await openAs(page, 'admin', '/');
    const banner = page.getByRole('link', { name: /OS atrasadas?/ }).first();
    await expect(banner).toBeVisible();
    await banner.click();
    await expect(page.getByRole('heading', { name: 'Prazos', level: 1 })).toBeVisible();
  });
});
