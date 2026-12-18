# Latest Node 26: rebuilds get its security fixes. docker-compose.yml sets
# `pull: true`, otherwise Docker would reuse an older cached image.
FROM node:26-alpine AS base
WORKDIR /app

# All dependencies, dev tools included (Nest CLI, TypeScript, ts-node).
FROM base AS deps
COPY package*.json ./
RUN npm ci

# Development image, selected by dev.yml (`target: dev`). dev.yml mounts the
# sources over /app and runs the watcher, so nothing is built here.
FROM deps AS dev
COPY . .
EXPOSE 3000
CMD ["npm", "run", "start"]

# Compile the application, migrations included (dist/migrations).
FROM deps AS build
COPY . .
RUN npm run build

# Runtime dependencies only. Native modules (bcrypt, sharp) are installed on
# the same Alpine (musl) base as the runtime image.
FROM base AS prod-deps
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Production image (default target): compiled code and runtime dependencies,
# no compiler and no sources. The application runs as the `node` user.
FROM base AS production
ENV NODE_ENV=production
RUN apk add --no-cache su-exec
COPY package*.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY docker-entrypoint.sh /usr/local/bin/mmu-entrypoint
RUN mkdir -p upload logs && chown node:node upload logs
EXPOSE 3000
# Starts as root only to give the mounted upload and log folders to `node`
# (files written by older images belong to root), then runs the app as `node`.
ENTRYPOINT ["mmu-entrypoint"]
CMD ["node", "dist/main.js"]
