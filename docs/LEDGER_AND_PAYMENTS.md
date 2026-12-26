# Ledger, payments and tax

[← All guides](../README.md#guides)

When you approve an invoice, its amounts appear in the ledger, in the supplier's account, in the list of what to pay and in the tax overview. No AI model calculates anything here.

> This prepares the work of your accountant. It is not the official books, and nothing is sent to AADE or to a bank.

* [Start in five steps](#start-in-five-steps)
* [Ledger](#ledger)
* [Supplier accounts and statements](#supplier-accounts-and-statements)
* [Payments and due dates](#payments-and-due-dates)
* [Invoices that didn't arrive](#invoices-that-didnt-arrive)
* [VAT and withheld tax](#vat-and-withheld-tax)
* [myDATA categories](#mydata-categories)
* [Where the data is](#where-the-data-is)
* [Limits](#limits)

## Start in five steps

1. **Payments:** mark your old invoices as paid. Choose them, press **Mark as paid** and enter the date. Otherwise everything that you approved so far looks unpaid.
2. **Ledger → myDATA categories:** check the suggestions, then **Confirm all**.
3. Let your accountant look at **Codes and accounts for each kind of expense** at the end of that page.
4. **Ledger → Supplier accounts:** enter the agreed days for suppliers that don't print a due date.
5. From now on, enter each payment. The date for the withheld tax follows from it.

## Ledger

![The ledger](figures/ledger.png)

```mermaid
flowchart LR
  I["Approved invoices"] --> L["Ledger"]
  C["Kind of each expense"] --> L
  P["Payments that you enter"] --> L
  L --> S["Supplier accounts"] & T["VAT"] & X["Excel"]
```

| Event | Debit | Credit |
|---|---|---|
| Invoice | The cost, on the account of its kind. 54.02.02 ΦΠΑ εισροών | 50.01 Προμηθευτές. 54.03.02 withheld tax |
| Credit note | The same, with the sides changed | |
| Payment | 50.01 Προμηθευτές | 38.02 bank or 38.01 cash |

* **Debit and credit are always equal**, because the ledger is calculated from these three sources each time and is not typed.
* A changed category also changes **earlier** months. Save an Excel file when a month is finished.
* An invoice is left out when its amounts contradict each other, the date is missing or it isn't in euro. The page lists these invoices with the reason.
* **Not confirmed** means that nobody checked the account of a line yet. Lines without any suggestion are on 64.12 Λοιπά έξοδα.

The accounts are those of Law 4308/2014 (Greek Accounting Standards), annex Γ.

## Supplier accounts and statements

Choose a supplier to see its invoices, payments and balance. With **Read their statement** the app compares the statement (καρτέλα) that the supplier sent.

![A statement with one invoice that is missing here](figures/supplier_statement.png)

| Result | Meaning |
|---|---|
| Only on their statement | An invoice never arrived, or a payment isn't entered |
| Only here | They forgot a document |
| Another amount | Both amounts are shown. Withheld tax that they didn't take off is recognised |
| Not approved yet | It is here, but waits for approval |
| From before … | The part of the difference that is older than the statement |

* **Files:** PDF with text, Excel (.xlsx) or CSV. The table needs the headings Ημερομηνία, Χρέωση and Πίστωση, or Date, Debit and Credit. A scan can't be read.
* Documents are matched by their number and amount, payments by amount and date (up to 10 days apart).

## Payments and due dates

![What to pay, and when](figures/payments.png)

The due date comes from the first of these that exists:

1. The date that **you** entered. Click a date to change it.
2. The date **printed** on the invoice: "Πληρωτέο έως", "Ημ. λήξης", "Due date"
3. The printed **terms**: "Πίστωση 30 ημερών", "Net 30"
4. The **agreed days** of the supplier
5. The supplier's **usual** days, when at least three invoices show them

* The app looks at each invoice once, in the background, also at your old ones. It takes a moment for each and needs no model.
* The best-before date in a product table is not taken for a due date.
* You can enter a part of the amount. **Remove** takes a payment back.
* The Excel file has the IBAN that is printed on the invoice. Check a new IBAN by phone, because a changed account is a common sign of fraud.

## Invoices that didn't arrive

A supplier is **regular** after four invoices with the same distance, for example one each month or every two months. The app then shows:

* months without an invoice, and whether it arrived at another location
* invoices that are expected soon, with the usual day plus some days to spare
* suppliers that sent nothing for three periods: *Did the contract end?*

**Not expected** hides a month. Suppliers that send several invoices a month have no rhythm, so compare their statement.

## VAT and withheld tax

* **VAT to deduct**, for each month of the invoice date. VAT that can't be deducted is part of the cost.
* **Withheld tax**, with the date for the declaration: the end of the second month after the payment, as [AADE writes](https://www.aade.gr/menoy/hristikoi-odigoi/enarxi-epiheirimatikis-drastiriotitas/ypoboli-diloseon-parakratoymenon-foron). Extensions are not included.
* A payment in two parts gives two dates, each with its share.
* If other invoices of a supplier have withheld tax and one doesn't, the app asks about it.

## myDATA categories

One choice, the **kind of expense**, gives three codes:

| Kind | myDATA | E3 | Account |
|---|---|---|---|
| Goods for resale | category2_1 | E3_102_001 | 20.02 |
| Services and fees | category2_3 | E3_585_009 | 64.01 |
| Telephone and internet | category2_4 | E3_585_013 | 64.04 |
| Rent | category2_4 | E3_585_014 | 64.05 |
| Hospitality, VAT not deducted | category2_5 | E3_585_005 | 64.12 |

There are 19 kinds. The codes come from the [myDATA API v2.0.1](https://www.aade.gr/sites/default/files/2026-01/myDATA%20API%20Documentation%20v2.0.1_preofficial_erp.pdf) of AADE, 8.10 and 8.11. **Which codes belong together is our starting point, not tax advice.** Your accountant can change each one.

A suggestion comes from the first that fits: your earlier choice for this item, clear words ("internet", "ενοίκιο"), the supplier's other items, withheld tax, your product list, an item with a similar meaning. It counts as confirmed only after you press the tick.

## Where the data is

| Data | Table in OptimusDB |
|---|---|
| Payments | `oi_payments` |
| Kind of each item, group for the carbon estimate | `oi_itemChoices` |
| Codes of your accountant, last statements, declarations | `oi_bookSettings` |
| Due date: yours, and as printed | `oi_invoices.dueDate`, `printedTerms` |
| Agreed days | `oi_suppliers.paymentDays` |

These tables stay at their location. The ledger itself is not stored.

| File | Task |
|---|---|
| `shared/books.ts` | All calculations, in whole cents |
| `shared/kinds.ts` | Kinds, codes and accounts |
| `server/booksDb.ts`, `server/booksRouter.ts` | Loading, saving, API (`books.*`) |
| `server/dueDates.ts`, `payment_terms.py` | Due dates and statements in PDFs |

## Limits

* Only purchases. Sales, salaries and bank costs are not in the ledger.
* Foreign currencies are left out, because the exchange rate is missing.
* VAT is shown by month, not as a finished declaration. Special cases such as purchases from other EU countries (reverse charge) are not calculated.
* The due date of a scan is not read.
* Deleting an invoice also deletes its payments.
* The statement reader was tested with PDFs that we made ourselves. If the table of a real one is not found, use Excel or CSV and send us an example.
