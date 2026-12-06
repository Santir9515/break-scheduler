-- Momento en que se vio que la sesión ya no tenía horario posible de almuerzo (el asesor entró
-- cuando su ventana ya había pasado). Con la marca, el job deja de reintentar y el supervisor recibe
-- un solo aviso. NULL = normal.
ALTER TABLE sessions ADD COLUMN break_missed_at TIMESTAMPTZ;
