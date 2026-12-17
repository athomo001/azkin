-- Proveedor WAF / CDN / Proxy inverso detectado en las cabeceras HTTP del monitor.
ALTER TABLE heartbeats ADD COLUMN edge_protection TEXT;
