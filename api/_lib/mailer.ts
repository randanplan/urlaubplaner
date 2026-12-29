import nodemailer from 'nodemailer';

export type MailProviderKind = 'resend' | 'microsoft365' | 'smtp' | 'none';

export interface MailProviderStatus {
  configured: boolean;
  provider: MailProviderKind;
  testOverrideActive: boolean;
}

export interface SendMailInput {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
}

export interface SendMailResult {
  sent: boolean;
  provider: MailProviderKind;
  skippedReason?: string;
}

function hasResendConfig(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function hasM365GraphConfig(): boolean {
  return Boolean(
    process.env.M365_TENANT_ID?.trim() &&
      process.env.M365_CLIENT_ID?.trim() &&
      process.env.M365_CLIENT_SECRET?.trim() &&
      process.env.M365_SENDER_EMAIL?.trim(),
  );
}

function hasSmtpConfig(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim(),
  );
}

export function resolveMailProvider(): MailProviderKind {
  const explicit = (process.env.MAIL_PROVIDER || 'auto').trim().toLowerCase();
  if (explicit === 'disabled' || explicit === 'none') return 'none';
  if (explicit === 'resend') return hasResendConfig() ? 'resend' : 'none';
  if (explicit === 'microsoft365' || explicit === 'm365') {
    if (hasM365GraphConfig()) return 'microsoft365';
    if (hasSmtpConfig()) return 'smtp';
    return 'none';
  }
  if (explicit === 'smtp') return hasSmtpConfig() ? 'smtp' : 'none';

  // Auto-detection priority: Microsoft 365 Graph -> SMTP (e.g. smtp.office365.com) -> Resend
  if (hasM365GraphConfig()) return 'microsoft365';
  if (hasSmtpConfig()) return 'smtp';
  if (hasResendConfig()) return 'resend';
  return 'none';
}

export function getMailProviderStatus(): MailProviderStatus {
  const provider = resolveMailProvider();
  return {
    configured: provider !== 'none',
    provider,
    testOverrideActive: Boolean(process.env.MAIL_TEST_OVERRIDE_TO?.trim()),
  };
}

export function getPublicAppUrl(): string {
  const explicit = process.env.APP_BASE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return vercelUrl.startsWith('http') ? vercelUrl.replace(/\/+$/, '') : `https://${vercelUrl}`;
  }
  return 'https://urlaubsplanner-two.vercel.app';
}

async function sendViaResend(
  recipients: string[],
  subject: string,
  html: string,
  text: string,
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY!.trim();
  const from =
    process.env.MAIL_FROM?.trim() || 'DACHSER Koblenz Urlaubsplanner <onboarding@resend.dev>';

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: recipients,
      subject,
      html,
      text,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
}

async function sendViaMicrosoft365Graph(
  recipients: string[],
  subject: string,
  html: string,
): Promise<void> {
  const tenantId = process.env.M365_TENANT_ID!.trim();
  const clientId = process.env.M365_CLIENT_ID!.trim();
  const clientSecret = process.env.M365_CLIENT_SECRET!.trim();
  const senderEmail = process.env.M365_SENDER_EMAIL!.trim();

  const tokenParams = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
      signal: AbortSignal.timeout(8000),
    },
  );

  if (!tokenRes.ok) {
    throw new Error(`Microsoft 365 OAuth HTTP ${tokenRes.status}`);
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('Microsoft 365 OAuth lieferte kein access_token.');
  }

  const mailRes = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(senderEmail)}/sendMail`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          subject,
          body: {
            contentType: 'HTML',
            content: html,
          },
          toRecipients: recipients.map((address) => ({
            emailAddress: { address },
          })),
        },
        saveToSentItems: false,
      }),
      signal: AbortSignal.timeout(8000),
    },
  );

  if (!mailRes.ok) {
    const body = await mailRes.text().catch(() => '');
    throw new Error(`Microsoft Graph sendMail HTTP ${mailRes.status}: ${body.slice(0, 200)}`);
  }
}

async function sendViaSmtp(
  recipients: string[],
  subject: string,
  html: string,
  text: string,
): Promise<void> {
  const host = process.env.SMTP_HOST!.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER!.trim();
  const pass = process.env.SMTP_PASS!.trim();
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const from = process.env.MAIL_FROM?.trim() || `DACHSER Koblenz Urlaubsplanner <${user}>`;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure,
    auth: { user, pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });

  await transporter.sendMail({
    from,
    to: recipients.join(', '),
    subject,
    html,
    text,
  });
}

/**
 * Sends a notification email through the configured provider (Resend, Microsoft 365 Graph, or SMTP).
 * Never throws — logs errors so email outages never break core absence operations.
 */
export async function sendNotificationEmail(input: SendMailInput): Promise<SendMailResult> {
  const provider = resolveMailProvider();
  if (provider === 'none') {
    return { sent: false, provider, skippedReason: 'no_provider_configured' };
  }

  const rawRecipients = (Array.isArray(input.to) ? input.to : [input.to])
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));

  if (rawRecipients.length === 0) {
    return { sent: false, provider, skippedReason: 'no_recipients' };
  }

  const testOverride = process.env.MAIL_TEST_OVERRIDE_TO?.trim();
  const recipients = testOverride ? [testOverride] : [...new Set(rawRecipients)];
  const subject = testOverride
    ? `[Test → ${rawRecipients.join(', ')}] ${input.subject}`
    : input.subject;

  try {
    if (provider === 'resend') {
      await sendViaResend(recipients, subject, input.html, input.text);
    } else if (provider === 'microsoft365') {
      await sendViaMicrosoft365Graph(recipients, subject, input.html);
    } else if (provider === 'smtp') {
      await sendViaSmtp(recipients, subject, input.html, input.text);
    }
    return { sent: true, provider };
  } catch (err) {
    console.error(`[mailer:${provider}] E-Mail-Versand fehlgeschlagen:`, err);
    return { sent: false, provider, skippedReason: 'send_error' };
  }
}
