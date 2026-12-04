-- Break Scheduler — esquema inicial
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── TENANTS (cada call center es un tenant) ──────────────────
CREATE TABLE tenants (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(255) NOT NULL,
  slug        VARCHAR(100) UNIQUE NOT NULL,  -- ej: "claro-cordoba"
  plan        VARCHAR(50)  NOT NULL DEFAULT 'basic',
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── CAMPAIGNS (campañas/skills por tenant) ───────────────────
CREATE TABLE campaigns (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(255) NOT NULL,  -- ej: "Claro 611", "Customer"
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── USERS (supervisores y asesores) ─────────────────────────
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id   UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  dni           VARCHAR(50) NOT NULL,
  name          VARCHAR(255) NOT NULL,
  email         VARCHAR(255),
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(20) NOT NULL CHECK (role IN ('supervisor','advisor')),
  supervisor_name VARCHAR(255),
  active        BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, dni)
);

-- ── WEEKLY SCHEDULES (jornada semanal por asesor) ────────────
CREATE TABLE weekly_schedules (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  day_name    VARCHAR(20) NOT NULL CHECK (day_name IN (
                'lunes','martes','miércoles','jueves','viernes','sábado','domingo'
              )),
  start_time  TIME,          -- NULL = franco (OFF)
  end_time    TIME,          -- NULL = franco (OFF)
  is_off      BOOLEAN NOT NULL DEFAULT false,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, day_name)
);

-- ── REQUIRED INTERVALS (requerido de Claro por día/intervalo) ─
CREATE TABLE required_intervals (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id UUID REFERENCES campaigns(id) ON DELETE CASCADE,
  day_name    VARCHAR(20) NOT NULL,
  interval    VARCHAR(5)  NOT NULL,  -- "00:00", "00:30", ..., "23:30"
  required    INTEGER NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, campaign_id, day_name, interval)
);

-- ── SESSIONS (logins del día) ────────────────────────────────
CREATE TABLE sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  day_date        DATE NOT NULL DEFAULT CURRENT_DATE,
  -- Planned schedule (from weekly_schedules at login time)
  planned_start   TIME,
  planned_end     TIME,
  -- Actual schedule confirmed by advisor at login
  actual_start    TIME NOT NULL,
  actual_end      TIME NOT NULL,
  lunch_mins      INTEGER NOT NULL DEFAULT 0,
  login_time      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  logout_time     TIMESTAMPTZ,
  active          BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── BREAKS (break asignado por sesión) ───────────────────────
CREATE TABLE breaks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  break_start     TIME NOT NULL,
  break_end       TIME NOT NULL,
  lunch_mins      INTEGER NOT NULL,
  assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reassigned      BOOLEAN NOT NULL DEFAULT false,
  reassign_reason VARCHAR(100),  -- 'auto_logout', 'manual_supervisor'
  UNIQUE (session_id)
);

-- ── BREAK HISTORY (historial para reportes) ──────────────────
CREATE TABLE break_history (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  day_date        DATE NOT NULL,
  break_start     TIME NOT NULL,
  break_end       TIME NOT NULL,
  lunch_mins      INTEGER NOT NULL,
  actual_start    TIME,    -- when advisor actually started break (future feature)
  actual_end      TIME,    -- when advisor actually ended break (future feature)
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── INDEXES ──────────────────────────────────────────────────
CREATE INDEX idx_sessions_tenant_date    ON sessions(tenant_id, day_date);
CREATE INDEX idx_sessions_user           ON sessions(user_id);
CREATE INDEX idx_sessions_active         ON sessions(active, day_date);
CREATE INDEX idx_breaks_session          ON breaks(session_id);
CREATE INDEX idx_breaks_tenant_date      ON breaks(tenant_id);
CREATE INDEX idx_required_tenant_day     ON required_intervals(tenant_id, day_name);
CREATE INDEX idx_weekly_user             ON weekly_schedules(user_id);
CREATE INDEX idx_users_tenant_dni        ON users(tenant_id, dni);

