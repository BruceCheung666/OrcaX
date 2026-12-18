ARG NODE_IMAGE=node:24.22.2-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
RUN npm install --prefix /opt/pnpm --no-audit --no-fund "$(node -p 'require("./package.json").packageManager.split("+")[0]')"
ENV PATH="/opt/pnpm/node_modules/.bin:$PATH"

FROM deps AS build
RUN pnpm install --frozen-lockfile
COPY contract/src/ contract/src/
COPY database/src/ database/src/
COPY postgres-schema/src/ postgres-schema/src/
COPY server/src/ server/src/
RUN pnpm build

FROM deps AS production
RUN pnpm install --prod --frozen-lockfile

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8080 ORCA_PUSH_DATA_DIR=/data
RUN mkdir /data && chown node:node /data
COPY --from=production /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
