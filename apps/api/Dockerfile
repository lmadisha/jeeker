FROM node:22-slim AS build
WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
COPY packages/payments/package.json packages/payments/
COPY packages/design-tokens/package.json packages/design-tokens/
RUN corepack enable && pnpm --filter api... install --frozen-lockfile --ignore-scripts

COPY tsconfig.base.json ./
COPY apps/api/tsconfig.json apps/api/
COPY apps/api/src/ apps/api/src/
COPY packages/shared/src/ packages/shared/src/
COPY packages/payments/src/ packages/payments/src/
COPY packages/design-tokens/src/ packages/design-tokens/src/
COPY packages/i18n/src/en.json packages/i18n/src/en.json
RUN pnpm --filter api build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /workspace/apps/api/dist/index.js ./index.js
USER node
EXPOSE 3001
CMD ["node", "index.js"]
