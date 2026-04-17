import * as cdk from "aws-cdk-lib/core";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import * as ssm from "aws-cdk-lib/aws-ssm";
import type { Construct } from "constructs";
import * as path from "node:path";

export class BacklogMcpServerStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // SSMパラメータ参照
    const backlogDomain = ssm.StringParameter.valueForStringParameter(
      this,
      "/backlog-mcp/BACKLOG_DOMAIN",
    );
    const backlogApiKey = ssm.StringParameter.valueForStringParameter(
      this,
      "/backlog-mcp/BACKLOG_API_KEY",
    );

    // Lambda関数 (公式MCPサーバー mainブランチビルド + Web Adapter)
    const fn = new lambda.DockerImageFunction(this, "BacklogMcpServer", {
      code: lambda.DockerImageCode.fromImageAsset(
        path.join(__dirname, "../../backlog-mcp-server"),
      ),
      memorySize: 1024,
      timeout: cdk.Duration.seconds(30),
      architecture: lambda.Architecture.X86_64,
      environment: {
        BACKLOG_DOMAIN: backlogDomain,
        BACKLOG_API_KEY: backlogApiKey,
      },
    });

    // REST API Gateway
    const api = new apigateway.RestApi(this, "BacklogMcpApi", {
      restApiName: "Backlog MCP Server",
      description: "API Gateway for Backlog MCP Server",
      apiKeySourceType: apigateway.ApiKeySourceType.HEADER,
    });

    // Lambda統合
    const integration = new apigateway.LambdaIntegration(fn);

    // /mcp エンドポイント (POST)
    const mcpResource = api.root.addResource("mcp");
    mcpResource.addMethod("POST", integration, { apiKeyRequired: true });

    // APIキー + 使用量プラン
    const apiKey = api.addApiKey("BacklogMcpApiKey", {
      apiKeyName: "backlog-mcp-api-key",
    });

    const usagePlan = api.addUsagePlan("BacklogMcpUsagePlan", {
      name: "BacklogMcpUsagePlan",
      throttle: { rateLimit: 10, burstLimit: 20 },
    });
    usagePlan.addApiStage({ stage: api.deploymentStage });
    usagePlan.addApiKey(apiKey);

    // 出力
    new cdk.CfnOutput(this, "ApiEndpoint", {
      value: `${api.url}mcp`,
      description: "MCP endpoint for DevOps Agent",
    });

    new cdk.CfnOutput(this, "ApiKeyId", {
      value: apiKey.keyId,
      description:
        "API Key ID (値は aws apigateway get-api-key --api-key <ID> --include-value で確認)",
    });
  }
}
