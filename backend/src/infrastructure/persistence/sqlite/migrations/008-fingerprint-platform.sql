-- Plataforma o proxy detectado en el último escaneo pasivo (p. ej. cloudflare, vercel).
ALTER TABLE monitor_fingerprints ADD COLUMN last_platform TEXT;
