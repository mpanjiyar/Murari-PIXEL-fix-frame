import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export type EmailDeliveryStatus =
  | 'sent'
  | 'failed'
  | 'pending'
  | 'skipped_no_email'
  | 'not_configured';

export interface ApprovalEmailPayload {
  orderId: string;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string;
  productName: string;
  amount: number;
  currency?: string;
  utrReference?: string | null;
  masterDriveLink: string;
  approvedAt?: string | null;
  supportEmail?: string;
  supportPhone?: string;
}

export interface EmailDeliveryResult {
  status: EmailDeliveryStatus;
  provider: 'resend' | 'smtp' | 'none';
  recipient?: string;
  messageId?: string;
  sentAt?: string;
  error?: string;
}

const DEFAULT_MEGA_DRIVE_URL =
  'https://drive.google.com/drive/folders/1jkXdin8dyQ99mYKxC2JOczG8e7EHlF3C?usp=sharing';

/**
 * Strict email validator that also blocks CR/LF characters to prevent header injection.
 */
export function isValidEmailAddress(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (/[\r\n]/.test(trimmed)) return false;
  return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/.test(
    trimmed
  );
}

/**
 * HTML-escapes any untrusted text interpolated into outbound HTML emails.
 */
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates outbound Google Drive link strictly to https:// (blocks javascript:, data:, etc.).
 */
function sanitizeHttpsUrl(url: string | undefined | null): string {
  const candidate = typeof url === 'string' ? url.trim() : '';
  if (candidate && candidate.startsWith('https://') && !candidate.includes('vault-access')) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // fall through to default
    }
  }
  return DEFAULT_MEGA_DRIVE_URL;
}

/**
 * Returns non-secret email transport readiness information for server & admin diagnostics.
 */
export function getEmailServiceStatus(): {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  fromAddress: string;
} {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || process.env.GMAIL_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').trim();
  const emailFrom = (process.env.EMAIL_FROM || smtpUser || 'onboarding@resend.dev').trim();

  if (resendKey) {
    return { configured: true, provider: 'resend', fromAddress: emailFrom };
  }
  if ((smtpHost && smtpUser && smtpPass) || (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)) {
    return { configured: true, provider: 'smtp', fromAddress: emailFrom };
  }
  return { configured: false, provider: 'none', fromAddress: emailFrom };
}

let cachedSmtpTransporter: Transporter | null = null;
let cachedSmtpFingerprint = '';

function getSmtpTransporter(): Transporter | null {
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  const smtpHost = (process.env.SMTP_HOST || (gmailUser ? 'smtp.gmail.com' : '')).trim();
  const smtpPort = Number(process.env.SMTP_PORT || (gmailUser ? 465 : 587));
  const smtpSecure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === 'true'
      : smtpPort === 465;
  const smtpUser = (process.env.SMTP_USER || gmailUser).trim();
  const smtpPass = (process.env.SMTP_PASS || gmailPass).trim();

  if (!smtpHost || !smtpUser || !smtpPass) {
    return null;
  }

  const fingerprint = `${smtpHost}:${smtpPort}:${smtpSecure}:${smtpUser}`;
  if (cachedSmtpTransporter && cachedSmtpFingerprint === fingerprint) {
    return cachedSmtpTransporter;
  }

  cachedSmtpTransporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  cachedSmtpFingerprint = fingerprint;
  return cachedSmtpTransporter;
}

