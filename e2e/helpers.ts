import { expect, type Page } from '@playwright/test';

export const DEMO_ROLES = { admin: 'demo-user', tecnico: 'demo-tec', atendente: 'demo-bal', almoxarife: 'demo-alm', cliente: 'demo-cli' } as const;

/**
 * Abre o sistema em modo demo já como o perfil pedido (o demo guarda a escolha no localStorage).
 * Pode ser chamada de novo no mesmo teste para trocar de perfil: a página é recarregada e os dados do demo reiniciam.
 */
export async function openAs(page: Page, role: keyof typeof DEMO_ROLES, hash = '/') {
  const id = DEMO_ROLES[role];
  // A escolha do perfil fica no localStorage do site: abre o site, grava e só então vai para a tela pedida.
  if (page.url() === 'about:blank') await page.goto('/');
  await page.evaluate((v) => localStorage.setItem('mci-demo-as', v), id);
  await page.goto(`/#${hash}`);
  await page.reload();
  await expect(page.getByRole('main').or(page.getByRole('heading', { level: 1 })).first()).toBeVisible();
}

/** Desenha um traço no quadro de assinatura (dedo/mouse). */
export async function sign(page: Page) {
  const canvas = page.getByRole('img', { name: /Quadro de assinatura/ });
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.7);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) await page.mouse.move(box.x + box.width * (0.15 + i * 0.05), box.y + box.height * (0.7 - (i % 4) * 0.1), { steps: 3 });
  await page.mouse.up();
  await expect(page.getByText('Assinatura registrada no quadro.')).toBeVisible();
}

/** Linha da tabela de OS que contém o texto (número, modelo ou série). Filtra pela busca da tela para não depender da ordem da lista. */
export async function findOrder(page: Page, text: string) {
  await page.getByPlaceholder('Buscar OS, cliente ou modelo...').fill(text);
  const row = page.getByRole('row').filter({ hasText: text });
  await expect(row).toHaveCount(1);
  return row;
}

/** Abre uma aba da janela da OS (Resumo, Fotos e assinaturas, Faturamento, Histórico). */
export const osTab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(name) }).click();

/** Abre o menu "Mais ações" do rodapé da OS e escolhe um item. */
export async function osAction(page: Page, item: string) {
  await page.getByRole('button', { name: 'Mais ações' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Campo de um formulário antigo (rótulo sem ligação com o campo): pega o elemento logo depois do rótulo. */
export const fieldAfter = (page: Page, label: string) => page.locator('label', { hasText: label }).first().locator('xpath=following-sibling::*[1]');
