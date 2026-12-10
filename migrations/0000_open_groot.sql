CREATE TABLE `places` (
	`id` text PRIMARY KEY NOT NULL,
	`place_id` text,
	`cid` text,
	`label` text,
	`name` text,
	`rating` real,
	`total_reviews` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`last_fetched_at` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "places_key_check" CHECK("places"."place_id" is not null or "places"."cid" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `places_place_id_unique` ON `places` (`place_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `places_cid_unique` ON `places` (`cid`);--> statement-breakpoint
CREATE TABLE `reviews` (
	`place_id` text NOT NULL,
	`review_id` text NOT NULL,
	`author` text,
	`avatar_url` text,
	`rating` integer,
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
CREATE INDEX `runs_place_id_idx` ON `runs` (`place_id`);