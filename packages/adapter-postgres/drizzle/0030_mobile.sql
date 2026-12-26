CREATE TABLE "device_codes" (
  "id" uuid PRIMARY KEY NOT NULL,
  "device_code" text NOT NULL CONSTRAINT device_codes_device_code_unique UNIQUE,
  "user_code" text NOT NULL CONSTRAINT device_codes_user_code_unique UNIQUE,
  "user_id" uuid CONSTRAINT device_codes_user_id_users_id_fk REFERENCES "users"("id") ON DELETE CASCADE,
  "client_id" text,
  "scope" text,
  "status" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "last_polled_at" timestamp with time zone,
  "polling_interval" integer
);
--> statement-breakpoint
ALTER TABLE "device_codes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Only Better Auth's identity connection participates in device grants.
CREATE POLICY device_codes_private ON "device_codes" USING (false) WITH CHECK (false);
--> statement-breakpoint
CREATE TABLE "mobile_push_devices" (
  "tenant_id" uuid NOT NULL,
  "session_id" uuid NOT NULL CONSTRAINT mobile_push_devices_session_id_sessions_id_fk REFERENCES "sessions"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL,
  "token" text NOT NULL,
  CONSTRAINT "mobile_push_devices_tenant_id_session_id_pk" PRIMARY KEY ("tenant_id", "session_id"),
  CONSTRAINT "mobile_push_member_fk" FOREIGN KEY ("tenant_id", "user_id")
    REFERENCES "tenant_members" ("tenant_id", "user_id") ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE "mobile_push_devices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY mobile_push_iso ON "mobile_push_devices"
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
     AND user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
     AND user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
     AND EXISTS (SELECT 1 FROM sessions s WHERE s.id = session_id AND s.user_id = mobile_push_devices.user_id AND s.expires_at > now()));
--> statement-breakpoint
CREATE INDEX "mobile_push_session_idx" ON "mobile_push_devices" ("session_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "booking_enquiries_tenant_idx" ON "booking_enquiries" ("tenant_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bookings_tenant_idx" ON "bookings" ("tenant_id", "start_time");
