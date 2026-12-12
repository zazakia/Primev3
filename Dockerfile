# ── Stage 1: build the Vite frontend ────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps --ignore-scripts

# Build-time Firebase env args (injected by docker-compose build args)
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_FIREBASE_STORAGE_BUCKET
ARG VITE_FIREBASE_MESSAGING_SENDER_ID
ARG VITE_FIREBASE_DATABASE_ID
ARG VITE_FIREBASE_OAUTH_CLIENT_ID
ARG VITE_FIREBASE_RECAPTCHA_SITE_KEY
ARG VITE_FIREBASE_MEASUREMENT_ID

ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY
ENV VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN
ENV VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID
ENV VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID
ENV VITE_FIREBASE_STORAGE_BUCKET=$VITE_FIREBASE_STORAGE_BUCKET
ENV VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID
ENV VITE_FIREBASE_DATABASE_ID=$VITE_FIREBASE_DATABASE_ID
ENV VITE_FIREBASE_OAUTH_CLIENT_ID=$VITE_FIREBASE_OAUTH_CLIENT_ID
ENV VITE_FIREBASE_RECAPTCHA_SITE_KEY=$VITE_FIREBASE_RECAPTCHA_SITE_KEY
ENV VITE_FIREBASE_MEASUREMENT_ID=$VITE_FIREBASE_MEASUREMENT_ID

COPY . .
RUN npm run build

# ── Stage 2: production runtime ──────────────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev --legacy-peer-deps --ignore-scripts

# tsx for running server.ts directly
RUN npm install tsx --no-save --legacy-peer-deps --ignore-scripts

# Built frontend
COPY --from=builder /app/dist ./dist

# Server source
COPY --from=builder /app/src ./src
COPY --from=builder /app/server ./server
COPY server.ts liveVoiceBridge.ts tsconfig.json ./

ENV NODE_ENV=production
ENV PORT=3000
ENV DISABLE_HMR=true

EXPOSE 3000

CMD ["node", "--import", "tsx/esm", "server.ts"]
