# pipeline-analyzer — multi-stage build
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:20-alpine AS runtime
RUN apk add --no-cache tini
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3005 \
    DEPLOY_DB_PATH=/data/pipeline-analyzer.db

COPY --from=deps /app/node_modules ./node_modules
COPY package.json LICENSE README.md ./
COPY server.js ./
COPY lib ./lib
COPY views ./views

RUN mkdir -p /data && addgroup -S app && adduser -S -G app app && chown -R app:app /data /app
USER app

EXPOSE 3005

HEALTHCHECK --interval=20s --timeout=5s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3005)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini","--"]
CMD ["node","server.js"]
