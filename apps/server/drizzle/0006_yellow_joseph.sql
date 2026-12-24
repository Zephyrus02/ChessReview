CREATE TABLE `attempt` (
	`account_id` integer NOT NULL,
	`puzzle_id` text NOT NULL,
	`kind` text NOT NULL,
	`solved` integer NOT NULL,
	`box` integer DEFAULT 0 NOT NULL,
	`next_due` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`account_id`, `puzzle_id`, `kind`),
	FOREIGN KEY (`account_id`) REFERENCES `chess_account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `trainer` (
	`account_id` integer PRIMARY KEY NOT NULL,
	`rating` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `chess_account`(`id`) ON UPDATE no action ON DELETE cascade
);
