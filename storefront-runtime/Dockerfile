ARG DOCKER_REGISTRY=docker.io
FROM ${DOCKER_REGISTRY}/library/node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/storefront-contract/package.json packages/storefront-contract/package.json
COPY packages/next-storefront/package.json packages/next-storefront/package.json
COPY themes/reference/package.json themes/reference/package.json
COPY themes/classic/package.json themes/classic/package.json
COPY storefront-runtime/package.json storefront-runtime/package.json
RUN --mount=type=cache,target=/root/.npm npm ci
FROM dependencies AS build
ARG INTERNAL_API_URL=http://backend:8080/api/v1
ENV INTERNAL_API_URL=$INTERNAL_API_URL NEXT_TELEMETRY_DISABLED=1
COPY packages packages
COPY themes themes
COPY storefront-runtime storefront-runtime
RUN npm run build:storefront
FROM ${DOCKER_REGISTRY}/library/node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/storefront-runtime/.next/standalone ./
COPY --from=build /app/storefront-runtime/.next/static ./storefront-runtime/.next/static
COPY --from=build /app/storefront-runtime/public ./storefront-runtime/public
COPY admin/public/assets/font-license.txt ./storefront-runtime/public/assets/font-license.txt
RUN mkdir -p /app/storefront-runtime/.next/cache && chown -R node:node /app/storefront-runtime/.next/cache
USER node
EXPOSE 3000
CMD ["node","storefront-runtime/server.js"]
