FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
ARG VITE_TENANT_SLUG=demo
ENV VITE_TENANT_SLUG=$VITE_TENANT_SLUG
# VITE_API_URL vacío: el frontend usa el mismo dominio (Caddy enruta /api al backend)
RUN npm run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
