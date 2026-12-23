DROP INDEX `uq_github_trends_repo_batch`;--> statement-breakpoint
ALTER TABLE `github_trends` ADD `category` text DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE `github_trends` ADD `stars_delta` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_github_trends_cat_repo_batch` ON `github_trends` (`category`,`repo_full_name`,`batch_date`);--> statement-breakpoint
CREATE INDEX `idx_github_trends_cat_batch_rank` ON `github_trends` (`category`,`batch_date`,`rank`);