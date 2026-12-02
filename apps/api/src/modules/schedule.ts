/** Registers recurring background jobs. Each is idempotent and also runnable from Admin → System → Jobs. */
import { registerJob } from './jobs';
import { expireIntents } from './payments';
import { processBnplSchedules } from './bnpl';
import { processVipExpiries } from './pricing';
import { appointmentReminders } from './hospitals';
import { processSubscriptionsAndAds } from './revenue';

registerJob({ name: 'expire-payment-intents', everyMs: 60_000, run: expireIntents });
registerJob({ name: 'bnpl-reminders-and-overdue', everyMs: 60 * 60_000, run: processBnplSchedules });
registerJob({ name: 'vip-expiry', everyMs: 60 * 60_000, run: processVipExpiries });
registerJob({ name: 'appointment-reminders', everyMs: 30 * 60_000, run: appointmentReminders });
registerJob({ name: 'subscriptions-and-ads', everyMs: 60 * 60_000, run: processSubscriptionsAndAds });
