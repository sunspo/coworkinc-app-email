CREATE TABLE IF NOT EXISTS `notice_drafts` (
	`id` varchar(191) NOT NULL,
	`kind` varchar(64) NOT NULL,
	`subject` longtext NOT NULL,
	`body_html` longtext NOT NULL,
	`mailbox_id` varchar(191),
	`created_by_user_id` varchar(191),
	`secondary_copies` bigint NOT NULL DEFAULT 0,
	`person_ids` longtext,
	`created_at` bigint NOT NULL,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `notice_drafts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notice_drafts_updated_idx` ON `notice_drafts` (`updated_at`);
