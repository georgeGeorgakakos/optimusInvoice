import { describe, expect, it } from "vitest";
import { guardSelect } from "./sqlClient";
import {
    aliasSelectList,
    buildCountSql,
    inlineParams,
    parseInsert,
    prefixTables,
    rewriteDialect,
    sqlLiteral,
    translate,
    type TranslateOptions,
} from "./sqlTranslator";

const TABLES = ["users", "invoices", "invoiceLineItems", "products", "productMappings", "suppliers"];

function opts(): TranslateOptions {
    let n = 100;
    return {
        tablePrefix: "oi_",
        tables: TABLES,
        autoIdTables: TABLES,
        upsertKeys: { users: "openId", products: "erpCode" },
        allocId: () => ++n,
    };
}

describe("rewriteDialect", () => {
    it("rewrites NOW(), DATE_SUB, DATE_FORMAT, GREATEST, FIELD and drops row locks", () => {
        const out = rewriteDialect(
            "SELECT DATE_FORMAT(`invoices`.`createdAt`, '%Y-%m-%d') FROM invoices " +
                "WHERE createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY) AND GREATEST(retryCount - 1, 0) = 0 " +
                "ORDER BY FIELD(`invoices`.`status`, 'processing','queued') LIMIT 1 FOR UPDATE SKIP LOCKED"
        );
        expect(out).toContain("strftime('%Y-%m-%d', `invoices`.`createdAt`)");
        expect(out).toContain("strftime('%Y-%m-%d %H:%M:%f','now','-30 days')");
        expect(out).toContain("MAX(retryCount - 1, 0)");
        expect(out).toContain("(CASE `invoices`.`status` WHEN 'processing' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END)");
        expect(out).not.toMatch(/FOR UPDATE/i);
        expect(out).not.toMatch(/NOW\(\)/);
    });

    it("never rewrites inside string literals", () => {
        expect(rewriteDialect("SELECT 'call NOW() later' AS x")).toBe("SELECT 'call NOW() later' AS x");
    });
});

describe("prefixTables", () => {
    it("prefixes backticked and bare table names, not columns", () => {
        const out = prefixTables(
            "SELECT li.invoiceId FROM invoiceLineItems li INNER JOIN invoices inv ON li.invoiceId = inv.id " +
                "WHERE invoiceLineItems.invoiceId = `invoices`.`id` AND x = 'invoices'",
            "oi_",
            TABLES
        );
        expect(out).toContain("FROM oi_invoiceLineItems li");
        expect(out).toContain("JOIN oi_invoices inv");
        expect(out).toContain("oi_invoiceLineItems.invoiceId = `oi_invoices`.`id`");
        expect(out).toContain("li.invoiceId");
        expect(out).toContain("'invoices'"); // literal untouched
    });
});

describe("sqlLiteral / inlineParams", () => {
    it("escapes hostile strings as hex so injection is impossible", () => {
        const lit = sqlLiteral("x'); DROP TABLE oi_invoices; --");
        expect(lit.startsWith("CAST(X'")).toBe(true);
        expect(lit).not.toContain("DROP");
    });
    it("hex-encodes strings that OptimusDB's sanitizeSQLQuery would mangle", () => {
        expect(sqlLiteral("Purchase Order Name")).toMatch(/^CAST\(X'/);
        expect(sqlLiteral("plain text 123")).toBe("'plain text 123'");
        expect(sqlLiteral("Τιμολόγιο Πώλησης")).toBe("'Τιμολόγιο Πώλησης'");
    });
    it("formats numbers, booleans, null, dates", () => {
        expect(inlineParams("a=? b=? c=? d=?", [1, true, null, 2.5])).toBe("a=1 b=1 c=NULL d=2.5");
        expect(sqlLiteral(new Date("2026-10-24T10:00:00.000Z"))).toBe("'2026-10-24 10:00:00.000'");
    });
    it("ignores ? inside literals and checks param counts", () => {
        expect(inlineParams("SELECT '?' , ?", [5])).toBe("SELECT '?' , 5");
        expect(() => inlineParams("SELECT ?", [])).toThrow();
        expect(() => inlineParams("SELECT 1", [1])).toThrow();
    });
});

describe("aliasSelectList", () => {
    it("aliases unnamed items and keeps explicit aliases", () => {
        const { sql, columns } = aliasSelectList(
            "select `invoices`.`id`, `suppliers`.`name`, COUNT(*) as `count`, (SELECT COUNT(*) FROM x WHERE a, b) from `invoices`"
        );
        expect(columns).toEqual(["__c0", "__c1", "count", "__c3"]);
        expect(sql).toContain('COUNT(*) AS "count"');
        expect(sql).toMatch(/ from `invoices`$/);
    });
});

describe("translate", () => {
    it("drops DEFAULT values and injects an allocated id", () => {
        const t = translate(
            "insert into `invoices` (`id`, `userId`, `status`, `extractedData`) values (default, ?, default, ?)",
            [7, '{"a":"b"}'],
            opts()
        );
        expect(t.kind).toBe("write");
        if (t.kind !== "write") return;
        expect(t.insertIds).toEqual([101]);
        expect(t.statements[0]).toMatch(/^INSERT INTO `oi_invoices` \(`id`, `userId`, `extractedData`\) VALUES \(101, 7, /);
    });

    it("translates ON DUPLICATE KEY UPDATE to ON CONFLICT", () => {
        const t = translate(
            "insert into `users` (`id`, `openId`, `name`) values (default, ?, ?) on duplicate key update `name` = ?",
            ["oid-1", "George", "George"],
            opts()
        );
        if (t.kind !== "write") throw new Error("expected write");
        expect(t.statements[0]).toContain("ON CONFLICT(`openId`) DO UPDATE SET `name` = 'George'");
    });

    it("treats runtime MySQL DDL as a no-op", () => {
        expect(translate("CREATE TABLE IF NOT EXISTS notifications (id INT AUTO_INCREMENT PRIMARY KEY)", [], opts()).kind).toBe("noop");
        expect(translate("ALTER TABLE products ADD COLUMN IF NOT EXISTS `unit` VARCHAR(32)", [], opts()).kind).toBe("noop");
    });

    it("parses raw multi-line INSERT", () => {
        const p = parseInsert("INSERT INTO products (erpCode, description)\n VALUES (?, ?)");
        expect(p?.table).toBe("products");
        expect(p?.columns).toEqual(["erpCode", "description"]);
    });
});

describe("buildCountSql / guardSelect", () => {
    it("derives a COUNT(*) with the same WHERE for UPDATE and DELETE", () => {
        expect(buildCountSql("update `oi_invoices` set `status` = 'queued' where `oi_invoices`.`id` = 5 AND status = 'queued'"))
            .toBe("SELECT COUNT(*) AS n FROM `oi_invoices` where `oi_invoices`.`id` = 5 AND status = 'queued'");
        expect(buildCountSql("DELETE FROM `oi_products`")).toBe("SELECT COUNT(*) AS n FROM `oi_products`");
        expect(buildCountSql("INSERT INTO x (a) VALUES (1)")).toBeNull();
        expect(buildCountSql("update t set note = 'a where b' where id = 1")).toBe("SELECT COUNT(*) AS n FROM t where id = 1");
    });
    it("wraps SELECTs so they always yield a local row", () => {
        const g = guardSelect("SELECT id FROM t ORDER BY id DESC LIMIT 2");
        expect(g.startsWith("SELECT r.* FROM (SELECT 1 AS __s) s LEFT JOIN")).toBe(true);
        expect(g).toContain("(SELECT id FROM t ORDER BY id DESC LIMIT 2) q");
    });
});
