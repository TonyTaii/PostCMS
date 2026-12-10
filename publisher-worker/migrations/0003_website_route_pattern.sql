-- Add route_pattern column to website_configs for exact WP URL preservation (/{slug}, /tin-tuc/{slug}, /news/{slug})
ALTER TABLE website_configs ADD COLUMN route_pattern TEXT NOT NULL DEFAULT '/news/{slug}';
