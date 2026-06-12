FROM node:20-alpine

# Instala wget para o healthcheck do docker-compose
RUN apk add --no-cache wget

WORKDIR /app

# Copia só o package.json primeiro para aproveitar o cache do Docker
COPY package.json ./
RUN npm install 

# Copia o código-fonte
COPY src/ ./src/

EXPOSE 3001

# Usuário não-root por segurança
USER node

CMD ["node", "src/server.js"]