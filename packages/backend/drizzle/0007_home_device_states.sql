-- oxy:deploy-phase=pre
CREATE TABLE "home_device_states" (
	"home_id" text NOT NULL,
	"entity_id" text NOT NULL,
	"position" integer NOT NULL,
	"device" jsonb NOT NULL,
	CONSTRAINT "home_device_states_pkey" PRIMARY KEY("home_id","entity_id")
);
--> statement-breakpoint
ALTER TABLE "home_device_states" ADD CONSTRAINT "home_device_states_home_id_homes_id_fk" FOREIGN KEY ("home_id") REFERENCES "public"."homes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "home_device_states_home_id_position_idx" ON "home_device_states" USING btree ("home_id","position");--> statement-breakpoint
-- Carry each Home's current device list over from the retired
-- home_connections.device_snapshot array, in its order. An entity listed twice
-- keeps its first position; entries without a string "id" are not devices the
-- integration sends and have no key to store under.
INSERT INTO "home_device_states" ("home_id", "entity_id", "position", "device")
SELECT DISTINCT ON (hc."home_id", e."value"->>'id')
	hc."home_id", e."value"->>'id', (e."ordinality" - 1)::integer, e."value"
FROM "home_connections" hc
CROSS JOIN LATERAL jsonb_array_elements(
	CASE WHEN jsonb_typeof(hc."device_snapshot") = 'array' THEN hc."device_snapshot" ELSE '[]'::jsonb END
) WITH ORDINALITY AS e("value", "ordinality")
WHERE jsonb_typeof(e."value"->'id') = 'string'
ORDER BY hc."home_id", e."value"->>'id', e."ordinality"
ON CONFLICT DO NOTHING;