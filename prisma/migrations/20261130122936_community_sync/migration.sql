-- AlterTable
ALTER TABLE "monitored_items" ADD COLUMN "remediation_due_date" TEXT;
ALTER TABLE "monitored_items" ADD COLUMN "remediation_note" TEXT;
ALTER TABLE "monitored_items" ADD COLUMN "remediation_owner" TEXT;
ALTER TABLE "monitored_items" ADD COLUMN "remediation_set_at" DATETIME;
ALTER TABLE "monitored_items" ADD COLUMN "remediation_set_by" TEXT;
ALTER TABLE "monitored_items" ADD COLUMN "risk_accepted_at" DATETIME;
ALTER TABLE "monitored_items" ADD COLUMN "risk_accepted_by" TEXT;
ALTER TABLE "monitored_items" ADD COLUMN "risk_accepted_reason" TEXT;
ALTER TABLE "monitored_items" ADD COLUMN "risk_accepted_until" DATETIME;
