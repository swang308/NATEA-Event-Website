type EmailRecipient = { email: string; name?: string; locale?: string };
import { createClient } from "@supabase/supabase-js";

// Makes text safe to put inside email HTML. A name like "<b>Hi</b>" then shows as plain text instead of being treated as HTML.
export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendBrevoEmail(subject: string, recipients: EmailRecipient[], htmlContent: string) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || "NATEA";
  if (!apiKey || !senderEmail || recipients.length === 0) {
    console.warn("Brevo email skipped: missing configuration or recipients.");
    return;
  }
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "accept": "application/json", "api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({ sender: { email: senderEmail, name: senderName }, to: recipients.map(({ email, name }) => ({ email, name })), subject, htmlContent }),
  });
  if (!response.ok) throw new Error(`Brevo email failed: ${response.status}`);
}

export async function sendPublishedEventAnnouncement(title: string, description: string, location: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.warn("Brevo announcement skipped: Supabase service-role configuration is missing.");
    return;
  }
  const adminClient = createClient(url, serviceKey);
  const { data: subscribers, error } = await adminClient.from("newsletter_subscribers").select("email, name");
  if (error) throw new Error(`Unable to load announcement subscribers: ${error.message}`);
  await sendBrevoEmail(`New NATEA event: ${title}`, (subscribers ?? []).map((subscriber) => ({ email: subscriber.email, name: subscriber.name ?? undefined })), `<h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p><p>${escapeHtml(location)}</p>`);
}

export async function getAdminEmailRecipients(): Promise<EmailRecipient[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return [];
  const adminClient = createClient(url, serviceKey);
  const { data: admins, error } = await adminClient.from("profiles").select("email, display_name, preferred_language").eq("role", "admin");
  if (error) throw new Error(`Unable to load admin recipients: ${error.message}`);
  return (admins ?? []).map((admin) => ({ email: admin.email, name: admin.display_name, locale: admin.preferred_language }));
}

export async function getProfileEmailRecipient(userId: string): Promise<EmailRecipient | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const adminClient = createClient(url, serviceKey);
  const { data: profile, error } = await adminClient.from("profiles").select("email, display_name, preferred_language").eq("id", userId).maybeSingle();
  if (error) throw new Error(`Unable to load profile recipient: ${error.message}`);
  return profile ? { email: profile.email, name: profile.display_name, locale: profile.preferred_language } : null;
}

