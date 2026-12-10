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
CREATE TABLE `__old_reviews` AS SELECT * FROM `reviews`;--> statement-breakpoint
CREATE TABLE `__old_runs` AS SELECT * FROM `runs`;--> statement-breakpoint
DROP TABLE `reviews`;--> statement-breakpoint
DROP TABLE `runs`;--> statement-breakpoint
DROP TABLE `places`;--> statement-breakpoint
ALTER TABLE `__new_places` RENAME TO `places`;--> statement-breakpoint
CREATE UNIQUE INDEX `places_cid_unique` ON `places` (`cid`);--> statement-breakpoint
CREATE TABLE `reviews` (
	`place_id` text NOT NULL,
	`review_id` text NOT NULL,
	`author` text,
	`avatar_url` text,
	`rating` integer,
	`url` text,
	`text` text NOT NULL,
	`posted_at` text,
	`relative_date` text,
	`photos` text DEFAULT '[]' NOT NULL,
	`videos` text DEFAULT '[]' NOT NULL,
	`owner_response` text,
	`fetched_at` text NOT NULL,
	PRIMARY KEY(`place_id`, `review_id`),
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `reviews`("place_id", "review_id", "author", "avatar_url", "rating", "url", "text", "posted_at", "relative_date", "photos", "videos", "owner_response", "fetched_at") SELECT "place_id", "review_id", "author", "avatar_url", "rating", "url", "text", "posted_at", "relative_date", "photos", "videos", "owner_response", "fetched_at" FROM `__old_reviews`;--> statement-breakpoint
DROP TABLE `__old_reviews`;--> statement-breakpoint
CREATE INDEX `reviews_place_id_idx` ON `reviews` (`place_id`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`place_id` text NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`reviews_saved` integer,
	`error` text,
	`started_at` text NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`place_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `runs`("id", "place_id", "trigger", "status", "reviews_saved", "error", "started_at", "finished_at") SELECT "id", "place_id", "trigger", "status", "reviews_saved", "error", "started_at", "finished_at" FROM `__old_runs`;--> statement-breakpoint
DROP TABLE `__old_runs`;--> statement-breakpoint
CREATE INDEX `runs_place_id_idx` ON `runs` (`place_id`);--> statement-breakpoint
PRAGMA foreign_keys=ON;
