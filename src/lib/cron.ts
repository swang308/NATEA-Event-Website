// Vercel's daily cron calls send "Authorization: Bearer <CRON_SECRET>". Anything else is refused.
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}
