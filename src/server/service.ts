import { SERVER_PORT, TAILSCALE_PORT } from "#shared/constants"

import { DEFAULT_MAX_CORES, SERVICE_RESTART_SEC } from "../constants.ts"
import type { PathsShape } from "../paths.ts"
import { runServer } from "./server.ts"

export const makeOptService = (paths: PathsShape) =>
  ({
    name: "opt",
    description: "opt server: runs solve jobs and serves the jobs UI on the tailnet",
    run: runServer({ port: SERVER_PORT, dbPath: paths.defaultDbPath, maxCores: DEFAULT_MAX_CORES }),
    // The user manager does not see this shell's PATH, which finds tailscale.
    environment: { PATH: paths.shellPath, OPT_PATH: paths.optDataDir },
    restart: "on-failure",
    restartSec: SERVICE_RESTART_SEC,
    startAtLogin: true,
    port: SERVER_PORT,
    tailscalePort: TAILSCALE_PORT,
    extra: { service: { WorkingDirectory: paths.repositoryDir } },
  }) as const
