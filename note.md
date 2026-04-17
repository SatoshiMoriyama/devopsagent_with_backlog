# AWS DevOps Agent × Backlog MCP 技術選定メモ

## やりたいこと

AWS DevOps AgentにBacklogのMCPサーバーを接続して、課題やWikiをDevOps Agentから参照できるようにする。

## AWS DevOps AgentのMCP接続要件

- Streamable HTTPトランスポートのみ対応（stdio不可）
- 認証: OAuth Client Credentials / OAuth 3LO / APIキーの3種類
- 読み取り専用ツールのみ推奨

## MCPサーバーの選定

### 候補

1. backlog-readonly-mcp（自作のstdio版）
2. nulab公式 backlog-mcp-server

### 決定: nulab公式を採用

- Streamable HTTPトランスポートにネイティブ対応（`--transport http` または `MCP_TRANSPORT=http`）
- フィールド選択（`--optimize-response`）やトークン制限（`--max-tokens`）など運用向け機能が充実
- ツールセットの選択が可能（`--enable-toolsets project issue wiki` のようにスペース区切りで指定）
- 自前でPython書き直す必要がない

### 注意: 公式Dockerイメージ（v0.10.0）はstdio専用

- `ghcr.io/nulab/backlog-mcp-server:latest` のDockerイメージはstdioトランスポートのみ対応
- `build/index.js` に `StdioServerTransport` しか含まれていない（`docker inspect` と `grep` で確認済み）
- HTTPトランスポート対応はmainブランチの最新コードにのみ存在
- そのため、GitHubからクローンして自前ビルドが必要

## Streamable HTTP化の方式

### 検討した方式

| 方式 | 概要 | 評価 |
|------|------|------|
| supergateway | stdio→HTTP変換プロキシ（Node.js） | ○ 手軽だがホスティング先が必要 |
| mcp-proxy | stdio→HTTP変換プロキシ（Python） | ○ 同上 |
| FastMCPプロキシ | `create_proxy()` でstdioをラップ | ○ 認証組み込み可能だがサブプロセス必要 |
| FastMCPで直接実装 | Backlog APIを直接叩くPython版 | ○ サブプロセス不要、Lambda対応可 |
| 公式MCPサーバーをmainからビルド | `--transport http` で起動 | ◎ 追加実装不要 |

### 決定: 公式MCPサーバーのmainブランチを自前ビルド

公式がStreamable HTTPに対応していたため、プロキシも書き直しも不要。ただしDockerイメージにはまだ反映されていないため、Dockerfileでgit cloneしてビルドする。

## ホスティングの選定

### 候補

| 方式 | 月額目安 | 備考 |
|------|---------|------|
| ECS Fargate | ~$10-15 | 常時起動、コールドスタートなし |
| App Runner | ~$2-5 | リクエストなし時はCPU課金なし |
| EC2 t4g.nano | ~$3 | 常時起動 |
| Lambda + API Gateway | ~$0 | ほぼ無料枠内 |

### 決定: Lambda + REST API Gateway

- コスト最優先。DevOps Agentからの呼び出し頻度は低いため、従量課金が最適
- Lambda Web Adapter（v1.0.0 GA）を使えば公式MCPサーバーをそのまま動かせる
- `MCP_HTTP_JSON_RESPONSE=true` でJSON応答モードにすればSSE不要でLambdaと相性が良い
- コールドスタート（~5秒）はDevOps Agentの用途なら許容範囲

### Lambda Web Adapter関連のハマりポイント

- Lambda Web Adapterのイメージパス: `public.ecr.aws/awsguru/aws-lambda-adapter:1.0.0`（`web-adapter` ではなく `adapter`）
- `AWS_LWA_INVOKE_MODE` はデフォルトの `buffered` を使う。`response_stream` にするとREST API Gatewayのプロキシ統合と互換性がなく502になる
- readiness checkは `tcp` プロトコルを使う（MCPサーバーの `/mcp` はPOSTのみ受け付けるため、HTTPのGETチェックは失敗する）
- 公式MCPサーバーのDockerイメージのエントリーポイントは `build/index.js`（`dist/index.js` ではない）

### REST API Gateway vs HTTP API Gateway

- REST API Gateway（v1）を採用: APIキープラン機能が使える
- HTTP API Gateway（v2）にはAPIキープラン機能がない
- Lambda Web Adapterの `buffered` モードならREST API Gatewayのプロキシ統合で正常動作（検証済み）

## 認証の選定

### DevOps Agent → MCPサーバー間

