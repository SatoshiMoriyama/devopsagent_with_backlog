import * as devopsagent from 'aws-cdk-lib/aws-devopsagent';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cdk from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

interface DevOpsAgentStackProps extends cdk.StackProps {
  /** BacklogMcpServerStack から渡される MCP エンドポイント URL */
  mcpEndpointUrl: string;
  /** BacklogMcpServerStack から渡される API Gateway APIキーの値 */
  apiKeyValue: string;
}

export class DevOpsAgentStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: DevOpsAgentStackProps) {
    super(scope, id, props);

    // Agent Space
    const agentSpace = new devopsagent.CfnAgentSpace(this, 'AgentSpace', {
      name: 'backlog-agent-space',
      description: 'Backlog連携用のAgent Space',
    });

    // Agent用IAMロール
    const agentRole = new iam.Role(this, 'DevOpsAgentRole', {
      assumedBy: new iam.ServicePrincipal('aidevops.amazonaws.com', {
        conditions: {
          StringEquals: {
            'aws:SourceAccount': this.account,
          },
          ArnLike: {
            'aws:SourceArn': agentSpace.attrArn,
          },
        },
      }),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('AIDevOpsAgentAccessPolicy'),
      ],
    });

    // Resource Explorer SLR作成用インラインポリシー
    agentRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['iam:CreateServiceLinkedRole'],
        resources: ['arn:aws:iam::*:role/aws-service-role/resource-explorer-2.amazonaws.com/*'],
        conditions: {
          StringEquals: {
            'iam:AWSServiceName': 'resource-explorer-2.amazonaws.com',
          },
        },
      }),
    );

    // Operator App用IAMロール（Agent Space ARNへの条件は循環依存になるためアカウントレベルで制限）
    const operatorAppRole = new iam.Role(this, 'OperatorAppRole', {
      assumedBy: new iam.ServicePrincipal('aidevops.amazonaws.com', {
        conditions: {
          StringEquals: {
            'aws:SourceAccount': this.account,
          },
        },
      }),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'AIDevOpsOperatorAppAccessPolicy',
        ),
      ],
    });

    // aidevops サービスがセッションタグを付与できるようにする
    operatorAppRole.assumeRolePolicy?.addStatements(
      new iam.PolicyStatement({
        actions: ['sts:TagSession'],
        principals: [new iam.ServicePrincipal('aidevops.amazonaws.com')],
      }),
    );

    // Agent Space に Operator App (IAM認証) を設定
    agentSpace.operatorApp = {
      iam: {
        operatorAppRoleArn: operatorAppRole.roleArn,
      },
    };

    // AWS Association (監視対象アカウント)
    new devopsagent.CfnAssociation(this, 'AwsAssociation', {
      agentSpaceId: agentSpace.attrAgentSpaceId,
      serviceId: 'aws',
      configuration: {
        aws: {
          accountId: this.account,
          accountType: 'monitor',
          assumableRoleArn: agentRole.roleArn,
        },
      },
    });

    // MCP Server 登録
    const mcpService = new devopsagent.CfnService(
      this,
      'BacklogMcpService',
      {
        serviceType: 'mcpserver',
        serviceDetails: {
          mcpServer: {
            name: 'backlog-mcp',
            endpoint: props.mcpEndpointUrl,
            description:
              'Backlog MCP Server for project/issue/wiki access',
            authorizationConfig: {
              apiKey: {
                apiKeyName: 'backlog-mcp-key',
                apiKeyHeader: 'x-api-key',
                apiKeyValue: props.apiKeyValue,
              },
            },
          },
        },
      },
    );

    // MCP Server を Agent Space に紐づけ（読み取り専用ツールのみ）
    new devopsagent.CfnAssociation(this, 'McpAssociation', {
      agentSpaceId: agentSpace.attrAgentSpaceId,
      serviceId: mcpService.attrServiceId,
      configuration: {
        mcpServer: {
          name: 'backlog-mcp',
          endpoint: props.mcpEndpointUrl,
          tools: [
            'get_project_list',
            'get_project',
            'get_issues',
            'get_issue',
            'count_issues',
            'get_issue_comments',
            'get_priorities',
            'get_categories',
            'get_issue_types',
            'get_resolutions',
            'get_wiki_pages',
            'get_wikis_count',
            'get_wiki',
          ],
        },
      },
    });

    // 出力
    new cdk.CfnOutput(this, 'AgentSpaceId', {
      value: agentSpace.attrAgentSpaceId,
      description: 'DevOps Agent Space ID',
    });

    new cdk.CfnOutput(this, 'AgentSpaceArn', {
      value: agentSpace.attrArn,
      description: 'DevOps Agent Space ARN',
    });
  }
}
