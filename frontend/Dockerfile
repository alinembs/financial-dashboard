# build stage
FROM oven/bun:1-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
RUN bun run build

# serve stage: Node SSR (TanStack Start) atrás de nginx na mesma imagem.
# Motivo: o bundle nitro (preset cloudflare do @lovable.dev/vite-tanstack-config)
# renderiza o HTML mas NÃO serve /assets/* (404). O nginx serve dist/client
# como estático e faz proxy do resto para o Node em 127.0.0.1:3001.
FROM oven/bun:1-alpine
RUN apk add --no-cache nginx && mkdir -p /run/nginx /var/cache/nginx
WORKDIR /app
ENV NODE_ENV=production
# Reinstala só deps de produção em vez de copiar node_modules do build
# (evita vazar devDeps e binários de build para o runtime).
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY --from=build /app/dist ./dist
COPY nginx.ssr-proxy.conf /etc/nginx/nginx.conf
EXPOSE 3000
# PORT do Node vem do compose (3001 interno); nginx escuta 3000.
CMD ["sh", "-c", "bun dist/server/server.js & exec nginx -g 'daemon off;'"]
