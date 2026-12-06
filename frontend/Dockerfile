FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# VITE_API_URL vacío: el frontend usa el mismo dominio (Caddy enruta /api al backend).
# La organización sale del subdominio: la misma imagen sirve a todos los clientes.
RUN npm run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
