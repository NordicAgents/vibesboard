CREATE TABLE "mobile_push_queue" (
  "notification_id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "session_id" uuid NOT NULL,
  "token_hash" text NOT NULL,
  "ticket_id" text,
  "attempts" integer DEFAULT 0 NOT NULL,
  "checks" integer DEFAULT 0 NOT NULL,
  "due_at" timestamp with time zone DEFAULT now() NOT NULL,
  "lease_id" uuid,
  CONSTRAINT "mobile_push_queue_notification_id_session_id_pk" PRIMARY KEY ("notification_id", "session_id"),
  CONSTRAINT "mobile_push_queue_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id")
    REFERENCES "notifications" ("id") ON DELETE CASCADE,
  CONSTRAINT "mobile_push_queue_device_fk" FOREIGN KEY ("tenant_id", "session_id")
    REFERENCES "mobile_push_devices" ("tenant_id", "session_id") ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE "mobile_push_queue" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The app role has no queue access. Keep the tenant boundary restrictive
-- even if a later migration adds a permissive policy for operator tooling.
CREATE POLICY mobile_push_tenant ON "mobile_push_queue" AS RESTRICTIVE
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY mobile_push_private ON "mobile_push_queue" USING (false) WITH CHECK (false);
--> statement-breakpoint
CREATE INDEX "mobile_push_due_idx" ON "mobile_push_queue" ("due_at");
--> statement-breakpoint
CREATE INDEX "mobile_push_lease_idx" ON "mobile_push_queue" ("lease_id");
--> statement-breakpoint
CREATE INDEX "mobile_push_device_idx" ON "mobile_push_queue" ("tenant_id", "session_id");