export async function sendPaymentReminderEmail({
  toEmail,
  toName,
  eventTitle,
  amount,
  deadline,
  eventUrl,
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  amount: string;
  deadline: string;
  eventUrl: string;
}) {
  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">Payment reminder: ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, you RSVP'd for <strong>${escapeHtml(eventTitle)}</strong> but haven't paid yet. Please send <strong>${escapeHtml(amount)}</strong> by e-Transfer by <strong>${escapeHtml(deadline)}</strong> to keep your spot. The e-Transfer email is on the event page.</p>
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(eventUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">View event</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`Payment reminder: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}


export async function sendRsvpConfirmationEmail({
  toEmail,
  toName,
  eventTitle,
  eventDate,
  eventLocation,
  eventUrl,
  totalCents,
  guestName,
  etransferEmail,
  deadline,
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  eventDate: string;
  eventLocation: string;
  eventUrl: string;
  totalCents: number;
  guestName: string | null;
  etransferEmail: string | null;
  deadline: string | null;
}) {
  const total = `$${(totalCents / 100).toFixed(2)} CAD`;
  const isPaidEvent = totalCents > 0;
  const paymentBlock = isPaidEvent
    ? `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">Please send <strong>${escapeHtml(total)}</strong> by e-Transfer to <strong>${escapeHtml(etransferEmail ?? "the organizer")}</strong>${deadline ? ` by <strong>${escapeHtml(deadline)}</strong>` : ""}.</p>
       <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">After you send it, go to My Events and click "I've sent it" so the organizer can confirm your payment.</p>`
    : `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">This event is free — no payment needed.</p>`;
  const guestBlock = guestName
    ? `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">Guest: <strong>${escapeHtml(guestName)}</strong></p>`
    : "";

  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">You're going to ${escapeHtml(eventTitle)}!</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, thanks for signing up. Here are the details:</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📅 ${escapeHtml(eventDate)}</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📍 ${escapeHtml(eventLocation)}</p>
    ${guestBlock}
    ${paymentBlock}
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(eventUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">View event</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`You're going to ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendPaymentConfirmedEmail({
  toEmail,
  toName,
  eventTitle,
  eventDate,
  eventLocation,
  eventUrl,
  totalCents,
  guestName,
  method = "e-transfer",
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  eventDate: string;
  eventLocation: string;
  eventUrl: string;
  totalCents: number;
  guestName: string | null;
  method?: "card" | "e-transfer";
}) {
  const total = `$${(totalCents / 100).toFixed(2)} CAD`;
  // Card payments are confirmed automatically by Stripe; e-Transfers are confirmed by the organizer.
  const confirmation =
    method === "card"
      ? `we received your card payment of <strong>${escapeHtml(total)}</strong> for <strong>${escapeHtml(eventTitle)}</strong>.`
      : `the organizer confirmed your payment of <strong>${escapeHtml(total)}</strong> for <strong>${escapeHtml(eventTitle)}</strong>.`;
  const guestBlock = guestName
    ? `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">Guest: <strong>${escapeHtml(guestName)}</strong></p>`
    : "";

  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">Your payment was confirmed!</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, ${confirmation} You're all set — see you there!</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📅 ${escapeHtml(eventDate)}</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📍 ${escapeHtml(eventLocation)}</p>
    ${guestBlock}
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(eventUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">View event</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`Your payment was confirmed: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendPaymentReportedEmail({
  toEmail,
  toName,
  attendeeName,
  eventTitle,
  eventDate,
  totalCents,
  guestName,
  deadline,
  reviewUrl,
}: {
  toEmail: string;
  toName: string;
  attendeeName: string;
  eventTitle: string;
  eventDate: string;
  totalCents: number;
  guestName: string | null;
  deadline: string;
  reviewUrl: string;
}) {
  const total = `$${(totalCents / 100).toFixed(2)} CAD`;
  const guestBlock = guestName
    ? `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">Guest: <strong>${escapeHtml(guestName)}</strong></p>`
    : "";

  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">Payment reported for ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, <strong>${escapeHtml(attendeeName)}</strong> reported a payment of <strong>${escapeHtml(total)}</strong> for <strong>${escapeHtml(eventTitle)}</strong>.</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📅 ${escapeHtml(eventDate)}</p>
    ${guestBlock}
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Please review and confirm the e-Transfer before the deadline of <strong>${escapeHtml(deadline)}</strong>.</p>
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(reviewUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">Review payment confirmations</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`Payment reported for ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendEventReminderEmail({
  toEmail,
  toName,
  eventTitle,
  eventDate,
  eventLocation,
  eventUrl,
  guestName,
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  eventDate: string;
  eventLocation: string;
  eventUrl: string;
  guestName: string | null;
}) {
  const guestBlock = guestName
    ? `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">Guest: <strong>${escapeHtml(guestName)}</strong></p>`
    : "";

  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">See you soon — ${escapeHtml(eventTitle)}!</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, your event is coming up. Here are the details:</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📅 ${escapeHtml(eventDate)}</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📍 ${escapeHtml(eventLocation)}</p>
    ${guestBlock}
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(eventUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">View event</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`Reminder: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendChoicesFormEmail({
  toEmail,
  toName,
  eventTitle,
  eventDate,
  choicesUrl,
  cutoffText,
  hasGuest,
  isReminder,
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  eventDate: string;
  choicesUrl: string;
  cutoffText: string | null;
  hasGuest: boolean;
  isReminder: boolean;
}) {
  const guestLine = hasGuest ? " and your guest" : "";
  const cutoffLine = cutoffText
    ? `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Please finish by <strong>${escapeHtml(cutoffText)}</strong>. You can change your picks until then.</p>`
    : "";

  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">${isReminder ? "Reminder: " : ""}Please choose your picks for ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, the organizer needs to know your choices (like food and drinks) for you${guestLine}.</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">📅 ${escapeHtml(eventDate)}</p>
    ${cutoffLine}
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Log in to your NATEA account, then fill in the short form.</p>
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(choicesUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">Choose now</a>
    </p>
    <p style="font-size: 13px; line-height: 1.6; color: #888888; margin: 0;">If the page asks you to log in, log in first, then open My events and tap “Choose now”.</p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`${isReminder ? "Reminder: " : ""}Please choose your picks for ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendWaitlistPromotedEmail({
  toEmail,
  toName,
  eventTitle,
  eventDate,
  eventLocation,
  eventUrl,
  amount,
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  eventDate: string;
  eventLocation: string;
  eventUrl: string;
  amount: string | null;
}) {
  // Free events have nothing to pay, so do not ask for an e-Transfer.
  const nextStep = amount
    ? `Please send <strong>${escapeHtml(amount)}</strong> by e-Transfer to confirm your spot. The e-Transfer email is on the event page.`
    : "You're all set, and no payment is needed. See you there!";
  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">You're in — ${escapeHtml(eventTitle)}!</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, a spot opened up and you've been moved off the waitlist. ${nextStep}</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📅 ${escapeHtml(eventDate)}</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📍 ${escapeHtml(eventLocation)}</p>
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(eventUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">View event</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`You're in: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendRefundRequestedEmail({
  toEmail,
  toName,
  attendeeName,
  attendeeEmail,
  refundEmail,
  eventTitle,
  eventDate,
  amount,
  reviewUrl,
}: {
  toEmail: string;
  toName: string;
  attendeeName: string;
  attendeeEmail: string;
  refundEmail: string;
  eventTitle: string;
  eventDate: string;
  amount: string;
  reviewUrl: string;
}) {
  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="color: #ffffff; font-size: 22px; font-weight: bold;">NATEA</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px;">Refund requested: ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6;">Hi ${escapeHtml(toName)}, <strong>${escapeHtml(attendeeName)}</strong> (${escapeHtml(attendeeEmail)}) requested a refund of <strong>${escapeHtml(amount)}</strong> for <strong>${escapeHtml(eventTitle)}</strong> (${escapeHtml(eventDate)}).</p>
    <p style="font-size: 15px; line-height: 1.6;">Please send the refund by e-Transfer to: <strong>${escapeHtml(refundEmail)}</strong></p>
    <p style="margin: 28px 0; text-align: center;"><a href="${escapeHtml(reviewUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">Review refund</a></p>
  </div>
</div>`;
  await sendBrevoEmail(`Refund requested: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendEventApprovalEmail({
  toEmail,
  toName,
  organizerName,
  eventTitle,
  eventDate,
  eventLocation,
  priceCents,
  capacity,
  reviewUrl,
}: {
  toEmail: string;
  toName: string;
  organizerName: string;
  eventTitle: string;
  eventDate: string;
  eventLocation: string;
  priceCents: number;
  capacity: number;
  reviewUrl: string;
}) {
  const price = priceCents === 0 ? "Free" : `$${(priceCents / 100).toFixed(2)} CAD`;
  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">New event awaiting approval: ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, <strong>${escapeHtml(organizerName)}</strong> created a new event awaiting your approval.</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;"><strong>${escapeHtml(eventTitle)}</strong></p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📅 ${escapeHtml(eventDate)}</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 8px;">📍 ${escapeHtml(eventLocation)}</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">${escapeHtml(price)} · Capacity: ${escapeHtml(capacity)}</p>
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(reviewUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">Review event</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`New event awaiting approval: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendRsvpCancelledEmail({
  toEmail,
  toName,
  attendeeName,
  attendeeEmail,
  eventTitle,
  eventDate,
  wasPaid,
  eventUrl,
}: {
  toEmail: string;
  toName: string;
  attendeeName: string;
  attendeeEmail: string;
  eventTitle: string;
  eventDate: string;
  wasPaid: boolean;
  eventUrl: string;
}) {
  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">RSVP cancelled: ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, <strong>${escapeHtml(attendeeName)}</strong> (${escapeHtml(attendeeEmail)}) cancelled their RSVP for <strong>${escapeHtml(eventTitle)}</strong> (${escapeHtml(eventDate)}).${wasPaid ? " They requested a refund — see the separate refund email for their e-Transfer address." : " No refund is needed."}</p>
    <p style="margin: 28px 0; text-align: center;">
      <a href="${escapeHtml(eventUrl)}" style="display: inline-block; background: #2ea6b5; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 14px 32px; border-radius: 999px;">View event</a>
    </p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`RSVP cancelled: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendCancelConfirmationEmail({
  toEmail,
  toName,
  eventTitle,
  eventDate,
  wasPaid,
  refundEmail,
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  eventDate: string;
  wasPaid: boolean;
  refundEmail: string | null;
}) {
  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">Your RSVP is cancelled: ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, your RSVP for <strong>${escapeHtml(eventTitle)}</strong> (${escapeHtml(eventDate)}) has been cancelled.</p>
    ${wasPaid ? `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">We've asked the organizer to refund you by e-Transfer${refundEmail ? ` to <strong>${escapeHtml(refundEmail)}</strong>` : ""}. Please allow a few days for the refund to arrive.</p>` : `<p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">No refund is needed for this RSVP.</p>`}
    <p style="font-size: 15px; line-height: 1.6; margin: 0;">Hope to see you at another NATEA event soon.</p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`Your RSVP is cancelled: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}

export async function sendRefundConfirmedEmail({
  toEmail,
  toName,
  eventTitle,
  eventDate,
  amount,
  refundEmail,
}: {
  toEmail: string;
  toName: string;
  eventTitle: string;
  eventDate: string;
  amount: string;
  refundEmail: string | null;
}) {
  const html = `<div style="font-family: 'DM Sans', Arial, Helvetica, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; color: #17202b;">
  <div style="background: linear-gradient(135deg, #2ea6b5 0%, #7b2d8e 100%); padding: 32px 24px; text-align: center;">
    <div style="display: inline-block; background: rgba(255,255,255,0.2); border-radius: 12px; padding: 8px 14px; color: #ffffff; font-size: 24px; font-weight: bold;">N</div>
    <div style="color: #ffffff; font-size: 22px; font-weight: bold; letter-spacing: 1px; margin-top: 12px;">NATEA</div>
    <div style="color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 4px;">TORONTO IT COMMUNITY</div>
  </div>
  <div style="padding: 32px 24px;">
    <h2 style="font-size: 22px; margin: 0 0 16px; color: #17202b;">Your refund is on its way: ${escapeHtml(eventTitle)}</h2>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">Hi ${escapeHtml(toName)}, the organizer has confirmed your refund of <strong>${escapeHtml(amount)}</strong> for <strong>${escapeHtml(eventTitle)}</strong> (${escapeHtml(eventDate)}).</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">The refund was sent by e-Transfer${refundEmail ? ` to <strong>${escapeHtml(refundEmail)}</strong>` : ""}. Please allow 1–2 business days for it to arrive, and check your spam folder if you don't see it.</p>
    <p style="font-size: 15px; line-height: 1.6; margin: 0;">Hope to see you at another NATEA event soon.</p>
  </div>
  <div style="border-top: 1px solid #eeeeee; padding: 20px 24px; text-align: center;">
    <p style="font-size: 13px; color: #888888; margin: 0;">Learn together, in Toronto.</p>
    <p style="font-size: 13px; color: #888888; margin: 8px 0 0;">— The NATEA team</p>
  </div>
</div>`;

  await sendBrevoEmail(`Your refund is on its way: ${eventTitle}`, [{ email: toEmail, name: toName }], html);
}
export async function sendCohostInviteEmail({
  to,
  eventTitle,
  eventDate,
  organizerName,
  acceptUrl,
}: {
  to: string;
  eventTitle: string;
  eventDate: string;
  organizerName: string;
  acceptUrl: string;
}) {
  const subject = `You're invited to co-host ${eventTitle} on NATEA`;
  const html = `
    <p>Hi,</p>
    <p><strong>${escapeHtml(organizerName)}</strong> invited you to co-host <strong>${escapeHtml(eventTitle)}</strong> (${escapeHtml(eventDate)}) on NATEA.</p>
    <p>As a co-host, you can edit the event details. Only the creator collects payments and confirms them.</p>
    <p><a href="${escapeHtml(acceptUrl)}" style="display:inline-block;padding:12px 24px;background:#2ea6b5;color:#fff;border-radius:999px;text-decoration:none;font-weight:bold;">Accept co-host invite</a></p>
    <p>Or copy this link into your browser:<br>${escapeHtml(acceptUrl)}</p>
    <p>— NATEA</p>
  `;
  await sendBrevoEmail(subject, [{ email: to }], html);
}