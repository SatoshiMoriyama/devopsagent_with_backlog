#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { BacklogMcpServerStack } from '../lib/backlog-mcp-server-stack';
import { DevOpsAgentStack } from '../lib/devops-agent-stack';
import { Ec2DemoStack } from '../lib/ec2-demo-stack';

const app = new cdk.App();

// Stack 1: Backlog MCP Server (Lambda + API Gateway)
const mcpServerStack = new BacklogMcpServerStack(app, 'BacklogMcpServerStack');

// Stack 2: DevOps Agent (Agent Space + MCP登録 + Association)
const devOpsAgentStack = new DevOpsAgentStack(app, 'DevOpsAgentStack', {
  mcpEndpointUrl: mcpServerStack.mcpEndpointUrl,
  apiKeyValue: mcpServerStack.apiKeyValue,
});
devOpsAgentStack.addDependency(mcpServerStack);

// Stack 3: EC2 Demo (VPC + NAT + EC2 for stress test)
new Ec2DemoStack(app, 'Ec2DemoStack');
