FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY src ./src
COPY .env.example ./.env.example

RUN mkdir -p output

CMD ["npm", "run", "api"]
