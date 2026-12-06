-- Administradores de plataforma: cambio de contraseña obligatorio (alta o blanqueo hecho por otro)
-- y fecha del último cambio, para invalidar los tokens emitidos antes.
ALTER TABLE platform_admins
  ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN password_changed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW();
