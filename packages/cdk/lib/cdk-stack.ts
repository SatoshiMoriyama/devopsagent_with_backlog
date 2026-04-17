import * as path from 'node:path';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as cdk from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

export class BacklogMcpServerStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // SSMパラメータ参照（BACKLOG_DOMAIN は機密ではないため環境変数に直接展開）
    const backlogDomain = ssm.StringParameter.valueForStringParameter(
      this,
      '/backlog-mcp/BACKLOG_DOMAIN',
    );
    // BACKLOG_API_KEY は Lambda が実行時に SSM SecureString から取得する
    const backlogApiKeyParam =
      ssm.StringParameter.fromSecureStringParameterAttributes(
        this,
        'BacklogApiKeyParam',
        { parameterName: '/backlog-mcp/BACKLOG_API_KEY' },
      );

    // Lambda関数 (公式MCPサーバー mainブランチビルド + Web Adapter)
    const backlogMcpFn = new lambda.DockerImageFunction(this, 'BacklogMcpServer', {
      code: lambda.DockerImageCode.fromImageAsset(
        path.join(__dirname, '../../backlog-mcp-server'),
      ),
      memorySize: 1024,
      timeout: cdk.Duration.seconds(30),
      architecture: lambda.Architecture.ARM_64,
      environment: {
        BACKLOG_DOMAIN: backlogDomain,
      },
    });

    // Lambda に SSM SecureString の読み取り権限を付与
    backlogApiKeyParam.grantRead(backlogMcpFn);

    // API Gateway アクセスログ用 CloudWatch Logs グループ
    const accessLogGroup = new logs.LogGroup(this, 'BacklogMcpApiAccessLogs', {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // REST API Gateway
    const api = new apigateway.RestApi(this, 'BacklogMcpApi', {
      restApiName: 'Backlog MCP Server',
      description: 'API Gateway for Backlog MCP Server',
      apiKeySourceType: apigateway.ApiKeySourceType.HEADER,
      deployOptions: {
        accessLogDestination: new apigateway.LogGroupLogDestination(
          accessLogGroup,
        ),
        accessLogFormat: apigateway.AccessLogFormat.jsonWithStandardFields({
          caller: true,
          httpMethod: true,
          ip: true,
          protocol: true,
          requestTime: true,
          resourcePath: true,
          responseLength: true,
          status: true,
          user: true,
        }),
      },
    });

    // Lambda統合
    const integration = new apigateway.LambdaIntegration(backlogMcpFn);

    // /mcp エンドポイント (POST)
    const mcpResource = api.root.addResource('mcp');
    mcpResource.addMethod('POST', integration, { apiKeyRequired: true });

    // APIキー + 使用量プラン
    const apiKey = api.addApiKey('BacklogMcpApiKey', {
      apiKeyName: 'backlog-mcp-api-key',
    });

    const usagePlan = api.addUsagePlan('BacklogMcpUsagePlan', {
      name: 'backlog-mcp-usage-plan',
      throttle: { rateLimit: 10, burstLimit: 20 },
    });
    usagePlan.addApiStage({ stage: api.deploymentStage });
    usagePlan.addApiKey(apiKey);

    // 出力
    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: `${api.url}mcp`,
      description: 'MCP endpoint for DevOps Agent',
    });

    new cdk.CfnOutput(this, 'ApiKeyId', {
      value: apiKey.keyId,
      description:
        'API Key ID (値は aws apigateway get-api-key --api-key <ID> --include-value で確認)',
    });
  }
}
