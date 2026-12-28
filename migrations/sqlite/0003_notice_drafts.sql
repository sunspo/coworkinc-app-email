CREATE TABLE IF NOT EXISTS `notice_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`subject` text NOT NULL DEFAULT '',
	`body_html` text NOT NULL DEFAULT '',
	`mailbox_id` text,
	`created_by_user_id` text,
	`secondary_copies` integer NOT NULL DEFAULT 0,
	`person_ids` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notice_drafts_updated_idx` ON `notice_drafts` (`updated_at`);
