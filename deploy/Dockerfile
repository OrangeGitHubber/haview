# Build: docker build -f deploy/Dockerfile -t haview .   (run from repo root)

# 1. Build the SPA
FROM mirror.gcr.io/library/node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# 2. Runtime: tiny Node server (serves the SPA, reverse-proxies HA, stores config)
FROM mirror.gcr.io/library/node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund
COPY server ./server
COPY --from=build /app/dist ./dist
EXPOSE 80
# config + profiles persist here; map an appdata path to /data on the host
VOLUME ["/data"]
CMD ["node", "server/server.mjs"]
