ALTER TABLE "conversations" ADD COLUMN "collector_response" jsonb;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "ask_source_id" uuid;