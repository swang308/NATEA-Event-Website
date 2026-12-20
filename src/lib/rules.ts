// The site's rules in one place. Change a number here and it changes everywhere.
// (Safe for both server and browser code: no secrets here.)

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

// NATEA is a Toronto community: all dates and times are shown in Toronto time.
export const TIME_ZONE = "America/Toronto";

// Events
export const DEFAULT_EVENT_LENGTH_MS = 2 * HOUR; // used when an event has no end time
export const DEFAULT_PAYMENT_DEADLINE_BEFORE_MS = 24 * HOUR; // paid events: pay this long before the start
export const EVENT_TITLE_MAX = 200;
export const EVENT_MIN_CAPACITY = 2;
export const EVENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const EVENT_IMAGE_BUCKET = "event-images"; // Supabase storage folder for event pictures
export const HOME_EVENTS_SHOWN = 6; // events listed on the home page

// RSVPs
// People who count as attending: they paid, or the event is free.
export const ATTENDING_STATUSES = ["paid", "free"];

// What one RSVP costs: the person plus their guest (a guest pays the same price).
export function rsvpAmount(price: number, plusOnes?: number | null): number {
  return price * (1 + (plusOnes ?? 0));
}

// New RSVPs close when the event starts, and (for paid events) when the payment deadline passes.
export function registrationClosed(event: { starts_at: string; price_cad: number; payment_deadline?: string | null }, now = new Date()): boolean {
  if (new Date(event.starts_at) <= now) return true;
  return event.price_cad > 0 && Boolean(event.payment_deadline) && new Date(event.payment_deadline as string) <= now;
}

// Profiles
export const DISPLAY_NAME_MAX = 100;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_BUCKET = "avatars"; // Supabase storage folder for profile pictures

// Passwords and reset codes. These must match the sign-in settings in Supabase.
export const PASSWORD_MIN_LENGTH = 6;
export const RESET_CODE_MAX_LENGTH = 8; // the reset-code box accepts up to this many digits

// Daily reminder emails (the cron runs once a day, so the window must be longer than a day)
export const REMINDER_WINDOW_MS = 48 * HOUR;

// Organizer's "Remind unpaid people" email: wait at least this long between sends
export const PAYMENT_REMINDER_WAIT_MS = 10 * MINUTE;

// Choices form (food, drink...)
export const CHOICE_CATEGORY_NAME_MAX = 100;
export const CHOICE_OPTION_LABEL_MAX = 100;
export const CHOICE_DETAIL_NAME_MAX = 50;
export const CHOICE_NOTE_MAX = 500;
export const CHOICES_EMAIL_WAIT_MS = 10 * MINUTE; // stops the form email being sent twice by mistake
export const CHOICE_MAX_CATEGORIES = 20; // per form
export const CHOICE_MAX_OPTIONS = 50; // per category
export const CHOICE_MAX_DETAILS = 10; // per option (for example Sugar, Ice)
export const CHOICE_MAX_DETAIL_VALUES = 30; // per detail (for example 0%, 50%, 100%)

// Login: return links are only kept this long
export const LOGIN_RETURN_COOKIE_SECONDS = 10 * 60;
// A Google login counts as a new sign-up (and goes to the profile page) when the account is this new
// and the first login happened this soon after the account was made.
export const NEW_SIGNUP_RECENT_MS = 10 * MINUTE;
export const NEW_SIGNUP_FIRST_LOGIN_GAP_MS = 2 * MINUTE;

// Event photo gallery
export const PHOTO_BUCKET = "event-photos";
export const PHOTOS_PER_PERSON = 10; // per event
export const PHOTO_UPLOAD_WINDOW_MS = 30 * 24 * HOUR; // uploads close 30 days after the event ends
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024; // after shrinking in the browser
export const PHOTO_MAX_SIDE = 2000; // pixels; bigger photos are shrunk before upload
export const PHOTO_THUMB_SIDE = 480; // pixels; the small preview copy used in grids
export const PHOTO_LINK_SECONDS = 60 * 60; // how long a photo link works
export const PHOTO_STUCK_UPLOAD_MS = HOUR; // an upload that never finished stops counting toward the limit after this long
export const PHOTO_EMAIL_MAX_AGE_MS = 3 * 24 * HOUR; // the "share your photos" email is only sent within 3 days after an event ends (so old events never get one by surprise)
