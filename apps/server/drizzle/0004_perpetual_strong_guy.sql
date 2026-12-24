CREATE TABLE `repertoire` (
	`account_id` integer NOT NULL,
	`position` text NOT NULL,
	`color` text NOT NULL,
	`move` text NOT NULL,
	`box` integer DEFAULT 0 NOT NULL,
	`next_due` integer NOT NULL,
	PRIMARY KEY(`account_id`, `position`),
	FOREIGN KEY (`account_id`) REFERENCES `chess_account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `job` ADD `priority` integer DEFAULT 0 NOT NULL;