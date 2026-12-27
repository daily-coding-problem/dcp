FROM node:22-alpine
RUN apk add --no-cache postgresql-client
WORKDIR /app
COPY journey.mjs .
CMD ["node", "journey.mjs"]
