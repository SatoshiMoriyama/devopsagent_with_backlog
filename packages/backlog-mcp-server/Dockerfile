FROM node:22-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y git && rm -rf /var/lib/apt/lists/*
# HTTPトランスポート対応はまだリリースタグに含まれていないため、動作確認済みのコミットハッシュを固定
RUN git clone https://github.com/nulab/backlog-mcp-server.git . && \
    git checkout 0e5e0d73decd1363c330002215f95eb750bf12d2
RUN npm ci && npm run build && npm prune --omit=dev

# entrypoint（SSMから BACKLOG_API_KEY を実行時取得）用の依存パッケージ
FROM node:22-slim AS entrypoint-build
WORKDIR /entrypoint
COPY package.json ./
RUN npm install --omit=dev

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./

COPY --from=entrypoint-build /entrypoint/node_modules /entrypoint/node_modules
COPY entrypoint.mjs /entrypoint/entrypoint.mjs
COPY package.json /entrypoint/package.json

COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.0.0 /lambda-adapter /opt/extensions/lambda-adapter

ENV PORT=3333
ENV AWS_LWA_PORT=3333
ENV AWS_LWA_READINESS_CHECK_PATH=/mcp
ENV AWS_LWA_READINESS_CHECK_PROTOCOL=tcp

ENV MCP_TRANSPORT=http
ENV MCP_HTTP_HOST=0.0.0.0
ENV MCP_HTTP_PORT=3333
ENV MCP_HTTP_PATH=/mcp
ENV MCP_HTTP_JSON_RESPONSE=true

CMD ["node", "/entrypoint/entrypoint.mjs", "--enable-toolsets", "project", "issue", "wiki"]
