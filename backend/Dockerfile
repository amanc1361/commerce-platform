ARG DOCKER_REGISTRY=docker.io
FROM ${DOCKER_REGISTRY}/library/golang:1.27.4-alpine AS build
WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN --mount=type=cache,id=commerce-platform-go-build,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /server ./cmd/api
RUN --mount=type=cache,id=commerce-platform-go-build,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /migrate ./cmd/migrate
RUN --mount=type=cache,id=commerce-platform-go-build,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /importer ./cmd/importer
RUN --mount=type=cache,id=commerce-platform-go-build,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /bootstrap-admin ./cmd/bootstrap-admin
RUN --mount=type=cache,id=commerce-platform-go-build,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /pilot-seed ./cmd/pilot-seed
RUN --mount=type=cache,id=commerce-platform-go-build,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /theme-worker ./cmd/theme-worker
RUN --mount=type=cache,id=commerce-platform-go-build,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /media-maintenance ./cmd/media-maintenance
FROM ${DOCKER_REGISTRY}/library/alpine:3.21
RUN adduser -D -H app
RUN mkdir -p /data/media /data/imports && chown -R app:app /data
COPY --from=build /server /app/server
COPY --from=build /migrate /app/migrate
COPY --from=build /importer /app/importer
COPY --from=build /bootstrap-admin /app/bootstrap-admin
COPY --from=build /pilot-seed /app/pilot-seed
COPY --from=build /theme-worker /app/theme-worker
COPY --from=build /media-maintenance /app/media-maintenance
COPY migrations_v2 /app/migrations_v2
RUN find /app/migrations_v2 -type d -exec chmod 0755 {} + \
    && find /app/migrations_v2 -type f -exec chmod 0644 {} +
LABEL com.commerce.restore-read-only="1"
USER app
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 CMD ["/app/server", "healthcheck"]
ENTRYPOINT ["/app/server"]

