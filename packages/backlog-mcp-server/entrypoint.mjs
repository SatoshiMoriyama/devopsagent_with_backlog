import { spawn } from 'node:child_process';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

const ssm = new SSMClient({});
const { Parameter } = await ssm.send(
  new GetParameterCommand({
    Name: '/backlog-mcp/BACKLOG_API_KEY',
    WithDecryption: true,
  }),
);
process.env.BACKLOG_API_KEY = Parameter.Value;

const [, , ...args] = process.argv;
const child = spawn('node', ['/app/build/index.js', ...args], {
  stdio: 'inherit',
  env: process.env,
});
child.on('exit', (code) => process.exit(code ?? 0));
