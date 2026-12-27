FROM node:22-alpine
RUN apk add --no-cache postgresql-client
WORKDIR /app
COPY *.mjs .
# One file at a time: the daily job mails every subscriber, so two tests at once would see each other's runs.
CMD ["node", "--test", "--test-concurrency=1", "--test-reporter=spec"]
