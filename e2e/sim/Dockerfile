FROM node:22-alpine
WORKDIR /sim
COPY server.js .
EXPOSE 9000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:9000/healthz || exit 1
CMD ["node", "server.js"]
