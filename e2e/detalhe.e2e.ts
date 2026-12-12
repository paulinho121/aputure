import { expect, test } from '@playwright/test';
import { findOrder, openAs, osAction, osTab } from './helpers';

test.describe('detalhe da OS', () => {
  test('o botão principal é o próximo passo e muda a cada avanço; as outras situações ficam escondidas', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await (await findOrder(page, 'OS-2026-0001')).getByRole('button', { name: 'Detalhes' }).click(); // Recebido

    const card = page.getByRole('region', { name: 'Situação da OS' });
    await expect(card).toContainText('Recebido');
    await expect(card.getByRole('img', { name: 'Etapa 1 de 7' })).toBeVisible();
    // As 9 situações não ficam à vista: só atrás de "Mudar para outra situação".
    await expect(card.getByRole('button', { name: 'Pronto' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Iniciar análise' }).click();
    await expect(card).toContainText('Em Análise');
    await expect(card.getByRole('img', { name: 'Etapa 2 de 7' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar para aprovação' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Iniciar análise' })).toHaveCount(0);

    await card.getByRole('button', { name: 'Mudar para outra situação' }).click();
    await expect(card.getByRole('button', { name: 'Aguardando Peça' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Em Análise' })).toHaveCount(0); // a atual não se repete
    await card.getByRole('button', { name: 'Aguardando Peça' }).click();
    await expect(card).toContainText('Aguardando Peça');
    await expect(page.getByRole('button', { name: 'Peça chegou — voltar para a fila' })).toBeVisible();
  });

  test('abas: resumo, fotos e assinaturas, histórico; faturamento só para quem envia ao faturamento', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await (await findOrder(page, 'OS-2026-0001')).getByRole('button', { name: 'Detalhes' }).click();
    const tabs = page.getByRole('tablist', { name: 'Seções da OS' });
    await expect(tabs.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Defeito Reclamado')).toBeVisible();

    await osTab(page, 'Fotos e assinaturas');
    await expect(page.getByRole('region', { name: 'Assinaturas do cliente' })).toBeVisible();
    await expect(page.getByText('Defeito Reclamado')).toHaveCount(0);

    await osTab(page, 'Histórico');
    await expect(page.getByRole('tabpanel')).toBeVisible();

    await openAs(page, 'admin', '/orders?os=OS-2026-0009'); // Pronto: dá para emitir nota
    await expect(page.getByRole('tab', { name: 'Faturamento' })).toBeVisible();
  });

  test('o link da OS abre o detalhe direto, recarregar mantém, e Voltar fecha', async ({ page }) => {
    await openAs(page, 'atendente', '/orders');
    await (await findOrder(page, 'OS-2026-0003')).getByRole('button', { name: 'Detalhes' }).click();
    await expect(page).toHaveURL(/os=OS-2026-0003/);
    const heading = page.getByRole('heading', { name: /Ordem de Serviço #OS-2026-0003/ });
    await expect(heading).toBeVisible();

    await page.reload();
    await expect(heading).toBeVisible();

    await page.goBack();
    await expect(heading).toHaveCount(0);
    await expect(page).not.toHaveURL(/os=/);

    await page.goto('/#/orders?os=OS-2026-0004');
    await page.reload();
    await expect(page.getByRole('heading', { name: /Ordem de Serviço #OS-2026-0004/ })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(page).not.toHaveURL(/os=/);
  });

  test('menu "Mais ações": abre, navega por teclado e Esc fecha só o menu', async ({ page }) => {
    await openAs(page, 'admin', '/orders?os=OS-2026-0002');
    const trigger = page.getByRole('button', { name: 'Mais ações' });
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const items = page.getByRole('menuitem');
    await expect(items.first()).toBeVisible();
    for (const n of ['Editar dados', 'Gerar orçamento', 'Abrir na bancada', 'Etiqueta com QR', 'Imprimir termo', 'Excluir OS']) await expect(page.getByRole('menuitem', { name: n })).toBeVisible();

    await page.keyboard.press('ArrowDown');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(items.first()).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Ordem de Serviço #OS-2026-0002/ })).toBeVisible(); // o detalhe segue aberto
    await expect(trigger).toBeFocused();

    await osAction(page, 'Editar dados');
    await expect(page.getByRole('button', { name: 'Salvar Alterações' })).toBeVisible();
  });
});
