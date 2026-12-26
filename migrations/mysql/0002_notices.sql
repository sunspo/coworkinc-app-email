CREATE TABLE IF NOT EXISTS `notice_batches` (
	`id` varchar(191) NOT NULL,
	`kind` varchar(64) NOT NULL,
	`subject` longtext NOT NULL,
	`body_html` longtext NOT NULL,
	`mailbox_id` varchar(191),
	`created_by_user_id` varchar(191),
	`posting_item_id` varchar(191),
	`created_at` bigint NOT NULL,
	CONSTRAINT `notice_batches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notice_deliveries` (
	`id` varchar(191) NOT NULL,
	`batch_id` varchar(191) NOT NULL,
	`person_id` varchar(191),
	`channel` varchar(64) NOT NULL,
	`destination` longtext NOT NULL,
	`status` varchar(64) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `notice_deliveries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notice_deliveries_batch_idx` ON `notice_deliveries` (`batch_id`);
