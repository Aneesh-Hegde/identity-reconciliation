# --- Build stage: install deps with dev-dependencies available ---
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .

# --- Runtime stage: slim image, prod deps only ---
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV DATABASE_URL="/data/dev.db"
COPY package*.json ./
RUN npm install --omit=dev
COPY --from=build /app/src ./src
RUN mkdir -p /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "src/index.js"]
