FROM node:18-alpine

WORKDIR /app

COPY services/core-service/package.json ./
RUN npm install

COPY services/core-service/ ./ 

EXPOSE 3000

CMD ["node", "src/index.js"]