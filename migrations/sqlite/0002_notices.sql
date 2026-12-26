
CREATE TABLE IF NOT EXISTS `notice_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`subject` text NOT NULL,
	`body_html` text NOT NULL DEFAULT '',
	`mailbox_id` text,
	`created_by_user_id` text,
	`posting_item_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notice_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`person_id` text,
	`channel` text NOT NULL,
	`destination` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notice_deliveries_batch_idx` ON `notice_deliveries` (`batch_id`);
