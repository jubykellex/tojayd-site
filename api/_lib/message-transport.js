'use strict';

function createTransport(env = process.env, opts = {}) {
  const mode = env.MESSAGE_DISPATCH_MODE === 'live' ? 'live' : 'draft';
  const fetchImpl = opts.fetchImpl || global.fetch;
  const send = async ({ to, body, attachmentUrl, messageType, bookingRef }) => {
    if (mode !== 'live') return { status: 'draft', preview: { recipient: to || '', channel: 'whatsapp', body: String(body || ''), attachment: attachmentUrl || null, messageType, bookingRef, generatedAt: new Date().toISOString() } };
    if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) throw new Error('Live WhatsApp credentials are not configured.');
    if (!fetchImpl) throw new Error('WhatsApp transport is unavailable.');
    const payload = attachmentUrl ? { messaging_product: 'whatsapp', to, type: 'document', document: { link: attachmentUrl, caption: String(body || '') } }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: String(body || '') } };
    const r = await fetchImpl('https://graph.facebook.com/v20.0/' + encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID) + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WHATSAPP_ACCESS_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('WhatsApp message dispatch failed.');
    return { status: 'sent' };
  };
  return { mode, send };
}
module.exports = { createTransport };
