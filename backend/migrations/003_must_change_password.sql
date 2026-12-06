-- Contraseña asignada por otra persona (carga masiva, alta o blanqueo de un supervisor):
-- el usuario tiene que cambiarla en su próximo ingreso.
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false;

-- Los asesores existentes entraron con una contraseña inicial (en la nómina, su DOCUMENTO)
UPDATE users SET must_change_password = true WHERE role = 'advisor';
