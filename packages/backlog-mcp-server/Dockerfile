FROM ghcr.io/nulab/backlog-mcp-server:v0.11.0 AS mcp-server

# entrypoint（SSMから BACKLOG_API_KEY を実行時取得）用の依存パッケージ
FROM node:22-slim AS entrypoint-build
WORKDIR /entrypoint
COPY package.json ./
RUN npm install --omit=dev

FROM node:22-slim
WORKDIR /app
COPY --from=mcp-server /app/build ./build
COPY --from=mcp-server /app/node_modules ./node_modules
COPY --from=mcp-server /app/package.json ./

COPY --from=entrypoint-build /entrypoint/node_modules /entrypoint/node_modules
COPY entrypoint.mjs /entrypoint/entrypoint.mjs
COPY package.json /entrypoint/package.json

COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.0.0 /lambda-adapter /opt/extensions/lambda-adapter

ENV PORT=3333
ENV AWS_LWA_PORT=3333
ENV AWS_LWA_READINESS_CHECK_PATH=/mcp
ENV AWS_LWA_READINESS_CHECK_PROTOCOL=tcp

ENV AWS_LWA_INVOKE_MODE=response_stream
ENV MCP_TRANSPORT=http
ENV MCP_HTTP_HOST=0.0.0.0
ENV MCP_HTTP_PORT=3333
ENV MCP_HTTP_PATH=/mcp

CMD ["node", "/entrypoint/entrypoint.mjs", "--enable-toolsets", "project", "issue", "wiki"]
