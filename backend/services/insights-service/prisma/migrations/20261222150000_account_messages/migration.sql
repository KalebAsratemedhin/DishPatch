-- CreateTable
CREATE TABLE "notifications"."account_messages" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "status" "notifications"."message_status" NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL,
    "provider_id" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL,
    "sent_at" TIMESTAMPTZ,

    CONSTRAINT "account_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "account_messages_status_next_attempt_at_idx" ON "notifications"."account_messages"("status", "next_attempt_at");
