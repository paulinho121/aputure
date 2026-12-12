import { expect, test } from '@playwright/test';
import { findOrder, openAs, osTab, sign } from './helpers';

test.describe('entrega e OS somente leitura', () => {
  test('entrega com NF, pagamento e assinatura de recebimento; depois a OS fica travada e só o admin reabre', async ({ page }) => {
    await openAs(page, 'admin', '/orders');
    const row = await findOrder(page, 'OS-2026-0009'); // está "Pronto"
    await expect(row).toContainText('Pronto');
    await row.getByRole('button', { name: 'Detalhes' }).click();

    await page.getByRole('button', { name: 'Entregar ao cliente' }).click();
    await page.getByPlaceholder('Ex: NF-12345').fill('NF-E2E-1');
    await page.getByRole('button', { name: 'Pix' }).click();

    // Sem assinar, o sistema pergunta antes de entregar. (Antes vem a pergunta das fotos de saída.)
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await page.getByRole('button', { name: 'Entregar sem fotos' }).click();
    await expect(page.getByText(/O cliente não assinou o recebimento/)).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).last().click();

    await sign(page);
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await page.getByRole('button', { name: 'Entregar sem fotos' }).click();

    // Entregue: somente leitura, com a assinatura de recebimento registrada.
    await expect(page.getByText('OS entregue: somente leitura.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entregar ao cliente' })).toHaveCount(0); // não há próximo passo
    await page.getByRole('button', { name: 'Mais ações' }).click();
    await expect(page.getByRole('menuitem', { name: 'Editar dados' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Excluir OS' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Imprimir termo' })).toBeVisible();
    await page.keyboard.press('Escape');
    await osTab(page, 'Fotos e assinaturas');
    const panel = page.getByRole('region', { name: 'Assinaturas do cliente' });
    await expect(panel.getByAltText(/Assinatura de /)).toBeVisible();
    await expect(panel.getByRole('button', { name: /Coletar assinatura/ })).toHaveCount(0);
    await osTab(page, 'Resumo');

    // Só o administrador reabre, e com motivo.
    await page.getByRole('button', { name: 'Reabrir OS' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reabrir OS entregue' });
    const go = dialog.getByRole('button', { name: 'Reabrir OS' });
    await expect(go).toBeDisabled();
    await dialog.getByLabel('Motivo da reabertura').fill('Entrega registrada por engano no teste');
    await go.click();
    await expect(page.getByText('OS entregue: somente leitura.')).toHaveCount(0);
  });

  test('atendente também entrega, mas não consegue reabrir a OS entregue', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    const row = await findOrder(page, 'OS-2026-0009');
    await row.getByRole('button', { name: 'Detalhes' }).click();
    await page.getByRole('button', { name: 'Entregar ao cliente' }).click();
    await page.getByPlaceholder('Ex: NF-12345').fill('NF-E2E-2');
    await page.getByRole('button', { name: 'Pix' }).click();
    await sign(page);
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await page.getByRole('button', { name: 'Entregar sem fotos' }).click();
    await expect(page.getByText('OS entregue: somente leitura.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reabrir OS' })).toHaveCount(0);
  });
});
