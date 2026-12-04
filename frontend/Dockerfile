ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build

WORKDIR /app/frontend

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

RUN npm run build


FROM caddy:2.11.9-builder-alpine AS caddy-builder

RUN xcaddy build \
    --with github.com/mholt/caddy-ratelimit


FROM caddy:2.11.9-alpine

COPY --from=caddy-builder /usr/bin/caddy /usr/bin/caddy

COPY --from=build /app/frontend/dist /srv

COPY Caddyfile /etc/caddy/Caddyfile

EXPOSE 80 443
