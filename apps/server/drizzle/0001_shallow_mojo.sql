CREATE TABLE `analysis` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`game_id` integer NOT NULL,
	`depth` integer NOT NULL,
	`engine` text NOT NULL,
	`classifier_version` integer NOT NULL,
	`white_accuracy` real,
	`black_accuracy` real,
	`final_lines` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `game`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analysis_game_id_unique` ON `analysis` (`game_id`);--> statement-breakpoint
CREATE TABLE `job` (
	`game_id` integer PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`depth` integer NOT NULL,
	`status` text NOT NULL,
	`done` integer DEFAULT 0 NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `game`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `move` (
	`analysis_id` integer NOT NULL,
	`ply` integer NOT NULL,
	`fen` text NOT NULL,
	`played` text NOT NULL,
	`best` text NOT NULL,
	`lines` text NOT NULL,
	`after` text NOT NULL,
	`points_lost` real NOT NULL,
	`accuracy` real NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`analysis_id`, `ply`),
	FOREIGN KEY (`analysis_id`) REFERENCES `analysis`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `position_cache` (
	`position` text NOT NULL,
	`move` text NOT NULL,
	`depth` integer NOT NULL,
	`engine` text NOT NULL,
	`lines` text NOT NULL,
	PRIMARY KEY(`position`, `move`, `depth`, `engine`)
);
