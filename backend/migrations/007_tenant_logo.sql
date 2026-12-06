-- Logo de cada cliente (PNG, JPEG o WebP, hasta 500 KB), guardado en la base: viaja con los backups
-- y no hace falta un volumen de archivos. Sin logo, la app muestra el nombre del cliente.
ALTER TABLE tenants
  ADD COLUMN logo            BYTEA,
  ADD COLUMN logo_type       VARCHAR(20),
  ADD COLUMN logo_updated_at TIMESTAMPTZ;
