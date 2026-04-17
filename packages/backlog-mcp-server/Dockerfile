FROM node:22-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y git && rm -rf /var/lib/apt/lists/*
RUN git clone https://github.com/nulab/backlog-mcp-server.git .
RUN npm ci && npm run build

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./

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

CMD ["node", "build/index.js", "--enable-toolsets", "project", "issue", "wiki"]
