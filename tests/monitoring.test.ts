import { describe, expect, it } from 'vitest';
import { captureError, monitoringEnabled, scrubEvent, scrubText, scrubUrl, setMonitoringUser } from '../lib/monitoring';

describe('monitoramento: privacidade', () => {
  it('só liga com DSN, fora do desenvolvimento e do modo demo', () => {
    expect(monitoringEnabled({ VITE_SENTRY_DSN: 'https://k@o.ingest.sentry.io/1', MODE: 'production' })).toBe(true);
    expect(monitoringEnabled({ MODE: 'production' })).toBe(false);
    expect(monitoringEnabled({ VITE_SENTRY_DSN: 'x', DEV: true, MODE: 'development' })).toBe(false);
    expect(monitoringEnabled({ VITE_SENTRY_DSN: 'x', MODE: 'demo' })).toBe(false);
  });

  it('endereços ficam só com a tela: sem consulta, sem id/chave e sem fragmento de login', () => {
    expect(scrubUrl('https://mcitech.vercel.app/#/tracking/OS-2026-0262?token=abc123')).toBe('https://mcitech.vercel.app/#/tracking/:id');
    expect(scrubUrl('https://mcitech.vercel.app/#/orders')).toBe('https://mcitech.vercel.app/#/orders');
    expect(scrubUrl('https://mcitech.vercel.app/?a=1#/convite/9f1c2b3d-aaaa-bbbb-cccc-1234567890ab')).toBe('https://mcitech.vercel.app/#/convite/:id');
    expect(scrubUrl('https://mcitech.vercel.app/#access_token=eyJxxx&type=recovery')).toBe('https://mcitech.vercel.app/#[removido]');
    expect(scrubUrl('não é endereço')).toBe('[endereço removido]');
  });

  it('textos perdem e-mail, JWT, UUID e chaves longas', () => {
    expect(scrubText('Falha para ana@empresa.com.br')).toBe('Falha para [email]');
    expect(scrubText('token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk ruim')).toBe('token [segredo] ruim');
    expect(scrubText('user 123e4567-e89b-12d3-a456-426614174000 não achado')).toBe('user [segredo] não achado');
    expect(scrubText('Saldo insuficiente de Fonte (F1)')).toBe('Saldo insuficiente de Fonte (F1)');
  });

  it('o evento sai sem cookies, cabeçalhos, corpo, e-mail/IP; só o id do usuário', () => {
    const e = scrubEvent({
      request: { url: 'https://x.app/#/tracking/OS-1?token=zzz', query_string: 'token=zzz', cookies: { a: 1 }, data: { senha: '1' }, headers: { Authorization: 'Bearer abc' } },
      user: { id: 'u1', email: 'a@b.com', ip_address: '1.2.3.4' },
      message: 'erro de ana@x.com',
      exception: { values: [{ value: 'Cliente joao@x.com não encontrado' }] },
      breadcrumbs: [{ message: 'abriu a@b.com', data: { to: 'https://x.app/#/tracking/OS-1?token=zzz', status: 200 } }],
    });
    expect(e.request).toEqual({ url: 'https://x.app/#/tracking/:id' });
    expect(e.user).toEqual({ id: 'u1' });
    expect(e.message).toBe('erro de [email]');
    expect(e.exception.values[0].value).toBe('Cliente [email] não encontrado');
    expect(e.breadcrumbs[0]).toEqual({ message: 'abriu [email]', data: { to: 'https://x.app/#/tracking/:id', status: 200 } });
  });

  it('desligado, as chamadas não fazem nada nem quebram', () => {
    expect(() => { captureError(new Error('x'), { a: 1 }); setMonitoringUser({ id: 'u' }); setMonitoringUser(null); }).not.toThrow();
  });
});