- DevOps Agentは APIキー認証 を選択
- 公式MCPサーバー自体には認証機能がないため、API Gatewayで認証を実施
- API GatewayのAPIキープランでリクエストを認証
- DevOps AgentのAPIキー登録時に以下を設定:
  - APIキー名: 任意
  - ヘッダー名: `x-api-key`（API Gatewayの標準APIキー検証に合わせる）
  - APIキー値: API Gatewayで発行したAPIキーの値
- ヘッダー名はDevOps Agent側で自由に指定可能（ドキュメント確認済み）

### MCPサーバー → Backlog API間

- Backlog APIキーは SSM Parameter Store に **SecureString** 型で保存
- Lambdaコンテナの entrypoint.mjs が起動時に AWS SDK で SSM から取得し、子プロセスの環境変数として公式MCPサーバーに渡す
- Lambda関数の設定自体には APIキー が載らないため、`lambda:GetFunctionConfiguration` 権限を持つ者からも値は見えない
- Lambda実行ロールには該当SSMパラメータの `GetParameter` 権限のみ付与（`grantRead`）

## 最終構成

```
[DevOps Agent] --APIキー(x-api-key)--> [REST API Gateway] --> [Lambda (Web Adapter, buffered)]
    └─> [entrypoint.mjs] --(起動時取得)--> [SSM SecureString: BACKLOG_API_KEY]
    └─> [公式MCPサーバー(mainビルド)] --> [Backlog API]
```

### 有効にしたツールセット

`--enable-toolsets project issue wiki`

利用可能なツール:
- get_project_list, get_project, add_project, update_project, delete_project
- get_issues, get_issue, count_issues, add_issue, update_issue, delete_issue
- get_issue_comments, add_issue_comment
- get_wiki_pages, get_wikis_count, get_wiki, add_wiki, update_wiki
- get_priorities, get_categories, get_custom_fields, get_issue_types, get_resolutions
- その他（watching, version_milestone, organizations）

DevOps Agent側のAgent Spaceで読み取り専用ツールのみallowlistすること。

## デプロイ手順

### 1. SSMパラメータ登録

```bash
aws ssm put-parameter --name /backlog-mcp/BACKLOG_DOMAIN --value "xxx.backlog.com" --type String
aws ssm put-parameter --name /backlog-mcp/BACKLOG_API_KEY --value "your-backlog-key" --type SecureString
```

※ すでに `String` 型で登録済みの場合は型変更不可のため、一度削除してから再登録する必要がある。

```bash
aws ssm delete-parameter --name /backlog-mcp/BACKLOG_API_KEY
aws ssm put-parameter --name /backlog-mcp/BACKLOG_API_KEY --value "your-backlog-key" --type SecureString
```

### 2. CDKデプロイ

```bash
pnpm cdk:deploy
```

出力値:
- `ApiEndpoint`: MCPエンドポイントURL
- `ApiKeyId`: APIキーのID

### 3. APIキーの値を確認

```bash
aws apigateway get-api-key --api-key <ApiKeyId> --include-value --query 'value' --output text
```

### 4. DevOps AgentにMCPサーバーを登録

1. DevOps Agentコンソール → Capability Providers → MCP Server → Register
2. MCP server details:
   - Name: Backlog MCP Server
   - Endpoint URL: `https://xxx.execute-api.region.amazonaws.com/prod/mcp`
3. Authorization flow: APIキー を選択
4. Authorization configuration:
   - APIキー名: 任意（例: `backlog-mcp-key`）
   - ヘッダー名: `x-api-key`
   - APIキー値: 手順3で確認した値
5. Agent Spaceに紐づけて読み取り専用ツールのみallowlist

## 動作確認済み（2026-04-17）

- initialize: OK
- tools/list: 34ツール確認
- get_project_list: プロジェクト一覧取得OK
- get_issues: 課題一覧取得OK
- APIキーなしアクセス: Forbidden（認証OK）

## 参考リンク

- nulab公式MCPサーバー: https://github.com/nulab/backlog-mcp-server
- AWS Builder Center MCP on Lambda: https://builder.aws.com/content/2vzj07Wyk6Lw281Tvs1Lw7kJJNW/building-scalable-mcp-servers-on-aws-lambda-a-practical-guide
- Lambda Web Adapter: https://github.com/aws/aws-lambda-web-adapter
- Lambda Web Adapter レスポンスストリーミング: https://aws.amazon.com/blogs/compute/using-response-streaming-with-aws-lambda-web-adapter-to-optimize-performance/
- REST API Gateway レスポンスストリーミング: https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode-lambda.html
- AWS DevOps Agent MCP接続ドキュメント: https://docs.aws.amazon.com/devopsagent/latest/userguide/configuring-capabilities-for-aws-devops-agent-connecting-mcp-servers.html
