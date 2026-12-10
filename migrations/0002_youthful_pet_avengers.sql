PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_places` (
	`id` text PRIMARY KEY NOT NULL,
	`cid` text NOT NULL,
	`label` text,
	`name` text,
	`rating` real,
	`total_reviews` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`last_fetched_at` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_places`("id", "cid", "label", "name", "rating", "total_reviews", "status", "last_fetched_at", "last_error", "created_at", "updated_at") SELECT "id", "cid", "label", "name", "rating", "total_reviews", "status", "last_fetched_at", "last_error", "created_at", "updated_at" FROM `places`;--> statement-breakpoint
DROP TABLE `places`;--> statement-breakpoint
ALTER TABLE `__new_places` RENAME TO `places`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `places_cid_unique` ON `places` (`cid`);