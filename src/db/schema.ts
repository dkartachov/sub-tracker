import type { SQLiteDatabase } from 'expo-sqlite';

export const DATABASE_NAME = 'subtracker.db';

/**
 * Each entry migrates the schema from version `index` to `index + 1`.
 * Append new migrations; never edit ones that have already shipped.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    cycle_count INTEGER NOT NULL CHECK (cycle_count > 0),
    cycle_unit TEXT NOT NULL CHECK (cycle_unit IN ('day', 'week', 'month', 'year')),
    -- For a free trial, the day it converts to paid.
    first_payment_date TEXT NOT NULL,
    is_trial INTEGER NOT NULL DEFAULT 0,
    -- No charges on or after this day.
    cancelled_on TEXT,
    -- Null when reminders are off.
    reminder_days_before INTEGER,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  -- The price history: every charge costs the latest price in effect on its day.
  CREATE TABLE price_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id INTEGER NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK (amount > 0),
    effective_date TEXT NOT NULL
  );
  CREATE INDEX price_changes_subscription ON price_changes (subscription_id, effective_date);
  `,
  // Billing moves into periods, so a resumed subscription charges nothing while it was cancelled
  // and a plan change keeps the old cycle for the charges before it.
  `
  CREATE TABLE billing_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id INTEGER NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
    -- The period's first charge (for a free trial, the day it converts), then every cycle after it.
    start_date TEXT NOT NULL,
    cycle_count INTEGER NOT NULL CHECK (cycle_count > 0),
    cycle_unit TEXT NOT NULL CHECK (cycle_unit IN ('day', 'week', 'month', 'year')),
    -- No charges of this period on or after this day. Null while it runs on.
    end_date TEXT
  );
  CREATE INDEX billing_periods_subscription ON billing_periods (subscription_id, start_date);

  INSERT INTO billing_periods (subscription_id, start_date, cycle_count, cycle_unit, end_date)
    SELECT id, first_payment_date, cycle_count, cycle_unit, cancelled_on FROM subscriptions;

  ALTER TABLE subscriptions DROP COLUMN first_payment_date;
  ALTER TABLE subscriptions DROP COLUMN cycle_count;
  ALTER TABLE subscriptions DROP COLUMN cycle_unit;
  ALTER TABLE subscriptions DROP COLUMN cancelled_on;
  `,
  // For ones billed around a day rather than on it: each charge can land up to this many days after
  // its billing day. 0 for an exact day.
  `
  ALTER TABLE subscriptions ADD COLUMN charge_window_days INTEGER NOT NULL DEFAULT 0 CHECK (charge_window_days >= 0);
  `,
  // Tax on each charge, in thousandths of a percent (21% is 21000), and whether the prices already
  // have it in them or it's added on top. Existing ones have none.
  `
  ALTER TABLE subscriptions ADD COLUMN tax_rate INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate < 100000);
  ALTER TABLE subscriptions ADD COLUMN price_includes_tax INTEGER NOT NULL DEFAULT 1;
  `,
  // Charges marked paid by hand, by their billing day, so one billed around a day stops showing as
  // due once it's landed, before its last possible day.
  `
  CREATE TABLE paid_charges (
    subscription_id INTEGER NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
    charge_date TEXT NOT NULL,
    PRIMARY KEY (subscription_id, charge_date)
  );
  `,
  // For ones that renew ahead of time (a domain renewed 30 days before it expires): each charge
  // after a period's first comes this many days before the cycle it renews begins. 0 for on the day.
  `
  ALTER TABLE subscriptions ADD COLUMN renews_early_days INTEGER NOT NULL DEFAULT 0 CHECK (renews_early_days >= 0);
  `,
  // Bills (mortgage, rent, insurance, internet) apart from subscriptions, with their own tab and
  // totals. Utilities (the phone plan, internet) were subscriptions until now and become bills.
  `
  ALTER TABLE subscriptions ADD COLUMN kind TEXT NOT NULL DEFAULT 'subscription' CHECK (kind IN ('subscription', 'bill'));
  UPDATE subscriptions SET kind = 'bill' WHERE category = 'utilities';
  `,
  // For ones only charged on business days (a mortgage): a charge on a weekend moves to the Monday
  // after. Existing ones stay on their day.
  `
  ALTER TABLE subscriptions ADD COLUMN business_days INTEGER NOT NULL DEFAULT 0 CHECK (business_days IN (0, 1));
  `,
];

/** The `user_version` of a fully migrated database. */
export const SCHEMA_VERSION = MIGRATIONS.length;

export async function migrateDbIfNeeded(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  while (version < MIGRATIONS.length) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
    version++;
  }
}
