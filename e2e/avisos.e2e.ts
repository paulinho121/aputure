import { expect, test, type Page } from '@playwright/test';
import { openAs } from './helpers';

/** O WhatsApp abre numa aba nova: aqui só guardamos o endereço que o sistema tentou abrir. */
async function captureWindowOpen(page: Page) {
  await page.addInitScript(() => {
    (window as any).__opened = [];
    window.open = ((u: string) => { (window as any).__opened.push(String(u)); return null; }) as typeof window.open;
  });
}
const pendingCount = async (page: Page) => Number((await page.getByRole('heading', { name: /Pendentes \(\d+\)/ }).textContent())!.match(/\((\d+)\)/)![1]);
const row = (page: Page, os: string) => page.getByRole('listitem').filter({ hasText: os });

test.describe('avisos ao cliente', () => {
  test('Avisar abre o WhatsApp com a mensagem pronta e tira a OS da fila', async ({ page }) => {
    await captureWindowOpen(page);
    await openAs(page, 'atendente', '/avisos');
    await expect(page.getByRole('heading', { name: /Pendentes \(\d+\)/ })).toBeVisible();
    const before = await pendingCount(page);
    expect(before).toBeGreaterThan(0);
    await expect(page.getByLabel(`${before} avisos pendentes`)).toBeVisible(); // contador do menu

    const item = row(page, 'OS-2026-0006'); // Pronto, cliente com telefone
    await item.getByRole('button', { name: 'Avisar' }).click();
    const message = page.getByLabel('Mensagem ao cliente');
    await expect(message).toHaveValue(/Olá, Rafael!.*está pronto/s);
    await page.getByRole('button', { name: /WhatsApp/ }).click();

    const opened = await page.evaluate(() => (window as any).__opened as string[]);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^https:\/\/wa\.me\/55\d+\?text=Ol%C3%A1%2C%20Rafael/);
    expect(opened[0]).toContain('tracking%2FOS-2026-0006'); // o link de acompanhamento vai na mensagem
    await expect(page.getByRole('heading', { name: `Pendentes (${before - 1})` })).toBeVisible();
    await expect(item).toHaveCount(0);
  });

  test('"Já avisei" tira da fila e o aviso fica em "Já avisados"', async ({ page }) => {
    await openAs(page, 'atendente', '/avisos');
    const before = await pendingCount(page);
    await row(page, 'OS-2026-0015').getByRole('button', { name: /Já avisei/ }).click();
    await expect(page.getByRole('heading', { name: `Pendentes (${before - 1})` })).toBeVisible();
    await page.getByRole('button', { name: 'Mostrar' }).click();
    await expect(row(page, 'OS-2026-0015')).toContainText('Avisado por outro meio');
  });

  test('só o administrador edita o texto das mensagens', async ({ page }) => {
    await openAs(page, 'atendente', '/avisos');
    await expect(page.getByRole('heading', { name: /Pendentes/ })).toBeVisible();
    await expect(page.getByText('Textos das mensagens')).toHaveCount(0);

    await openAs(page, 'admin', '/avisos');
    const box = page.getByLabel('Texto da mensagem para Pronto');
    await expect(box).toBeVisible();
    await box.fill('Oi {nome}, tudo pronto com o {modelo} ({os})! {link}');
    await expect(page.getByText(/Como o cliente vê: Oi Beatriz/)).toBeVisible();
    await box.fill('Olá {cliente}, texto com variável inválida aqui');
    await expect(page.getByRole('alert')).toContainText('{cliente}');
    await box.fill('Oi {nome}, tudo pronto com o {modelo} ({os})! {link}');
    await box.locator('xpath=ancestor::*[.//button[normalize-space()="Salvar texto"]][1]').getByRole('button', { name: 'Salvar texto' }).click();

    // A mensagem de uma OS "Pronto" já usa o texto novo.
    await row(page, 'OS-2026-0006').getByRole('button', { name: 'Avisar' }).click();
    await expect(page.getByLabel('Mensagem ao cliente')).toHaveValue(/^Oi Rafael, tudo pronto com o LS 300d II \(OS-2026-0006\)!/);
  });
});
