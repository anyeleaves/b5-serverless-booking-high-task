// Convenience runner for the Node-based verifier suite.
//   WORKSPACE_DIR=/path/to/workspace node verifier/run.mjs
// Defaults to ../workspace next to this directory. The browser E2E is separate.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspaceDir = path.resolve(process.env.WORKSPACE_DIR || path.join(here, '..', 'workspace'));
const files = ['api.test.mjs', 'handler.test.mjs', 'client.test.mjs'].map((file) =>
  path.join(here, file),
);
const result = spawnSync(process.execPath, ['--test', ...files], {
  stdio: 'inherit',
  env: { ...process.env, WORKSPACE_DIR: workspaceDir },
});
process.exit(result.status ?? 1);
