/**
 * Runs the server test-suite against the OptimusDB backend using the in-process
 * mock OptimusDB (real SQLite behind OptimusDB's `sqldml` HTTP contract).
 *
 *   pnpm test:optimusdb
 *
 * To run against a REAL OptimusDB node instead, skip this config and set:
 *   DB_BACKEND=optimusdb OPTIMUSDB_URL=http://localhost:8089 OPTIMUSDB_TABLE_PREFIX=oi_test_ pnpm test
 */
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config";

export default mergeConfig(
    base,
    defineConfig({
        test: {
            globalSetup: ["./server/optimusdb/vitest.globalSetup.ts"],
            // One mock node per run; keep files sequential so they share it safely.
            fileParallelism: false,
        },
    })
);
