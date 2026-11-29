CREATE TABLE "ai_usage_by" (
	"day" text NOT NULL,
	"caller" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_usage_by_day_caller_pk" PRIMARY KEY("day","caller")
);
