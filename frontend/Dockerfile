# Latest Node 26: rebuilds get its security fixes. docker-compose.yml sets
# `pull: true`, otherwise Docker would reuse an older cached image.
FROM node:26-alpine AS base
WORKDIR /app

# Dependencies, then the sources and the build settings shared by the dev
# image and the production build.
FROM base AS source
COPY package*.json ./
RUN npm ci

# VITE_* values are baked into the bundle at build time.
ARG VITE_CADDY_URL
ARG VITE_BACKEND_URL
ARG VITE_INSTANCE_SHORT_NAME
ARG VITE_INSTANCE_NAME
ARG VITE_MAX_UPLOAD_SIZE
ARG VITE_OIDC_ISSUER
ARG VITE_OIDC_CLIENT_ID
ARG VITE_OIDC_REDIRECT_URI
ARG VITE_EXTERNAL_DASHBOARD_URL
ARG VITE_ACCOUNT_MANAGEMENT_URL
ARG VITE_ASSISTANT_URL
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL
ENV VITE_CADDY_URL=$VITE_CADDY_URL
ENV VITE_INSTANCE_SHORT_NAME=$VITE_INSTANCE_SHORT_NAME
ENV VITE_INSTANCE_NAME=$VITE_INSTANCE_NAME
ENV VITE_MAX_UPLOAD_SIZE=$VITE_MAX_UPLOAD_SIZE
ENV VITE_OIDC_ISSUER=$VITE_OIDC_ISSUER
ENV VITE_OIDC_CLIENT_ID=$VITE_OIDC_CLIENT_ID
ENV VITE_OIDC_REDIRECT_URI=$VITE_OIDC_REDIRECT_URI
ENV VITE_EXTERNAL_DASHBOARD_URL=$VITE_EXTERNAL_DASHBOARD_URL
ENV VITE_ACCOUNT_MANAGEMENT_URL=$VITE_ACCOUNT_MANAGEMENT_URL
ENV VITE_ASSISTANT_URL=$VITE_ASSISTANT_URL

# Application code (excluding what's defined in .dockerignore)
COPY . .

# Development image, selected by dev.yml (`target: dev`): ENV is unset, so
# entrypoint.sh starts the Vite dev server on the mounted sources.
FROM source AS dev
EXPOSE 4000
ENTRYPOINT ["sh", "/app/entrypoint.sh"]

FROM source AS build
RUN npm run build

# Production image (default target): the built bundle served by `serve`
# (pinned), no sources, no node_modules, run as the `node` user.
FROM base AS production
ENV ENV=PROD \
    NODE_ENV=production \
    NO_UPDATE_CHECK=1
RUN npm install --global serve@14.2.8 && npm cache clean --force
COPY --from=build /app/dist ./dist
# csp.mjs* also picks up the CSP config generator when it exists.
COPY entrypoint.sh csp.mjs* ./
# /app stays writable by `node` for files generated at startup.
RUN chown node:node /app
USER node
EXPOSE 4000
ENTRYPOINT ["sh", "/app/entrypoint.sh"]
