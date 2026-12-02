CREATE TABLE "public_inquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"organisation" text,
	"city_id" uuid,
	"topic" text NOT NULL,
	"message" text NOT NULL,
	"user_id" uuid,
	"status" text DEFAULT 'new' NOT NULL,
	"assigned_to" uuid,
	"staff_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_inquiries_reference_unique" UNIQUE("reference"),
	CONSTRAINT "public_inquiries_kind_check" CHECK ("kind" IN ('contact', 'partnership', 'business', 'hospital', 'hotel')),
	CONSTRAINT "public_inquiries_status_check" CHECK ("status" IN ('new', 'in_progress', 'closed'))
);
--> statement-breakpoint
ALTER TABLE "public_inquiries" ADD CONSTRAINT "public_inquiries_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public_inquiries" ADD CONSTRAINT "public_inquiries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public_inquiries" ADD CONSTRAINT "public_inquiries_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "public_inquiries_status" ON "public_inquiries" USING btree ("status","created_at");
