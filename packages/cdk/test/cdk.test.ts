import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { BacklogMcpServerStack } from '../lib/backlog-mcp-server-stack';

describe('BacklogMcpServerStack', () => {
  test('スナップショットテスト', () => {
    const app = new cdk.App();
    const stack = new BacklogMcpServerStack(app, 'TestStack');
    const template = Template.fromStack(stack);

    expect(template.toJSON()).toMatchSnapshot();
  });
});
