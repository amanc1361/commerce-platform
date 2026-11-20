ARG DOCKER_REGISTRY=docker.io
FROM ${DOCKER_REGISTRY}/library/golang:1.27.4-alpine AS build
WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /server ./cmd/api
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /migrate ./cmd/migrate
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /importer ./cmd/importer
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /bootstrap-admin ./cmd/bootstrap-admin
FROM ${DOCKER_REGISTRY}/library/alpine:3.21
RUN adduser -D -H app
RUN mkdir -p /data/media /data/imports && chown -R app:app /data
COPY --from=build /server /app/server
COPY --from=build /migrate /app/migrate
COPY --from=build /importer /app/importer
COPY --from=build /bootstrap-admin /app/bootstrap-admin
COPY migrations_v2 /app/migrations_v2
USER app
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 CMD ["/app/server", "healthcheck"]
ENTRYPOINT ["/app/server"]

