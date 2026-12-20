import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { siteLink } from "@/lib/site";
import { getProfileEmailRecipient, sendPaymentConfirmedEmail, nameForEmail, placeForEmail } from "@/lib/brevo";
import { formatDate } from "@/lib/format";
import { rsvpAmount } from "@/lib/rules";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const body = await request.text();
  const signature = request.headers.get("stripe-signature");

  if (!signature || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: "Missing webhook signature or secret." },
      { status: 400 }
    );
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error("Webhook signature verification failed:", err);
    return NextResponse.json(
      { error: "Invalid webhook signature." },
      { status: 400 }
    );
  }

  if (
    event.type !== "checkout.session.completed" &&
    event.type !== "checkout.session.async_payment_succeeded"
  ) {
    return NextResponse.json({ received: true });
  }

  const session = event.data.object as Stripe.Checkout.Session;

  // Only process paid sessions
  if (session.payment_status !== "paid") {
    return NextResponse.json({ received: true });
  }

  const eventId = session.metadata?.event_id as string | undefined;
  const rsvpUserId = session.metadata?.rsvp_user_id as string | undefined;

  if (!eventId || !rsvpUserId) {
    console.error("Webhook missing metadata:", session.id);
    return NextResponse.json({ received: true });
  }

  const admin = createAdminClient();

  // Idempotency: if already paid, do nothing
  const { data: rsvp } = await admin
    .from("rsvps")
    .select("payment_status, plus_ones, plus_one_name")
    .eq("event_id", eventId)
    .eq("user_id", rsvpUserId)
    .maybeSingle();

  if (!rsvp) {
    console.error("Webhook: RSVP not found", eventId, rsvpUserId);
    return NextResponse.json({ received: true });
  }

  if (rsvp.payment_status === "paid") {
    return NextResponse.json({ received: true });
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : null;

  const { error: updateError } = await admin
    .from("rsvps")
    .update({
      payment_status: "paid",
      paid_at: new Date().toISOString(),
      stripe_session_id: session.id,
      stripe_payment_intent_id: paymentIntentId,
    })
    .eq("event_id", eventId)
    .eq("user_id", rsvpUserId);

  if (updateError) {
    console.error("Webhook: RSVP update failed:", updateError);
    return NextResponse.json({ received: true });
  }

  // Payment-confirmed email — must never fail the webhook
  try {
    const { data: eventRow } = await admin
      .from("events")
      .select("title, price_cad, starts_at, location, location_type")
      .eq("id", eventId)
      .maybeSingle();

    const recipient = await getProfileEmailRecipient(rsvpUserId);
    if (recipient && eventRow) {
      await sendPaymentConfirmedEmail({
        toEmail: recipient.email,
        toName: nameForEmail(recipient.name),
        eventTitle: eventRow.title,
        eventDate: eventRow.starts_at
          ? formatDate(eventRow.starts_at, "fullDateTime")
          : "",
        eventLocation: placeForEmail(eventRow.location_type, eventRow.location),
        eventUrl: siteLink(`/events/${eventId}`, recipient.locale),
        totalCents:
          rsvpAmount(eventRow.price_cad ?? 0, rsvp.plus_ones) * 100,
        guestName:
          rsvp.plus_ones > 0 ? rsvp.plus_one_name : null,
        // Paid by card through Stripe, so the email must not say the organizer confirmed it.
        method: "card",
      });
    }
  } catch (emailError) {
    console.error("Payment confirmation email failed:", emailError);
  }

  return NextResponse.json({ received: true });
}
