# How the savings on the Dashboard are calculated

[← All guides](../README.md#guides)

The top of the Dashboard shows **Staff time saved**, **Estimated cost avoided** and **Invoices automated**. They are an estimate from two fixed assumptions, not a measurement. The Dashboard does not calculate an ROI: [section 4](#4-calculate-a-real-roi) shows how to do that yourself.

## 1. The formula

| On the screen | Calculation |
|---|---|
| **Invoices automated** | Number of your invoices in the app |
| **Staff time saved** | Invoices × **8 minutes** ÷ 60, in hours |
| **Estimated cost avoided** | Hours saved × **€25 per hour** |

So every invoice adds 8 minutes and **€3.33**.

| Invoices | Time shown | Cost shown |
|---:|---:|---:|
| 1 | 0 hrs | €3 |
| 10 | 1 hrs | €33 |
| 100 | 13 hrs | €333 |
| 1,000 | 133 hrs | €3,333 |

The screen rounds to whole hours and whole euros. That is why one invoice shows 0 hours but €3.

The two assumptions are:

- **8 minutes** to type one invoice into the ERP by hand
- **€25** for one hour of a clerk's work

They are starting values in the code, not measured in your company. Replace them with your own ([section 3](#3-use-your-own-numbers)).

## 2. What the number includes, and what it does not

**It is higher than the real saving**, because:

- **Every invoice counts, whatever its status:** also the ones that are queued, stopped, failed, or still waiting for review. The label says "automated", but the number is all invoices uploaded.
- **The clerk's remaining work is not subtracted:** checking, choosing products and approving.
- **The cost of running the system is not subtracted:** computer, electricity, support, setup.
- **An invoice uploaded twice counts twice.**

**It can also miss some savings:** fewer typing errors, no duplicate payments, faster closing of the month.

Other rules:

- It covers **all time**, not this month or year.
- It counts only the invoices of the **signed-in user**.
- **Deleting an invoice lowers it.**
- Invoices with many lines count the same as invoices with one line.
- The amount is always shown in euros.

**Automation Rate**, further down, is a different number: the share of invoice *lines* that got their product without a person. It does not affect the savings.

## 3. Use your own numbers

The assumptions are two lines in `client/src/components/DashboardWidgets.tsx`:

```ts
export const MINUTES_PER_MANUAL_INVOICE = 8;
export const COST_PER_HOUR = 25;
```

1. **Minutes:** time a clerk typing 20 ordinary invoices by hand, and take the average.
2. **Cost per hour:** yearly cost of the clerk, with employer contributions, divided by the hours worked in a year.
3. Change the two lines, then run `docker compose up -d --build app`.

For a more careful estimate, use the minutes *saved*: typing by hand minus checking in the app. With 8 minutes by hand and 2 minutes to check, enter 6.

A change applies to all invoices, also the old ones, because nothing is stored: the number is calculated each time the page opens.

## 4. Calculate a real ROI

| Step | Formula |
|---|---|
| **Saved per month** | Finished invoices × (minutes by hand − minutes to check) ÷ 60 × cost per hour |
| **Net per month** | Saved per month − running costs per month |
| **ROI, first year** | (Net per month × 12 − setup cost) ÷ setup cost × 100 |
| **Payback time** | Setup cost ÷ net per month, in months |

**Example.** All inputs here are invented, to show the calculation:

| Input | Value |
|---|---:|
| Finished invoices per month | 1,000 |
| Minutes by hand / to check | 8 / 2 |
| Cost per hour | €25 |
| Running costs per month | €300 |
| Setup cost, once | €10,000 |

- Saved per month: 1,000 × 6 ÷ 60 × 25 = **€2,500**
- Net per month: 2,500 − 300 = **€2,200**
- ROI, first year: (26,400 − 10,000) ÷ 10,000 = **164%**
- Payback time: 10,000 ÷ 2,200 = **about 4.5 months**

For the same month the Dashboard would add €3,333, a third more than the €2,500 above. Do not use the Dashboard number alone in a business case.

For **finished invoices**, use the **Completed** card on the Dashboard. It also covers all time, so note it on the first of each month and take the difference.

## 5. Where it is in the code

| Step | Function | File |
|---|---|---|
| The page asks for the numbers | `trpc.invoices.statistics` | `client/src/pages/Dashboard.tsx` |
| Counts the invoices, `COUNT(*)` for the user | `getInvoiceStatistics()` | `server/invoiceDb.ts` |
| Passes the total on as `totalProcessed` | `<SavingsHero>` | `client/src/pages/Dashboard.tsx` |
| Calculates and shows time and cost | `SavingsHero()` | `client/src/components/DashboardWidgets.tsx` |