function buildApprovalEmailContent(payload: ApprovalEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const safeDriveUrl = sanitizeHttpsUrl(payload.masterDriveLink);
  const cleanName = (payload.customerName || 'Valued Customer').trim().replace(/[\r\n]/g, ' ');
  const cleanOrderId = (payload.orderId || '').trim().replace(/[\r\n]/g, '');
  const cleanProduct = (payload.productName || '150K+ MEGA PACK — REELS & SHORTS').trim();
  const currencySymbol = !payload.currency || payload.currency === 'INR' ? '₹' : `${payload.currency} `;
  const formattedAmount = `${currencySymbol}${Math.round(Number(payload.amount || 199))}`;
  const supportEmail = (payload.supportEmail || 'Mpanjiyar100@gmail.com').trim();
  const supportPhone = (payload.supportPhone || '+91 86388 75231').trim();
  const approvedDate = payload.approvedAt
    ? new Date(payload.approvedAt).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  const subject = `Order Approved (${cleanOrderId}) — Your Google Drive Mega Download Link Is Ready`;

  const text = [
    `Hello ${cleanName},`,
    '',
    `Great news! Your Puja Offer order (${cleanOrderId}) has been verified and marked as APPROVED.`,
    '',
    `Product: ${cleanProduct}`,
    `Amount Paid: ${formattedAmount}`,
    payload.utrReference ? `UPI UTR Reference: ${payload.utrReference}` : null,
    `Approved At: ${approvedDate}`,
    '',
    'YOUR GOOGLE DRIVE MEGA DOWNLOAD LINK:',
    safeDriveUrl,
    '',
    'How to access:',
    '1. Click or paste the Google Drive link above into your browser.',
    '2. Sign in to your Google account if prompted.',
    '3. Browse all 9 organized video categories or add a shortcut to your own Google Drive.',
    '',
    `Need help? Reply or contact us at ${supportEmail} or ${supportPhone}.`,
    '',
    'Thank you,',
    'TechVanta · Murari Panjiyar',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#111827;border:1px solid #1f2937;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#059669,#0d9488);padding:28px 24px;text-align:center;">
              <div style="display:inline-block;background:rgba(255,255,255,0.18);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;padding:6px 14px;border-radius:999px;margin-bottom:12px;">
                Payment Verified &amp; Order Approved
              </div>
              <h1 style="margin:0;color:#ffffff;font-size:24px;line-height:1.3;font-weight:800;">
                Your Google Drive Mega Link Is Ready!
              </h1>
              <p style="margin:8px 0 0;color:#d1fae5;font-size:14px;line-height:1.5;">
                ${escapeHtml(cleanProduct)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#f8fafc;">
                Hello <strong>${escapeHtml(cleanName)}</strong>,
              </p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#cbd5e1;">
                Your payment has been confirmed and your order status is now <strong style="color:#34d399;">Approved</strong>. You now have lifetime access to the complete Google Drive Mega Pack folder.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0b1220;border:1px solid #1e293b;border-radius:14px;margin-bottom:24px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;color:#cbd5e1;">
                      <tr>
                        <td style="padding:5px 0;color:#94a3b8;">Order ID</td>
                        <td align="right" style="padding:5px 0;color:#f8fafc;font-weight:700;font-family:monospace;">${escapeHtml(cleanOrderId)}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 0;color:#94a3b8;">Amount Paid</td>
                        <td align="right" style="padding:5px 0;color:#34d399;font-weight:700;">${escapeHtml(formattedAmount)}</td>
                      </tr>
                      ${
                        payload.utrReference
                          ? `<tr>
                        <td style="padding:5px 0;color:#94a3b8;">UPI UTR Ref</td>
                        <td align="right" style="padding:5px 0;color:#fbbf24;font-weight:700;font-family:monospace;">${escapeHtml(payload.utrReference)}</td>
                      </tr>`
                          : ''
                      }
                      <tr>
                        <td style="padding:5px 0;color:#94a3b8;">Approved On</td>
                        <td align="right" style="padding:5px 0;color:#e2e8f0;">${escapeHtml(approvedDate)}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <div style="text-align:center;margin:24px 0;">
                <a href="${escapeHtml(safeDriveUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:linear-gradient(135deg,#10b981,#14b8a6);color:#ffffff;text-decoration:none;font-weight:800;font-size:15px;padding:15px 28px;border-radius:12px;letter-spacing:0.4px;">
                  Open Mega Download Link (Google Drive) &rarr;
                </a>
              </div>

              <div style="background-color:#0b1220;border:1px solid #1e293b;border-radius:12px;padding:14px 16px;margin-bottom:20px;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#94a3b8;font-weight:700;margin-bottom:6px;">
                  Direct Google Drive URL
                </div>
                <a href="${escapeHtml(safeDriveUrl)}" target="_blank" rel="noopener noreferrer" style="font-family:monospace;font-size:12px;color:#34d399;word-break:break-all;text-decoration:underline;">
                  ${escapeHtml(safeDriveUrl)}
                </a>
              </div>

              <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8;">
                Keep this email for future access. You can also check your order anytime under <strong>Track My Order</strong> on our website using your Order ID or registered mobile number.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#0b1220;border-top:1px solid #1e293b;padding:18px 24px;text-align:center;font-size:12px;color:#94a3b8;">
              Need help? Contact us at
              <a href="mailto:${escapeHtml(supportEmail)}" style="color:#fbbf24;text-decoration:none;">${escapeHtml(supportEmail)}</a>
              &bull; ${escapeHtml(supportPhone)}
              <div style="margin-top:6px;color:#64748b;font-size:11px;">
                TechVanta &bull; Murari Panjiyar
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

/**
 * Sends the automated order-approval email containing the Google Drive Mega Download link.
 * Supports Resend HTTP API (`RESEND_API_KEY`) and Nodemailer SMTP (`SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` or `GMAIL_USER`/`GMAIL_APP_PASSWORD`).
 */
export async function sendOrderApprovalEmail(
  payload: ApprovalEmailPayload
): Promise<EmailDeliveryResult> {
  const recipient = typeof payload.customerEmail === 'string' ? payload.customerEmail.trim() : '';

  if (!recipient) {
    return {
      status: 'skipped_no_email',
      provider: 'none',
      error: 'No customer email address was provided for this order.',
    };
  }

  if (!isValidEmailAddress(recipient)) {
    return {
      status: 'failed',
      provider: 'none',
      recipient,
      error: 'Customer email address is not a valid email format.',
    };
  }

  const { subject, html, text } = buildApprovalEmailContent(payload);
  const fromName = (process.env.EMAIL_FROM_NAME || 'TechVanta · Puja Offer').trim().replace(/[\r\n]/g, '');
  const resendKey = (process.env.RESEND_API_KEY || '').trim();

  // 1. Prefer Resend HTTP API when RESEND_API_KEY is configured
  if (resendKey) {
    const fromEmail = (process.env.EMAIL_FROM || 'onboarding@resend.dev').trim().replace(/[\r\n]/g, '');
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${fromName} <${fromEmail}>`,
          to: [recipient],
          reply_to: payload.supportEmail || 'Mpanjiyar100@gmail.com',
          subject,
          html,
          text,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const errMsg = data?.message || data?.error?.message || `Resend returned HTTP ${response.status}`;
        console.error(`[EmailService] Resend delivery failed for ${payload.orderId}:`, errMsg);
        return {
          status: 'failed',
          provider: 'resend',
          recipient,
          error: errMsg,
        };
      }

      const sentAt = new Date().toISOString();
      console.log(`[EmailService] Approval email sent via Resend to ${recipient} for order ${payload.orderId} (id: ${data?.id || 'ok'})`);
      return {
        status: 'sent',
        provider: 'resend',
        recipient,
        messageId: data?.id || undefined,
        sentAt,
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to connect to Resend API';
      console.error(`[EmailService] Resend exception for ${payload.orderId}:`, errMsg);
      return {
        status: 'failed',
        provider: 'resend',
        recipient,
        error: errMsg,
      };
    }
  }

  // 2. Fallback to Nodemailer SMTP (works with Gmail App Password, Brevo, Zoho, Postmark, SendGrid, AWS SES, etc.)
  const transporter = getSmtpTransporter();
  if (transporter) {
    const smtpUser = (process.env.SMTP_USER || process.env.GMAIL_USER || '').trim();
    const fromEmail = (process.env.EMAIL_FROM || smtpUser).trim().replace(/[\r\n]/g, '');
    try {
      const info = await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to: recipient,
        replyTo: payload.supportEmail || 'Mpanjiyar100@gmail.com',
        subject,
        text,
        html,
      });

      const sentAt = new Date().toISOString();
      console.log(`[EmailService] Approval email sent via SMTP to ${recipient} for order ${payload.orderId} (messageId: ${info.messageId})`);
      return {
        status: 'sent',
        provider: 'smtp',
        recipient,
        messageId: info.messageId,
        sentAt,
      };
    } catch (err: any) {
      const errMsg = err?.message || 'SMTP delivery failed';
      console.error(`[EmailService] SMTP error for ${payload.orderId}:`, errMsg);
      return {
        status: 'failed',
        provider: 'smtp',
        recipient,
        error: errMsg,
      };
    }
  }

  // 3. No email provider configured in server environment variables
  console.warn(
    `[EmailService] Automated email skipped for order ${payload.orderId} (${recipient}): configure RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in server secrets.`
  );
  return {
    status: 'not_configured',
    provider: 'none',
    recipient,
    error: 'Email service secrets not configured yet. Add RESEND_API_KEY or SMTP_HOST, SMTP_USER, and SMTP_PASS in Settings -> Secrets.',
  };
}
