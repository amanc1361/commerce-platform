ALTER TABLE products ADD COLUMN service_info jsonb NOT NULL DEFAULT '{}'::jsonb
 CHECK (jsonb_typeof(service_info)='object');
