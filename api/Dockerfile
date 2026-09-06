FROM node:20-alpine

# Instala wget para o healthcheck do docker-compose
RUN apk add --no-cache wget

WORKDIR /app

# Copia manifestos primeiro para aproveitar o cache do Docker
COPY package*.json ./
RUN npm ci --omit=dev

# Copia o código-fonte
COPY src/ ./src/

RUN chown -R node:node /app

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3001/health || exit 1

# Usuário não-root por segurança
USER node

CMD ["node", "src/server.js"]
