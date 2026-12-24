#!/usr/bin/env node
import { startMCPServer } from './services/mcp/MCPStartService.js';
import { EnvValueError } from './utils/environment/EnvironmentUtility.js';

startMCPServer(process.argv.slice(2)).catch((err) => {
  // A refused setting prints as one sentence with no stack trace: operators read it in the MCP
  // client's log, where a trace would bury it. Unexpected failures keep their trace.
  console.error(err instanceof EnvValueError ? err.message : err);
  process.exit(1);
});
