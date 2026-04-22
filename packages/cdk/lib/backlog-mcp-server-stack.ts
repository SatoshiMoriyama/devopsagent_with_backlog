import * as path from 'node:path';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as cr from 'aws-cdk-lib/custom-resources';
import * as cdk from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

export class BacklogMcpServerStack extends cdk.Stack {
  /** DevOps Agent Stack から参照するための出力 */
  public readonly mcpEndpointUrl: string;
  public readonly apiKeyValue: string;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // SSMパラメータ参照
    const backlogDomain = ssm.StringParameter.valueForStringParameter(
      this,
      '/backlog-mcp/BACKLOG_DOMAIN',
    );
    const backlogApiKeyParam =
      ssm.StringParameter.fromSecureStringParameterAttributes(
        this,
        'BacklogApiKeyParam',
        { parameterName: '/backlog-mcp/BACKLOG_API_KEY' },
      );

    // Lambda関数 (公式MCPサーバー v0.11.0 + Web Adapter)
    const backlogMcpFn = new lambda.DockerImageFunction(
      this,
      'BacklogMcpServer',
      {
        code: lambda.DockerImageCode.fromImageAsset(
          path.join(__dirname, '../../backlog-mcp-server'),
        ),
        memorySize: 1024,
        timeout: cdk.Duration.seconds(30),
        architecture: lambda.Architecture.ARM_64,
        environment: {
          BACKLOG_DOMAIN: backlogDomain,
        },
      },
    );

    backlogApiKeyParam.grantRead(backlogMcpFn);

    // API Gateway アクセスログ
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

    const integration = new apigateway.LambdaIntegration(backlogMcpFn, {
      responseTransferMode: apigateway.ResponseTransferMode.STREAM,
    });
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

    // カスタムリソースでAPIキーの値を取得
    const getApiKeyValue = new cr.AwsCustomResource(this, 'GetApiKeyValue', {
      onCreate: {
        service: 'APIGateway',
        action: 'getApiKey',
        parameters: { apiKey: apiKey.keyId, includeValue: true },
        physicalResourceId: cr.PhysicalResourceId.of(apiKey.keyId),
      },
      onUpdate: {
        service: 'APIGateway',
        action: 'getApiKey',
        parameters: { apiKey: apiKey.keyId, includeValue: true },
        physicalResourceId: cr.PhysicalResourceId.of(apiKey.keyId),
      },
      policy: cr.AwsCustomResourcePolicy.fromStatements([
        new iam.PolicyStatement({
          actions: ['apigateway:GET'],
          resources: [
            `arn:aws:apigateway:${this.region}::/apikeys/${apiKey.keyId}`,
          ],
        }),
      ]),
    });

    // クロススタック参照用
    this.mcpEndpointUrl = `${api.url}mcp`;
    this.apiKeyValue = getApiKeyValue.getResponseField('value');

    new cdk.CfnOutput(this, 'McpEndpointUrl', {
      value: this.mcpEndpointUrl,
      description: 'MCP endpoint URL',
    });

    new cdk.CfnOutput(this, 'ApiKeyId', {
      value: apiKey.keyId,
      description: 'API Key ID',
    });
  }
}
