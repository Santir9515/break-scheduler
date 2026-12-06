-- Fecha del último cambio o blanqueo de contraseña de cada usuario. Los tokens llevan esta marca y,
-- si no coincide, dejan de servir. NULL = nunca cambió desde esta migración: los tokens ya emitidos
-- (que no traen la marca) siguen valiendo, así el despliegue no desconecta a nadie a mitad de turno.
ALTER TABLE users ADD COLUMN password_changed_at TIMESTAMPTZ;
