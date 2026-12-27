ALTER TABLE "knowledge_items" drop column "search";--> statement-breakpoint
ALTER TABLE "knowledge_items" ADD COLUMN "search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', translate(coalesce(title, ''), '/', ' ')), 'A') ||
          setweight(to_tsvector('english', translate(coalesce(summary, ''), '/', ' ')), 'B') ||
          setweight(to_tsvector('english', coalesce(module, '')), 'B') ||
          setweight(jsonb_to_tsvector('english', translate(content::text, '/', ' ')::jsonb, '["string"]'), 'C')) STORED;--> statement-breakpoint
CREATE INDEX "knowledge_search_idx" ON "knowledge_items" USING gin ("search");
