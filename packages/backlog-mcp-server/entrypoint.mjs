import { spawn } from 'node:child_process';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

const ssm = new SSMClient({});
const { Parameter } = await ssm.send(
  new GetParameterCommand({
    Name: '/backlog-mcp/BACKLOG_API_KEY',
    WithDecryption: true,
  }),
);
const backlogApiKey = Parameter?.Value;

if (!backlogApiKey) {
  throw new Error(
    'SSM parameter "/backlog-mcp/BACKLOG_API_KEY" could not be loaded or had no value.',
  );
}

process.env.BACKLOG_API_KEY = backlogApiKey;

const [, , ...args] = process.argv;
const child = spawn('node', ['/app/build/index.js', ...args], {
  stdio: 'inherit',
  env: process.env,
});
child.on('exit', (code) => process.exit(code ?? 0));
