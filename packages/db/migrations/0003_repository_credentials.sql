ALTER TABLE "repositories" ADD COLUMN "api_base_url" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "access_token_enc" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "webhook_secret_enc" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "webhook_signing_token_enc" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "credentials_updated_at" timestamp with time zone;