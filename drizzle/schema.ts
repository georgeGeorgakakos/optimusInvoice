import { int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Suppliers table - stores supplier information from invoices
 */
export const suppliers = mysqlTable("suppliers", {
  id: int("id").autoincrement().primaryKey(),
  code: varchar("code", { length: 64 }).notNull().unique(),
  name: text("name").notNull(),
  taxId: varchar("taxId", { length: 64 }),
  address: text("address"),
  /** Days until payment that were agreed with the supplier. Null: not known. */
  paymentDays: int("paymentDays"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Supplier = typeof suppliers.$inferSelect;
export type InsertSupplier = typeof suppliers.$inferInsert;

/**
 * Products table - stores ERP product information
 */
export const products = mysqlTable("products", {
  id: int("id").autoincrement().primaryKey(),
  erpCode: varchar("erpCode", { length: 128 }).notNull().unique(),
  description: text("description"),
  price: varchar("price", { length: 32 }),
  category: varchar("category", { length: 128 }),
  unit: varchar("unit", { length: 32 }).default("ΤΕΜ"),
  vatRate: varchar("vatRate", { length: 16 }).default("24"),
  /** 1 = can be chosen for new invoices, 0 = kept for old ones only. */
  active: int("active").default(1),
  /** manual | import | default | invoice */
  source: varchar("source", { length: 32 }).default("manual"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Product = typeof products.$inferSelect;
export type InsertProduct = typeof products.$inferInsert;

/**
 * Invoices table - stores uploaded invoice information
 *
 * QUEUE EXTENSION (processing queue feature):
 *   The columns below the original set power the persistent processing queue.
 *   Instead of processing inline (blocking the HTTP request, lost on browser
 *   close), invoices are enqueued (status='queued') and a background worker
 *   picks them up. The new columns let the UI show live progress and let a
 *   returning user see where each invoice stands without re-starting anything.
 *
 *   status flow:  pending ──enqueue──▶ queued ──worker claims──▶ processing
 *                 ──▶ completed | review_needed | failed
 *   (pending is kept for backward-compat: freshly uploaded, not yet enqueued.)
 */
export const invoices = mysqlTable("invoices", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  supplierId: int("supplierId"),
  documentType: mysqlEnum("documentType", ["invoice", "credit_note", "cmr", "dispatch_note"]).default("invoice").notNull(),
  invoiceNumber: varchar("invoiceNumber", { length: 128 }),
  invoiceDate: timestamp("invoiceDate"),
  totalAmount: varchar("totalAmount", { length: 32 }),
  currency: varchar("currency", { length: 8 }).default("EUR"),
  pdfUrl: text("pdfUrl"),
  pdfFileKey: varchar("pdfFileKey", { length: 512 }),
  // 'queued' added to the enum so an invoice can sit in the queue waiting for the
  // worker, distinct from 'pending' (uploaded but not yet submitted to the queue)
  // and 'processing' (a worker is actively extracting it right now).
  status: mysqlEnum("status", ["pending", "queued", "processing", "completed", "failed", "review_needed"]).default("pending").notNull(),
  errorMessage: text("errorMessage"),
  extractedData: text("extractedData"), // JSON string of extracted invoice data
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  processedAt: timestamp("processedAt"),

  // ── Processing-queue columns ────────────────────────────────────────────
  // When the invoice entered the queue (status set to 'queued'). Used to order
  // the queue FIFO and to show "queued 5 min ago" in the UI.
  queuedAt: timestamp("queuedAt"),
  // When a worker claimed it and began extraction (status -> 'processing').
  // Used to compute elapsed processing time and detect stuck/orphaned jobs.
  startedAt: timestamp("startedAt"),
  // Human-readable progress string the worker updates as it goes, e.g.
  // "Downloading PDF", "OCR page 2/5", "Matching line items". The UI shows it
  // verbatim so the user sees live movement instead of a frozen spinner.
  progress: varchar("progress", { length: 256 }),
  // Which extraction engine actually ran (surya | qwen_vl_local | gemma_vl_local).
  // Recorded so the queue/detail UI can show what produced the result.
  engine: varchar("engine", { length: 64 }),
  // How many times this invoice has been (re)tried by the worker. Lets the
  // worker auto-retry transient failures up to a cap, and the UI show attempts.
  retryCount: int("retryCount").default(0).notNull(),
  // Groups invoices uploaded together as one batch (a UUID-ish string). The UI
  // shows per-batch progress ("Batch: 7/20 done"). Null for single uploads.
  batchId: varchar("batchId", { length: 64 }),
  // Lower number = higher priority for the worker claim order. Default 100.
  // Reserved for future "process this one first" UX; FIFO within same priority.
  priority: int("priority").default(100).notNull(),
  // ── Live processing timeline ───────────────────────────────────────────────
  // JSON array of structured pipeline steps the worker appends as it runs, e.g.
  //   [{ stage, engine, path, status, reasoning, at }]
  // Drives the ProcessingTimeline component on the Invoice Details page so the
  // user sees each stage, which engine ran, and WHY a route was chosen — live.
  // Distinct from `progress` (a single human-readable line); this is the full trace.
  processingSteps: text("processingSteps"),

  // ── Sharing with other locations (server/sharedInvoices.ts) ───────────────
  approvedAt: timestamp("approvedAt"),
  approvedBy: varchar("approvedBy", { length: 128 }),
  // Set once the invoice is in the replicated OptimusDB store. An approved
  // invoice without it is waiting, and the background sync tries again.
  sharedAt: timestamp("sharedAt"),
  shareError: text("shareError"),

  // ── Several invoices in one PDF (server/splitInvoices.ts) ─────────────────
  sourceFileKey: varchar("sourceFileKey", { length: 512 }), // the file as it was uploaded
  sourcePages: varchar("sourcePages", { length: 32 }),      // its pages, "1" or "2-3". Null: not looked at yet
  splitInfo: text("splitInfo"),                             // JSON SplitInfo

  // ── When it has to be paid (server/dueDates.ts) ───────────────────────────
  dueDate: varchar("dueDate", { length: 10 }),              // 2026-12-30, set by a person
  printedTerms: text("printedTerms"),                       // JSON { date, days, text } as printed. Null: not looked at yet
});

export type Invoice = typeof invoices.$inferSelect;
export type InsertInvoice = typeof invoices.$inferInsert;

/**
 * Invoice line items - stores individual products from invoices
 */
export const invoiceLineItems = mysqlTable("invoiceLineItems", {
  id: int("id").autoincrement().primaryKey(),
  invoiceId: int("invoiceId").notNull(),
  lineNumber: int("lineNumber"),
  supplierCode: varchar("supplierCode", { length: 128 }),
  erpCode: varchar("erpCode", { length: 128 }),
  description: text("description"),
  quantity: varchar("quantity", { length: 32 }),
  unit: varchar("unit", { length: 32 }),
  unitPrice: varchar("unitPrice", { length: 32 }),
  discount1: varchar("discount1", { length: 32 }),
  discount2: varchar("discount2", { length: 32 }),
  discount3: varchar("discount3", { length: 32 }),
  netAmount: varchar("netAmount", { length: 32 }),
  vatRate: varchar("vatRate", { length: 32 }),
  vatAmount: varchar("vatAmount", { length: 32 }),
  totalWithVat: varchar("totalWithVat", { length: 32 }),
  matchStatus: mysqlEnum("matchStatus", ["matched", "pending", "manual", "failed"]).default("pending").notNull(),
  matchConfidence: varchar("matchConfidence", { length: 8 }), // 0-100
  /** Why this product: known | rule | same_code | similar_code | description | choice */
  matchMethod: varchar("matchMethod", { length: 32 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type InvoiceLineItem = typeof invoiceLineItems.$inferSelect;
export type InsertInvoiceLineItem = typeof invoiceLineItems.$inferInsert;

/**
 * Product mappings - stores supplier code to ERP code mappings
 */
export const productMappings = mysqlTable("productMappings", {
  id: int("id").autoincrement().primaryKey(),
  supplierId: int("supplierId").notNull(),
  supplierCode: varchar("supplierCode", { length: 128 }).notNull(),
  erpCode: varchar("erpCode", { length: 128 }).notNull(),
  description: text("description"),
  price: varchar("price", { length: 32 }),
  confidence: varchar("confidence", { length: 8 }).default("100"), // 0-100
  /** manual = a person chose it, import = from a file. */
  source: varchar("source", { length: 32 }).default("manual"),
  usageCount: int("usageCount").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastUsed: timestamp("lastUsed"),
});

export type ProductMapping = typeof productMappings.$inferSelect;
export type InsertProductMapping = typeof productMappings.$inferInsert;

/**
 * Transformation rules - stores learned code transformation patterns
 */
export const transformationRules = mysqlTable("transformationRules", {
  id: int("id").autoincrement().primaryKey(),
  supplierId: int("supplierId").notNull(),
  ruleType: mysqlEnum("ruleType", [
    "prefix_addition",
    "suffix_addition",
    "prefix_removal",
    "suffix_removal",
    "separator_removal",
    "character_replacement",
    "regex_pattern"
  ]).notNull(),
  pattern: varchar("pattern", { length: 256 }).notNull(),
  confidence: varchar("confidence", { length: 8 }).default("0").notNull(), // 0-100
  usageCount: int("usageCount").default(0).notNull(),
  successCount: int("successCount").default(0).notNull(),
  examples: text("examples"), // JSON array of { from, to }
  /** active | off (switched off by a person) | deleted (never learned again) */
  status: varchar("status", { length: 16 }).default("active"),
  /** learned | manual */
  source: varchar("source", { length: 16 }).default("learned"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastUsed: timestamp("lastUsed"),
});

export type TransformationRule = typeof transformationRules.$inferSelect;
export type InsertTransformationRule = typeof transformationRules.$inferInsert;

/**
 * Configuration - stores Softone API and system settings
 */
export const configuration = mysqlTable("configuration", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  // ERP type selection
  erpType: varchar("erpType", { length: 32 }).default("softone"),
  // Softone fields
  softoneApiUrl: varchar("softoneApiUrl", { length: 512 }),
  softoneUsername: varchar("softoneUsername", { length: 128 }),
  softonePassword: text("softonePassword"), // Should be encrypted
  softoneClientId: varchar("softoneClientId", { length: 128 }),
  softoneAppId: varchar("softoneAppId", { length: 128 }),
  softoneCompany: varchar("softoneCompany", { length: 128 }),
  softoneBranch: varchar("softoneBranch", { length: 128 }),
  softoneModule: varchar("softoneModule", { length: 128 }),
  softoneRefId: varchar("softoneRefId", { length: 128 }),
  fiscalYear: varchar("fiscalYear", { length: 8 }).default("2026"),
  connectionTested: int("connectionTested").default(0).notNull(), // boolean
  lastTestedAt: timestamp("lastTestedAt"),
  // Extensible JSON settings for ERP connectors, extraction, ML, notifications
  settingsJson: text("settingsJson"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Configuration = typeof configuration.$inferSelect;
export type InsertConfiguration = typeof configuration.$inferInsert;

/**
 * Notifications — bell notifications for review, approvals, errors
 */
export const notifications = mysqlTable("notifications", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  type: varchar("type", { length: 50 }).notNull(), // review_needed, approval_requested, approval_granted, approval_rejected, processing_complete, processing_failed
  title: varchar("title", { length: 256 }).notNull(),
  message: text("message"),
  invoiceId: int("invoiceId"),
  read: int("read").default(0).notNull(), // boolean
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Notification = typeof notifications.$inferSelect;

/**
 * Approvals — multi-step approval chain for invoices
 */
export const approvals = mysqlTable("approvals", {
  id: int("id").primaryKey().autoincrement(),
  invoiceId: int("invoiceId").notNull(),
  step: int("step").default(1).notNull(), // 1=review, 2=approve, 3=final
  status: mysqlEnum("status", ["pending", "approved", "rejected"]).default("pending").notNull(),
  requestedById: int("requestedById").notNull(),
  assignedToId: int("assignedToId"), // null = any user can act
  comment: text("comment"),
  decidedAt: timestamp("decidedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Approval = typeof approvals.$inferSelect;

/**
 * Supplier layout templates (Template Studio) - where each column of a
 * supplier's invoice is printed, confirmed by a clerk on several invoices.
 */
export const supplierTemplates = mysqlTable("supplierTemplates", {
  id: int("id").autoincrement().primaryKey(),
  supplierVat: varchar("supplierVat", { length: 16 }).notNull().unique(), // ΑΦΜ without EL, or EU VAT with prefix
  supplierName: text("supplierName"),
  layoutJson: text("layoutJson").notNull(), // { segments: [{label,x0,x1}], top, headings }
  confirmedInvoiceIds: text("confirmedInvoiceIds"), // JSON array of invoice ids
  status: mysqlEnum("status", ["learning", "active", "paused"]).default("learning").notNull(),
  version: int("version").default(1).notNull(), // +1 when the layout changes
  usageCount: int("usageCount").default(0).notNull(),
  successCount: int("successCount").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastUsed: timestamp("lastUsed"),
});

export type SupplierTemplate = typeof supplierTemplates.$inferSelect;
export type InsertSupplierTemplate = typeof supplierTemplates.$inferInsert;

/**
 * What people taught the app about how invoices are printed (reading_knowledge.py):
 * date and number formats, labels, headings, and texts that identify a supplier.
 */
export const readingKnowledge = mysqlTable("readingKnowledge", {
  id: int("id").autoincrement().primaryKey(),
  kind: varchar("kind", { length: 16 }).notNull(), // date | money | supplier | word | heading
  entryKey: varchar("entryKey", { length: 128 }).notNull(), // the same key and value = the same knowledge
  valueJson: text("valueJson").notNull(),
  says: text("says"), // one sentence for people
  suppliers: text("usedForSuppliers"), // JSON [{ vat, name }]: confirmed for these
  forAll: int("forAll").default(0).notNull(), // 1 = used for every supplier
  status: mysqlEnum("status", ["active", "off"]).default("active").notNull(),
  source: varchar("source", { length: 160 }).default("person").notNull(), // person | model | the name of another location
  usageCount: int("usageCount").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastUsed: timestamp("lastUsed"),
});

/** Invoices that a person checked value by value: the base of the measured accuracy (server/accuracyDb.ts). */
export const accuracyChecks = mysqlTable("accuracyChecks", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  invoiceId: int("invoiceId").notNull(),
  sampled: int("sampled").default(0).notNull(), // 1 = the invoice was chosen by lot
  reader: varchar("reader", { length: 40 }).notNull(), // supplier_template | auto_layout | text | vision | ocr | e_invoice
  missingLines: int("missingLines").default(0).notNull(), // lines on the page that were not read
  fieldsJson: text("fieldsJson").notNull(), // JSON [{ key, kind, group, p, ok }]
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** One run of the Test bench: the same checked invoices, read by every chosen engine (server/benchDb.ts). */
export const benchRuns = mysqlTable("benchRuns", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  state: varchar("state", { length: 16 }).default("waiting").notNull(), // waiting | running | paused | done | stopped
  enginesJson: text("enginesJson").notNull(),   // JSON [engine id]
  truthJson: text("truthJson").notNull(),       // JSON { invoice id: Truth }, as it was when the run was created
  rounds: int("rounds").default(1).notNull(),
  startsAt: timestamp("startsAt").defaultNow().notNull(),
  machineJson: text("machineJson"),             // JSON { cpu, cores, memoryGb, system }
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  finishedAt: timestamp("finishedAt"),
});

export const benchReadings = mysqlTable("benchReadings", {
  id: int("id").autoincrement().primaryKey(),
  runId: int("runId").notNull(),
  invoiceId: int("invoiceId").notNull(),
  engine: varchar("engine", { length: 40 }).notNull(),
  round: int("round").notNull(),                // 0 = the first reading of an engine, which is not counted
  seconds: varchar("seconds", { length: 16 }).notNull(),
  available: int("available").default(1).notNull(), // 0 = another engine or nobody answered
  answerJson: text("answerJson"),               // JSON { values, lines }. Null: no answer
  problem: text("problem"),
  memoryMb: int("memoryMb"),                    // highest use of the whole PC during the reading
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** The meaning of each different line description, as numbers (server/searchIndex.ts). OptimusDB compares them with sqlite-vec. */
export const searchVectors = mysqlTable("searchVectors", {
  id: varchar("id", { length: 64 }).primaryKey(), // hash of the model and the text
  /** 1 = a line of an invoice has this text, 2 = a product of the ERP list, 3 = both. */
  usedFor: int("usedFor").default(1).notNull(),
  model: varchar("model", { length: 80 }).notNull(), // vectors of different models can't be compared
  content: text("content").notNull(),
  vector: text("vector").notNull(),             // written as a BLOB: one signed byte per number
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** A payment that a person entered. The ledger, the balances and the date for the withheld tax follow from it. */
export const payments = mysqlTable("payments", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  invoiceId: int("invoiceId").notNull(),
  paidOn: varchar("paidOn", { length: 10 }).notNull(),      // 2026-12-10
  cents: int("cents").notNull(),
  how: varchar("how", { length: 8 }).default("bank").notNull(), // bank | cash
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** What a person decided about an item of a supplier: the kind of expense, and the group for the carbon estimate. */
export const itemChoices = mysqlTable("itemChoices", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  supplierKey: varchar("supplierKey", { length: 80 }).notNull(), // VAT number, or the name without accents
  itemKey: varchar("itemKey", { length: 255 }).notNull(),   // the description without accents, or the code
  itemText: text("itemText"),
  expense: varchar("expense", { length: 24 }),              // KindId of shared/kinds.ts
  carbon: varchar("carbon", { length: 24 }),                // GroupId of shared/carbon.ts, or "none"
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Settings of the ledger, the carbon estimate and the payment pages, and the last statement of each supplier. */
export const bookSettings = mysqlTable("bookSettings", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  topic: varchar("topic", { length: 120 }).notNull(),
  valueJson: text("valueJson").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type BenchRun = typeof benchRuns.$inferSelect;
export type BenchReading = typeof benchReadings.$inferSelect;

export type ReadingKnowledge = typeof readingKnowledge.$inferSelect;
