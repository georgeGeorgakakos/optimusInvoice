import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertUser, users } from "../drizzle/schema";
import { ENV } from './_core/env';
import { getDbBackend, getOptimusDbSqlConfig, isOptimusDbBackend } from "./optimusdb/config";

/**
 * Database access — backend chosen by DB_BACKEND:
 *
 *   mysql      (default) Drizzle → mysql2 → MySQL 8 at DATABASE_URL
 *   optimusdb            Drizzle → mysql-proxy → OptimusDB `sqldml` (SQLite on the node)
 *
 * Both return a Drizzle MySQL-dialect database object, so invoiceDb.ts and every
 * other caller is backend-agnostic. See server/optimusdb/ for the adapter.
 */

export { getDbBackend, isOptimusDbBackend };

type MySqlDb = ReturnType<typeof drizzle>;

let _db: MySqlDb | null = null;
let _optimusInit: Promise<MySqlDb | null> | null = null;

async function initOptimusDb(): Promise<MySqlDb | null> {
  try {
    const { createOptimusDrizzle } = await import("./optimusdb/drizzleOptimus");
    const { db } = await createOptimusDrizzle(getOptimusDbSqlConfig());
    // The proxy database exposes the same MySQL query-builder API as mysql2's.
    return db as unknown as MySqlDb;
  } catch (error) {
    console.warn("[Database] OptimusDB backend unavailable:", (error as Error).message);
    return null;
  }
}

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (_db) return _db;

  if (isOptimusDbBackend()) {
    // Share one in-flight initialisation; on failure allow the next call to retry
    // (OptimusDB may still be starting when the app boots).
    if (!_optimusInit) _optimusInit = initOptimusDb();
    const db = await _optimusInit;
    if (db) _db = db;
    else _optimusInit = null;
    return _db;
  }

  if (process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

/** Short description of the active backend, for logs and the health endpoint. */
export function describeDbBackend(): string {
  if (!isOptimusDbBackend()) return "mysql";
  const cfg = getOptimusDbSqlConfig();
  return `optimusdb (${cfg.url}/${cfg.context}, prefix "${cfg.tablePrefix}")`;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    // On OptimusDB this is translated to INSERT … ON CONFLICT(openId) DO UPDATE.
    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// TODO: add feature queries here as your schema grows.
