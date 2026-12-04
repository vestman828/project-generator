ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build

WORKDIR /app/backend

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

RUN npm run build

RUN npm prune --omit=dev


FROM ${NODE_IMAGE} AS runtime

ENV NODE_ENV=production

WORKDIR /app/backend

COPY --from=build --chown=node:node /app/backend/package.json ./
COPY --from=build --chown=node:node /app/backend/package-lock.json ./
COPY --from=build --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=build --chown=node:node /app/backend/dist ./dist

RUN mkdir -p /app/storage/images \
    && chown -R node:node /app/storage

USER node

EXPOSE 3000

CMD ["npm", "run", "start:prod"]