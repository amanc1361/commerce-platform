FROM alpine:3.22
RUN adduser -D -H app && mkdir -p /data/media /data/imports && chown -R app:app /data
WORKDIR /app
COPY server migrate devbox-init importer bootstrap-admin theme-worker /app/
COPY migrations_v2 /app/migrations_v2
USER app
HEALTHCHECK --interval=5s --timeout=3s --start-period=15s --retries=30 CMD ["/app/server", "healthcheck"]
ENTRYPOINT ["/app/server"]
