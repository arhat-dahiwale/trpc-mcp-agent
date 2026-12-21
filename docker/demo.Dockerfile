# Demo stack image (never published). One workspace install, two targets:
#   backend    -> examples/backend (API, MCP, Socket.IO; also the worker and migrate jobs)
#   playground -> apps/playground (Next.js custom server; proxies /api, /mcp, /socket.io to the backend)

FROM node:22-bookworm-slim AS workspace
ENV CI=true PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
# Every workspace package the backend imports from dist (its dependencies, not itself).
RUN pnpm turbo run build --filter="@trpc-mcp/examples-backend^..."

FROM workspace AS backend
ENV NODE_ENV=production
WORKDIR /repo/examples/backend
EXPOSE 3001
CMD ["pnpm", "start"]

FROM workspace AS playground
# Next fixes rewrites at build time.
ARG BACKEND_URL=http://backend:3001
ENV BACKEND_URL=$BACKEND_URL NODE_ENV=production
WORKDIR /repo/apps/playground
RUN pnpm build
EXPOSE 3000
CMD ["pnpm", "start"]
