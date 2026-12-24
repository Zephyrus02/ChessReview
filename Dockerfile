FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends stockfish python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 DATABASE_PATH=/data/chess.db STOCKFISH_PATH=/usr/games/stockfish
EXPOSE 3001
CMD ["npm", "start"]
