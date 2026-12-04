-- Breaks planificados para días futuros (se confirman al loguearse el asesor)
ALTER TABLE breaks ALTER COLUMN session_id DROP NOT NULL;
ALTER TABLE breaks ADD COLUMN IF NOT EXISTS planned      BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE breaks ADD COLUMN IF NOT EXISTS confirmed    BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE breaks ADD COLUMN IF NOT EXISTS planned_date DATE;
ALTER TABLE breaks ADD COLUMN IF NOT EXISTS plan_start   TIME;  -- jornada planificada del asesor
ALTER TABLE breaks ADD COLUMN IF NOT EXISTS plan_end     TIME;

CREATE UNIQUE INDEX IF NOT EXISTS uq_breaks_planned_user_date
  ON breaks (user_id, planned_date) WHERE planned = true;
CREATE INDEX IF NOT EXISTS idx_breaks_planned ON breaks (tenant_id, planned_date) WHERE planned = true;
CREATE INDEX IF NOT EXISTS idx_breaks_tenant_session ON breaks (tenant_id, session_id);
