/** Vitest global setup for `pnpm test:optimusdb` — starts the mock OptimusDB node. */
import { startMockOptimusDb, type MockOptimusDb } from "./mockOptimusDbServer";

let mock: MockOptimusDb | undefined;

export async function setup() {
    mock = await startMockOptimusDb();
    process.env.DB_BACKEND = "optimusdb";
    process.env.OPTIMUSDB_URL = mock.url;
    process.env.OPTIMUSDB_CONTEXT = mock.context;
    process.env.OPTIMUSDB_TABLE_PREFIX = process.env.OPTIMUSDB_TABLE_PREFIX ?? "oi_";
    console.log(`[test:optimusdb] mock OptimusDB at ${mock.url}/${mock.context}`);
}

export async function teardown() {
    await mock?.close();
}
