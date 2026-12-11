import React, { useEffect, useState } from 'react';
import { Copy, Mail, MessageCircle } from 'lucide-react';
import { Button, Modal, Textarea, toast } from '../ui';
import { useApp } from '../../context/AppContext';
import { buildMessage, mailtoUrl, trackingUrlFor, whatsappUrl } from '../../lib/notifications';
import { logNotification } from '../../lib/workshop';
import type { Client, ServiceOrder, Settings } from '../../types';

/**
 * Mensagem pronta ao cliente conforme o status da OS. Nada é enviado
 * automaticamente: o técnico revisa o texto, escolhe o canal e o envio fica
 * registrado no histórico da OS.
 */
export const NotifyClient = ({
  open,
  onClose,
  order,
  client,
  settings,
  message,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  order: ServiceOrder;
  client?: Client;
  settings?: Settings | null;
  /** Texto pronto (ex.: aviso de envio). Sem ele, a mensagem vem do status da OS. */
  message?: string;
  onSent?: () => void;
}) => {
  const { messageTemplates, reloadNotices } = useApp();
  const [text, setText] = useState('');

  // Recalcula quando abre ou quando o status muda; não pisa no que o técnico digitou.
  useEffect(() => {
    if (!open) return;
    setText(message ?? buildMessage({
      order, client, settings: settings ?? undefined, trackingUrl: trackingUrlFor(window.location.origin, order), templates: messageTemplates,
    }));
  }, [open, order.id, order.status, message]); // eslint-disable-line react-hooks/exhaustive-deps

  const wa = whatsappUrl(client?.phone, text);
  const mail = mailtoUrl(client?.email, `Sua OS ${order.id} — ${order.model}`, text);

  const sent = async (channel: string) => {
    try {
      // O aviso da situação atual tira a OS da fila de pendentes (mensagem avulsa, como o aviso de envio, não).
      await logNotification(order.id, channel, text, message ? undefined : order.status);
      void reloadNotices();
      onSent?.();
    } catch (err: any) {
      toast.error('A mensagem foi aberta, mas não consegui registrar no histórico: ' + (err?.message || err));
    }
  };

  const openChannel = (url: string, channel: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    void sent(channel);
    onClose();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.');
      return;
    }
    toast.success('Mensagem copiada.');
    void sent('copiada');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Avisar o cliente"
      description={`${client?.name ?? 'Cliente'} · ${message ? 'envio' : `status: ${order.status}`}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="secondary" icon={<Copy size={16} />} onClick={copy} disabled={!text.trim()}>Copiar</Button>
          <Button variant="secondary" icon={<Mail size={16} />} onClick={() => mail && openChannel(mail, 'e-mail')} disabled={!mail || !text.trim()} title={mail ? undefined : 'Cliente sem e-mail válido'}>
            E-mail
          </Button>
          <Button icon={<MessageCircle size={16} />} onClick={() => wa && openChannel(wa, 'WhatsApp')} disabled={!wa || !text.trim()} title={wa ? undefined : 'Cliente sem telefone válido'}>
            WhatsApp
          </Button>
        </>
      }
    >
      <p className="mb-2 text-xs text-muted">Revise a mensagem antes de enviar. O link de acompanhamento já está incluído.</p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} aria-label="Mensagem ao cliente" />
      {!wa && <p className="mt-2 text-xs text-amber-700">Este cliente não tem um telefone válido cadastrado; use e-mail ou copie a mensagem.</p>}
    </Modal>
  );
};
