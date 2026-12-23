CREATE TABLE `github_trends` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`batch_date` text NOT NULL,
	`rank` integer NOT NULL,
	`repo_full_name` text NOT NULL,
	`repo_url` text NOT NULL,
	`description` text,
	`language` text,
	`stars` integer DEFAULT 0 NOT NULL,
	`forks` integer DEFAULT 0 NOT NULL,
	`license` text,
	`topics_json` text DEFAULT '[]' NOT NULL,
	`pushed_at` integer,
	`created_at` integer NOT NULL,
	`summary_zh` text,
	`worth_reason` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_github_trends_repo_batch` ON `github_trends` (`repo_full_name`,`batch_date`);--> statement-breakpoint
CREATE INDEX `idx_github_trends_batch_rank` ON `github_trends` (`batch_date`,`rank`);--> statement-breakpoint
CREATE TABLE `news_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_id` integer NOT NULL,
	`region` text NOT NULL,
	`batch_date` text NOT NULL,
	`original_url` text NOT NULL,
	`url_hash` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`extra_url` text,
	`score` integer,
	`published_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`title_zh` text,
	`summary_zh` text,
	`ai_status` text,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `news_items_url_hash_unique` ON `news_items` (`url_hash`);--> statement-breakpoint
CREATE INDEX `idx_news_items_batch_region_published` ON `news_items` (`batch_date`,`region`,`published_at`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`tagline` text NOT NULL,
	`description` text NOT NULL,
	`tech_stack_json` text DEFAULT '[]' NOT NULL,
	`repo_url` text,
	`demo_url` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_visible` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `projects_slug_unique` ON `projects` (`slug`);--> statement-breakpoint
CREATE TABLE `sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`region` text NOT NULL,
	`adapter_type` text NOT NULL,
	`url` text NOT NULL,
	`is_enabled` integer DEFAULT true NOT NULL,
	`fetch_limit` integer DEFAULT 20 NOT NULL,
	`last_fetched_at` integer,
	`last_error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_url_unique` ON `sources` (`url`);--> statement-breakpoint
CREATE TABLE `sync_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_name` text NOT NULL,
	`status` text NOT NULL,
	`fetched_count` integer DEFAULT 0 NOT NULL,
	`saved_count` integer DEFAULT 0 NOT NULL,
	`duration_ms` integer,
	`error_msg` text,
	`started_at` integer NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_sync_runs_job_started` ON `sync_runs` (`job_name`,`started_at`);