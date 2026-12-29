/**
 * Google Apps Script Bridge for the central CINEVERSE forwarding mailbox:
 *   ticketscineverse@gmail.com
 *
 * Important operational notes:
 * - Gmail + subaddressing routes ticketscineverse+<token>@gmail.com into this mailbox.
 * - Some external forwarders rewrite To; therefore this bridge reads Delivered-To,
 *   X-Original-To, and To headers explicitly so the backend verifies the alias token.
 * - GmailApp and UrlFetchApp are subject to Google Apps Script daily quotas and
 *   execution limits (not unlimited). Keep MAX_THREADS_PER_RUN conservative (15-20)
 *   and run on a 5-minute time-driven trigger.
 *
 * Script Properties required in Apps Script (Project Settings -> Script Properties):
 *   CINEVERSE_WEBHOOK_URL    = https://<your-host>/api/inbound/email
 *   INBOUND_WEBHOOK_SECRET   = <same secret as INBOUND_WEBHOOK_SECRET in backend .env>
 */

const PROCESSED_LABEL = 'cineverse-processed';
const MAX_THREADS_PER_RUN = 15;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT_RE = /\.(pdf|png|jpe?g|webp|eml)$/i;

function pollBookingEmailsToCineverse() {
  const props = PropertiesService.getScriptProperties();
  const webhookUrl = props.getProperty('CINEVERSE_WEBHOOK_URL');
  const secret = props.getProperty('INBOUND_WEBHOOK_SECRET');
  if (!webhookUrl || !secret) {
    throw new Error('Set CINEVERSE_WEBHOOK_URL and INBOUND_WEBHOOK_SECRET in Script Properties');
  }

  let label = GmailApp.getUserLabelByName(PROCESSED_LABEL);
  if (!label) {
    label = GmailApp.createLabel(PROCESSED_LABEL);
  }

  const threads = GmailApp.search(`-label:${PROCESSED_LABEL} in:inbox`, 0, MAX_THREADS_PER_RUN);
  for (const thread of threads) {
    let allMessagesSent = true;
    const messages = thread.getMessages();

    for (const msg of messages) {
      const deliveredTo = msg.getHeader('Delivered-To') || '';
      const originalTo = msg.getHeader('X-Original-To') || '';
      const toHeader = msg.getHeader('To') || msg.getTo() || '';
      const messageId = msg.getHeader('Message-ID') || msg.getId();

      const attachments = [];
      for (const att of msg.getAttachments({ includeInlineImages: false })) {
        const name = att.getName() || 'attachment';
        const size = att.getSize();
        if (!ALLOWED_EXT_RE.test(name) || size > MAX_ATTACHMENT_BYTES) {
          continue;
        }
        attachments.push({
          filename: name,
          content_type: att.getContentType() || 'application/octet-stream',
          content_base64: Utilities.base64Encode(att.getBytes()),
        });
      }

      const payloadObj = {
        message_id: messageId,
        envelope_recipient: deliveredTo || originalTo || toHeader,
        delivered_to: deliveredTo,
        to: toHeader,
        headers: {
          'Delivered-To': deliveredTo,
          'X-Original-To': originalTo,
          'To': toHeader,
        },
        from: msg.getFrom(),
        subject: msg.getSubject(),
        text: msg.getPlainBody() || '',
        html: msg.getBody() || '',
        attachments: attachments,
      };

      const rawBody = JSON.stringify(payloadObj);
      const ts = String(Math.floor(Date.now() / 1000));
      const sigBytes = Utilities.computeHmacSha256Signature(`${ts}.${rawBody}`, secret, Utilities.Charset.UTF_8);
      const sigHex = sigBytes.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');

      const resp = UrlFetchApp.fetch(webhookUrl, {
        method: 'post',
        contentType: 'application/json',
        payload: rawBody,
        muteHttpExceptions: true,
        headers: {
          'X-Inbound-Provider': 'signed_webhook',
          'X-Cineverse-Timestamp': ts,
          'X-Cineverse-Signature': `sha256=${sigHex}`,
        },
      });

      const code = resp.getResponseCode();
      if (code !== 200 && code !== 202 && code !== 404 && code !== 422) {
        // Retry on next trigger when transient failure or 429/503 backpressure occurs
        allMessagesSent = false;
      }
    }

    if (allMessagesSent) {
      thread.addLabel(label);
    }
  }
}
