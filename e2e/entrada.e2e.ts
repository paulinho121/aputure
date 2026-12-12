import { expect, test } from '@playwright/test';
import { fieldAfter, findOrder, openAs, osAction, osTab, sign } from './helpers';

test.describe('entrada de equipamento', () => {
  test('cria a OS, colhe a assinatura de entrada e abre a etiqueta com QR', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await page.getByRole('button', { name: 'Nova Entrada' }).click();

    await page.getByPlaceholder('Buscar por Nome, CPF ou CNPJ...').fill('Estúdio');
    await page.locator('div.absolute li', { hasText: 'Estúdio Luz & Cena Ltda' }).click();
    await page.getByPlaceholder('Ex: LS 600d Pro').fill('Amaran 300c');
    await fieldAfter(page, 'Nº Série').fill('E2E-0001');
    await page.getByPlaceholder('Riscos, amassados, sujeira...').fill('Pequeno risco na lateral');
    await fieldAfter(page, 'Defeito Reclamado').fill('Não liga');
    await page.getByRole('button', { name: 'Gerar Ordem de Serviço' }).click();
    await page.getByRole('button', { name: 'Criar sem fotos' }).click();

    // Logo depois de criar, o sistema oferece a assinatura de entrada.
    const dialog = page.getByRole('dialog', { name: /Assinatura — Entrada do equipamento/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Nome de quem assina')).toHaveValue('Estúdio Luz & Cena Ltda');
    const confirm = dialog.getByRole('button', { name: 'Confirmar assinatura' });
    await expect(confirm).toBeDisabled(); // sem traço não confirma
    await sign(page);
    await confirm.click();
    await expect(page.getByText('Assinatura registrada.')).toBeVisible();

    // A OS nova aparece na lista, como Recebido.
    const row = await findOrder(page, 'Amaran 300c');
    await expect(row).toContainText('Recebido');

    // Detalhe: assinatura de entrada marcada como assinada, e etiqueta com QR.
    await row.getByRole('button', { name: 'Detalhes' }).click();
    await osTab(page, 'Fotos e assinaturas');
    const panel = page.getByRole('region', { name: 'Assinaturas do cliente' });
    await expect(panel.getByText('Assinada')).toHaveCount(1);
    await expect(panel.getByAltText(/Assinatura de Estúdio Luz/)).toBeVisible();

    await osAction(page, 'Etiqueta com QR');
    const label = page.getByRole('dialog', { name: 'Etiqueta da OS' });
    await expect(label.locator('[data-label] svg')).toBeVisible(); // o QR
    await expect(label.locator('[data-label]')).toContainText('Amaran 300c');
    await expect(label.locator('[data-label]')).toContainText(/OS-\d{4}-\d{4}/);
  });

  test('pular a assinatura de entrada deixa a OS criada, com a assinatura pendente', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await page.getByRole('button', { name: 'Nova Entrada' }).click();
    await page.getByPlaceholder('Buscar por Nome, CPF ou CNPJ...').fill('Cine');
    await page.locator('div.absolute li', { hasText: 'Cine Produtora Horizonte' }).click();
    await page.getByPlaceholder('Ex: LS 600d Pro').fill('Titan Tube E2E');
    await fieldAfter(page, 'Nº Série').fill('E2E-0002');
    await page.getByPlaceholder('Riscos, amassados, sujeira...').fill('Sem avarias');
    await fieldAfter(page, 'Defeito Reclamado').fill('Cor errada');
    await page.getByRole('button', { name: 'Gerar Ordem de Serviço' }).click();
    await page.getByRole('button', { name: 'Criar sem fotos' }).click();
    await page.getByRole('dialog', { name: /Assinatura — Entrada/ }).getByRole('button', { name: 'Cancelar' }).click();

    const row = await findOrder(page, 'Titan Tube E2E');
    await row.getByRole('button', { name: 'Detalhes' }).click();
    await osTab(page, 'Fotos e assinaturas');
    await expect(page.getByRole('region', { name: 'Assinaturas do cliente' }).getByText('Pendente')).toHaveCount(2);
  });
});
