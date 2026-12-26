FROM golang:1.27.5-alpine3.25 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /app .

FROM alpine:3.25.1
RUN adduser -D -u 10001 app && mkdir /data && chown app /data
COPY --from=build /app /usr/local/bin/app
USER app
ENV DB_PATH=/data/app.db PORT=8080
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=3s --retries=20 CMD wget -qO- http://127.0.0.1:8080/readyz || exit 1
ENTRYPOINT ["app"]
