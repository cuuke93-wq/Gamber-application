-- Integrity constraints that cannot be expressed in the Drizzle schema DSL.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- A physical room can never be booked twice for overlapping nights.
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_no_double_booking"
  EXCLUDE USING gist ("room_id" WITH =, daterange("check_in", "check_out", '[)') WITH &&)
  WHERE ("status" IN ('pending', 'confirmed', 'checked_in'));
--> statement-breakpoint
-- Every journal entry must balance (sum of debits = sum of credits per currency).
-- Checked at commit time so multi-line inserts inside one transaction are allowed.
CREATE OR REPLACE FUNCTION gamber_check_journal_balance() RETURNS trigger AS $$
DECLARE unbalanced int;
BEGIN
  SELECT count(*) INTO unbalanced FROM (
    SELECT currency FROM ledger_lines WHERE entry_id = NEW.entry_id
    GROUP BY currency HAVING sum(debit_minor) <> sum(credit_minor)
  ) x;
  IF unbalanced > 0 THEN
    RAISE EXCEPTION 'Unbalanced journal entry %', NEW.entry_id;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER ledger_lines_balanced
  AFTER INSERT OR UPDATE ON ledger_lines DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION gamber_check_journal_balance();
--> statement-breakpoint
-- Ledger lines and audit logs are append-only.
CREATE OR REPLACE FUNCTION gamber_forbid_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER ledger_lines_append_only BEFORE UPDATE OR DELETE ON ledger_lines FOR EACH ROW EXECUTE FUNCTION gamber_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION gamber_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER exchange_rates_append_only BEFORE UPDATE OR DELETE ON exchange_rates FOR EACH ROW EXECUTE FUNCTION gamber_forbid_mutation();
