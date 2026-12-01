-- CreateTable
CREATE TABLE "cve_provider_cache" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "cache_key" TEXT NOT NULL,
    "findings_json" TEXT NOT NULL,
    "finding_count" INTEGER NOT NULL DEFAULT 0,
    "fetched_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "cve_provider_status" (
    "provider" TEXT NOT NULL PRIMARY KEY,
    "last_success_at" DATETIME,
    "last_failure_at" DATETIME,
    "last_error" TEXT,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "paused_until" DATETIME,
    "calls_day" TEXT,
    "calls_today" INTEGER NOT NULL DEFAULT 0,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "cve_lookup_jobs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT 'check',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "dirty" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "run_after" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "cve_provider_cache_fetched_idx" ON "cve_provider_cache"("fetched_at");

-- CreateIndex
CREATE UNIQUE INDEX "cve_provider_cache_key" ON "cve_provider_cache"("provider", "cache_key");

-- CreateIndex
CREATE UNIQUE INDEX "cve_lookup_jobs_item_id_key" ON "cve_lookup_jobs"("item_id");

-- CreateIndex
CREATE INDEX "cve_lookup_jobs_status_run_idx" ON "cve_lookup_jobs"("status", "run_after");
