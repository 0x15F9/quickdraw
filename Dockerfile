FROM oven/bun:1.3.14 AS build
WORKDIR /app

# vue-tsc (used by the client build) needs a real Node.js binary; Bun's own
# node shim isn't enough for its language-server internals.
RUN apt-get update && apt-get install -y --no-install-recommends nodejs \
  && rm -rf /var/lib/apt/lists/*

COPY package.json bun.lock ./
COPY packages/client/package.json packages/client/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN bun install --frozen-lockfile

COPY . .
RUN bun --filter @quickdraw/client build

FROM oven/bun:1.3.14 AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json bun.lock ./
COPY packages/client/package.json packages/client/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN bun install --frozen-lockfile --production

COPY packages/server/src packages/server/src
COPY packages/shared/src packages/shared/src
COPY --from=build /app/packages/client/dist packages/client/dist

EXPOSE 3000
CMD ["bun", "--filter", "@quickdraw/server", "start"]
