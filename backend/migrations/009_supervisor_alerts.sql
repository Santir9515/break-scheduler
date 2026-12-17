-- Avisos al supervisor (reasignaciones de breaks y asesores sin horario de break), guardados en el
-- servidor para verlos aunque no se tuviera la pantalla abierta cuando pasaron. data: el aviso tal
-- como viaja por el socket. Se borran solos a los 30 días (job).
CREATE TABLE alerts (
  id          UUID PRIMARY KEY,
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data        JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_alerts_tenant ON alerts (tenant_id, created_at DESC);

-- Hasta cuándo vio los avisos cada supervisor (los posteriores se muestran como nuevos)
ALTER TABLE users ADD COLUMN alerts_seen_at TIMESTAMPTZ;
