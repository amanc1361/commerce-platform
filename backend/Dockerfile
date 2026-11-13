FROM golang:1.27.4-alpine AS build
WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /server ./cmd/api
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /migrate ./cmd/migrate
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /importer ./cmd/importer
FROM alpine:3.21
RUN adduser -D -H app
COPY --from=build /server /app/server
COPY --from=build /migrate /app/migrate
COPY --from=build /importer /app/importer
COPY migrations_v2 /app/migrations_v2
USER app
EXPOSE 8080
ENTRYPOINT ["/app/server"]

