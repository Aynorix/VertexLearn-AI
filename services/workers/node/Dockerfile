FROM node:18-alpine

WORKDIR /app

COPY services/workers/node/package.json ./
RUN npm install

COPY services/workers/node/ ./

CMD ["node", "src/index.js"]