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

// Profiles
export const DISPLAY_NAME_MAX = 100;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

// Daily reminder emails (the cron runs once a day, so the window must be longer than a day)
// New RSVPs close when the event starts, and (for paid events) when the payment deadline passes.
export function registrationClosed(event: { starts_at: string; price_cad: number; payment_deadline?: string | null }, now = new Date()): boolean {
  if (new Date(event.starts_at) <= now) return true;
  return event.price_cad > 0 && Boolean(event.payment_deadline) && new Date(event.payment_deadline as string) <= now;
}

export const REMINDER_WINDOW_MS = 48 * HOUR;

// Organizer's "Remind unpaid people" email: wait at least this long between sends
export const PAYMENT_REMINDER_WAIT_MS = 10 * MINUTE;

// Choices form (food, drink...)
export const CHOICE_CATEGORY_NAME_MAX = 100;
export const CHOICE_OPTION_LABEL_MAX = 100;
export const CHOICE_DETAIL_NAME_MAX = 50;
export const CHOICE_NOTE_MAX = 500;
export const CHOICES_EMAIL_WAIT_MS = 10 * MINUTE; // stops the form email being sent twice by mistake

// Login: return links are only kept this long
export const LOGIN_RETURN_COOKIE_SECONDS = 10 * 60;

// Event photo gallery
export const PHOTO_BUCKET = "event-photos";
export const PHOTOS_PER_PERSON = 10; // per event
export const PHOTO_UPLOAD_WINDOW_MS = 30 * 24 * HOUR; // uploads close 30 days after the event ends
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024; // after shrinking in the browser
export const PHOTO_MAX_SIDE = 2000; // pixels; bigger photos are shrunk before upload
export const PHOTO_THUMB_SIDE = 480; // pixels; the small preview copy used in grids
export const PHOTO_LINK_SECONDS = 60 * 60; // how long a photo link works
export const PHOTO_EMAIL_MAX_AGE_MS = 3 * 24 * HOUR; // the "share your photos" email is only sent within 3 days after an event ends (so old events never get one by surprise)
