FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY standalone ./
COPY static ./.next/static
COPY public ./public
RUN mkdir -p .next/cache && chown -R node:node .next
USER node
CMD ["node", "server.js"]
