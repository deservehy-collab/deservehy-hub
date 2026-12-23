ALTER TABLE `news_items` ADD `title_en` text;--> statement-breakpoint
ALTER TABLE `news_items` ADD `summary_en` text;--> statement-breakpoint
ALTER TABLE `news_items` ADD `ai_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `news_items` ADD `ai_error` text;--> statement-breakpoint
ALTER TABLE `news_items` ADD `ai_analyzed_at` integer;--> statement-breakpoint
CREATE INDEX `idx_news_items_source_batch_published` ON `news_items` (`source_id`,`batch_date`,`published_at`);--> statement-breakpoint
CREATE INDEX `idx_news_items_ai_status_batch_published` ON `news_items` (`ai_status`,`batch_date`,`published_at`);--> statement-breakpoint
ALTER TABLE `github_trends` ADD `default_branch` text;--> statement-breakpoint
ALTER TABLE `github_trends` ADD `analysis_json` text;--> statement-breakpoint
ALTER TABLE `github_trends` ADD `ai_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `github_trends` ADD `ai_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `github_trends` ADD `ai_error` text;--> statement-breakpoint
ALTER TABLE `github_trends` ADD `ai_analyzed_at` integer;--> statement-breakpoint
CREATE INDEX `idx_github_trends_repo_full_name` ON `github_trends` (`repo_full_name`);--> statement-breakpoint
CREATE INDEX `idx_github_trends_ai_status_batch_rank` ON `github_trends` (`ai_status`,`batch_date`,`rank`);--> statement-breakpoint
ALTER TABLE `sync_runs` ADD `meta_json` text;
