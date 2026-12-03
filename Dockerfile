# =============================================================================
# Build multi-stage AGADEV Dashboard (Frontend Vite/React + Backend Express/TS)
# =============================================================================

# --- Stage 1 : Build Frontend ---
FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
ARG VITE_API_URL=/api
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

# --- Stage 2 : Build Backend ---
FROM node:22-alpine AS backend-build
WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm ci

COPY backend/ ./
RUN npm run build

# --- Stage 3 : Runtime ---
FROM node:22-alpine AS runtime
WORKDIR /app/backend

ENV NODE_ENV=production
ENV PORT=4000
ENV STATIC_DIR=/app/public

COPY backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=backend-build /app/backend/dist ./dist
COPY backend/db ./db
COPY --from=frontend-build /app/frontend/dist /app/public
COPY docker-entrypoint.sh /app/docker-entrypoint.sh

RUN sed -i 's/\r$//' /app/docker-entrypoint.sh \
  && chmod +x /app/docker-entrypoint.sh \
  && mkdir -p /app/backend/uploads/logos /app/backend/uploads/nno

EXPOSE 4000

ENTRYPOINT ["/app/docker-entrypoint.sh"]
