# Analytics

[← All guides](../README.md#guides)

The page **Analytics** answers nine questions about the approved invoices of all locations. This guide explains the method behind each answer, the research it comes from, and its limits.

* [Where the data comes from](#where-the-data-comes-from)
* [The nine questions](#the-nine-questions): [All locations](#1-all-locations) · [Changes](#2-why-did-the-spending-change) · [Suppliers](#3-who-buys-from-whom) · [Price by location](#4-one-product-several-prices) · [Own inflation](#5-your-own-inflation) · [Buy together](#6-what-should-we-order-together) · [Forecast](#7-what-comes-next) · [Unusual](#8-which-invoices-are-unusual) · [Work](#9-how-does-the-work-run)
* [Totals without a central server](#totals-without-a-central-server), with an experiment
* [Why the charts look like this](#why-the-charts-look-like-this)
* [Open research questions](#open-research-questions)
* [What to set up](#what-to-set-up) · [In the code](#in-the-code) · [References](#references)

The pictures show invented data.

## Overview

| Question | Method | Research |
|---|---|---|
| Why did the spending change? | Bennet's decomposition into price and quantity | [1] [2] |
| Who buys from whom? | Herfindahl-Hirschman index | [3] [4] |
| Who pays more for the same product? | Average price by location, weighted by quantity | [5] [6] |
| What is our own inflation? | Weighted time-product dummy index | [7] to [11] |
| What should we order together? | Orders close in time, with prices already paid | [12] [13] |
| What comes next? | Simple methods, tested on the past, with a conformal range | [14] to [19] |
| Which invoices are unusual? | Median and median absolute deviation, and rules | [20] to [23] |
| How does the work run? | Mergeable sketches of the times | [24] to [27] |
| All of them | Each location calculates from copies that may be a little old | [28] to [30] |

## Where the data comes from

```mermaid
flowchart LR
  A[Αθήνα<br/>own invoices] -->|approved invoices<br/>daily totals| D[(OptimusDB<br/>copies between nodes)]
  T[Θεσσαλονίκη] --> D
  P[Πάτρα] --> D
  D --> C[Every location calculates<br/>the page itself]
```

* Only **approved** invoices count, in euro and without VAT. Credit notes are subtracted. The page says how many invoices it left out, and why.
* An invoice that two locations approved counts **once**, at the location that comes first in the alphabet. So all locations get the same result from the same data.
* There is no central server. A location that is offline shows when its last invoice arrived. Data copied in this way is *eventually consistent*: without new writes all copies become equal, but nobody can say when [28].

## The nine questions

### 1. All locations

![All locations](figures/analytics_overview.png)

The last twelve months of each location. All small charts have the same scale, so their heights can be compared.

### 2. Why did the spending change?

![Changes](figures/analytics_changes.png)

For each product at each location, with price *p* and quantity *q* before (0) and after (1):

```
p1·q1 − p0·q0  =  (p1 − p0)·(q0 + q1)/2   +   (q1 − q0)·(p0 + p1)/2
                  price part                  quantity part
```

**Example.** 10 packs at 4 € become 14 packs at 5 €. The difference is 30 €. The price explains (5 − 4) · 12 = 12 €, the quantity (14 − 10) · 4,50 = 18 €.

**Why this one.** The simple way takes the old quantity for the price and the old price for the quantity. Then a rest remains that belongs to neither. Bennet's version has no rest. Diewert [1] describes how it goes back to the 1920s, and its use for comparing planned and real costs. Balk, Färe and Grosskopf [2] give its economic theory.

New products, products not bought again and costs without a line, such as postage, have their own columns.

**Limit.** A product without an ERP code is recognised by its supplier and code or description. If the supplier changes the text, it looks like one product that stopped and a new one.

### 3. Who buys from whom?

![Suppliers](figures/analytics_suppliers.png)

The Herfindahl-Hirschman index (HHI) is the sum of the squared parts of all suppliers [3] [4]. With parts of 60%, 20% and 20% it is 0,36 + 0,04 + 0,04 = 0,44. The page also shows 1 ÷ HHI = 2,3: the spending is as concentrated as with 2,3 suppliers of equal size.

**Limit.** The index was made for markets, not for purchasing. The limits that competition authorities use say nothing about your suppliers, so the page doesn't show any.

### 4. One product, several prices

![Price by location](figures/analytics_prices.png)

For each location: money ÷ quantity, after discounts. The possible saving is the difference from the lowest location, times the quantity.

**Why it is worth looking.** Bandiera, Prat and Valletti [5] studied standard goods bought by Italian public bodies. Some paid systematically more for equivalent goods, and most of the waste came from inefficiency and not from somebody's gain. Lotti and others [6] found that a central agency also lowered prices for offices that went on buying alone. So seeing the price of others can already help.

**Limits.** All locations need the **same ERP codes**. [Product matching](PRODUCT_MATCHING.md) helps with that. An old price can be low only because prices have risen since: choose a shorter period to check.

### 5. Your own inflation

![Own inflation](figures/analytics_index.png)

The official index follows an average household. This one follows only what you buy.

**The problem.** Companies don't buy every product every month. Comparing each month with the one before, and multiplying the results, gives a *chained* index. It can drift: Ivancic, Diewert and Fox [7] found very large errors in supermarket data, and proposed to compare all months at once. De Haan and van der Grient [8] tried this approach on seven Dutch product groups, with promising results.

**The method** is one of these *multilateral* indexes, the weighted time-product dummy [9] [10]:

```
ln(price of product i in month t)  =  aᵢ + dₜ        each weighted by its part of the money of month t
index of month t  =  100 · exp(dₜ − d₀)
```

A product may be missing in some months. Months that no product connects are not compared.

**A small test.** Two products cost 4 € each. In month 2 the first costs 2 € and much more is bought. Then all prices are as before.

| Month | 1 | 2 | 3 | 4 | Correct at the end |
|---|---:|---:|---:|---:|---:|
| Chained Törnqvist index | 100 | | | **86,8** | 100 |
| Index used here | 100 | | 96,5 | **100** | 100 |

**Limits.** Month 3 shows a weakness: the prices are the same as in month 1, but other quantities move the index a little. And von Auer and Weinand [11] show that such an index is biased when some products always react more strongly to the general price level than others. Treat small differences with care.

### 6. What should we order together?

![Buy together](figures/analytics_together.png)

The *joint replenishment problem* asks when to order several items together, so that ordering costs less. It has a long literature: Khouja and Goyal [12] review the work until 2005, Peng, Wang and Wang [13] from 2006 to 2022.

Those models need the cost of an order, the stock and the demand. Invoices don't contain them. So the app does something simpler:

1. It finds orders of the same product, from the same supplier, that several locations placed within some days.
2. It looks for the lowest price that this supplier **has already given** for an order larger than each single one and not larger than all together.
3. It never uses the price of a still larger order, because nobody promised it.

The rank correlation (Spearman) says whether larger orders really cost less. With fewer than five orders the page says nothing about it.

**Limit.** The known price can be up to a year old. Transport between locations is not considered.

### 7. What comes next?

![Forecast](figures/analytics_forecast.png)

**The method is chosen by your past.** Each finished month is hidden in turn and predicted only from the months before it (*rolling origin*, Tashman [14]). Four simple methods take part: the last month, the average of three months, exponential smoothing, and the same month a year ago. The one with the smallest average miss is used.

**Why simple methods.** In the M4 competition with 100.000 series [15], six methods of pure machine learning did worse than a combination of three simple ones. The best entries mixed statistics and machine learning, but they learned from thousands of series. A company has one short one. For single products that are bought now and then, special methods exist (Syntetos and Boylan [16]). The app forecasts only the total.

**The range** follows the idea of *conformal prediction* [17] [18]: it is as wide as needed for 80% of the misses so far, with a correction for a small number of them. No bell curve is assumed.

The guarantee in the theory needs months that are exchangeable, and months in a row are not. Barber and others [19] study this case. So the app tests itself and shows how many past months were inside the range. On 2.000 simulated series of 24 months each:

| Simulated spending | Months inside the range |
|---|---:|
| Steady | 84,5% |
| Growing 2% a month | 82,8% |
| A new shop opens in month 13 | 81,6% |

It is a little above 80% because of the correction. In the last case the misses come together, right after the opening.

**Limits.** Six finished months are needed. A single large purchase moves the forecast of the next months. The app doesn't know your plans.

### 8. Which invoices are unusual?

![Unusual](figures/analytics_unusual.png)

| Check | Rule |
|---|---|
| Amount | Far from what the same supplier usually sends, at all locations |
| Price | A product costs far more or less than usual |
| Same invoice twice | Same ΑΦΜ, number and date |
| Divided? | Several invoices of one supplier within 3 days, each between half of your limit and the limit, together above it |
| New supplier | The first invoice, and among the largest 5% |

**Far from usual** is measured with the modified z-score of Iglewicz and Hoaglin [20]:

```
M = 0,6745 · (x − median) ÷ MAD        MAD = median distance from the median, unusual when |M| > 3,5
```

Mean and standard deviation are moved by the very invoice they should find. Leys and others [21] explain this and recommend the median. Our additions: *x* is the logarithm of the amount, so half and double are equally far. The MAD is at least 0,1, so that a rent that changes by a few cents isn't reported. The amount must also be at least 1,5 times as high or as low, and the supplier needs four other invoices.

**Why not Benford's law?** It compares the first digits of many numbers with an expected pattern. Durtschi, Hillison and Pacini [22] describe where it helps auditors, and warn about accounts with few numbers. Cerasa [23] studies tests for very small samples. It judges a whole set of numbers, but a clerk needs to know **which** invoice and **why**.

Unusual doesn't mean wrong. The app gives the reason, a person decides, and **It's fine** is remembered.

### 9. How does the work run?

![Work](figures/analytics_work.png)

How invoices were read, how long that took, and the time from receiving to approving. It needs data that approved invoices don't contain. The next section explains how it is shared.

## Totals without a central server

**The question.** What is the middle approval time of all locations, if no location sends its single values? The average of the averages is wrong, and so is the median of the medians. Counts can be added, a median can't.

**The idea.** *Mergeable summaries* are small descriptions of data that can be combined without losing their accuracy. Agarwal and others [24] give the theory. The app uses **DDSketch** by Masson, Rim and Lee [25]:

* Each time falls into a bucket. The limits of the buckets grow by the factor γ = (1 + α) ÷ (1 − α). With α = 0,02 that is 4,1%.
* A sketch is the list of buckets with their counts. Two sketches are merged by adding the counts.
* Every quantile that is read from it is at most α = **2%** wrong, however many sketches were merged.

**What is shared.** One document for each location and day in the store `oi_work_totals`:

```json
{ "_id": "athens:2026-11-20", "siteName": "Αθήνα", "day": "2026-11-20", "count": 4,
  "ways": { "rules": 3, "text": 1, "vision": 0 }, "reading": { "28": 2, "31": 1, "118": 1 }, "approving": { "92": 3, "97": 1 } }
```

No name of a clerk, no supplier, no single invoice. A location with one clerk still describes that person's work, and a day with one invoice describes that invoice. **Tell the people concerned before you use this page.**

**Why it survives a bad connection.** Each document is written in full, and only by its own location. It doesn't matter how often it arrives. That is the simplest case of what Shapiro and others [26] call conflict-free replicated data. Kempe, Dobra and Gehrke [27] solve a similar task by *gossip*, where nodes exchange partial sums and come close to the result. OptimusDB already copies documents to every node, so here each node simply adds all of them.

**Federated analytics** is the general name for answering questions together while the raw data stays with its owners. The surveys [29] [30] mostly describe a server that coordinates. Here there is none.

### Experiment: how exact, and how much smaller?

`npx tsx scripts/totals-experiment.ts` simulates 22 working days and compares the totals with one short record for each invoice. The sequence is fixed, so you get the same table:

| Locations | Invoices a day, each | Invoices | Records | Totals | Smaller | Largest error |
|---:|---:|---:|---:|---:|---:|---:|
| 3 | 5 | 330 | 22 KB | 15 KB | 1,5× | 1,61% |
| 3 | 20 | 1.320 | 87 KB | 27 KB | 3,2× | 1,45% |
| 3 | 100 | 6.600 | 437 KB | 68 KB | 6,4× | 1,62% |
| 20 | 20 | 8.800 | 584 KB | 180 KB | 3,3× | 1,90% |
| 20 | 500 | 220.000 | 14.874 KB | 829 KB | 17,9× | 1,93% |

*Largest error* is the worst of the 10%, 50% and 90% values of both times. It always stays below the promised 2%.

**What this says.** With few invoices the totals save little. Their benefit is then privacy, not size. With many invoices they also save a lot, because a sketch grows with the number of different buckets and not with the number of invoices.

**What it doesn't say.** The data is simulated, and only the size of the documents is measured, not the traffic of OptimusDB.

## Why the charts look like this

Cleveland and McGill [31] tested how well people read values from charts. Positions on a common scale are read best, areas and colours worse. Heer and Bostock [32] repeated it with many more people. So:

* Prices, amounts and times are positions or lengths. Colour shows amounts only in the table of suppliers, where every field also has its number.
* Each location has a colour **and** a shape, so nothing depends on colour alone. They follow the alphabet and never change with the numbers.
* The two grey columns under **Changes** are cut when the steps would be too small to see. The page then says so.

## Open research questions

These are ideas for further work. We haven't searched the literature on each of them completely.

1. **How old may a copy be?** Bailis and others [28] calculate how likely a read is fresh. Can an analysis state how much its *result* could still change, and not only how old its data is?
2. **Totals instead of invoices.** Only the last question uses totals. Which of the other eight could do without sharing invoices, and with what error? Sums are easy, the price index and duplicates are not.
3. **Privacy that can be proven.** Small counts can reveal a single invoice. Adding noise protects them but costs accuracy, most of all at small locations.
4. **Measured on real nodes.** The experiment above is simulated. Traffic, delay and energy on real OptimusDB nodes are still to be measured.

## What to set up

| For | You need |
|---|---|
| Anything | Approved invoices |
| Comparing locations | `SITE_ID` at every location ([how to share](../README.md#26-sharing-approved-invoices-between-locations)), and version 21 everywhere for **Work** |
| Price by location, Buy together | The same ERP codes at every location |
| Own inflation | The same product in two months or more |
| Forecast | Six finished months, 18 for the season |
| Divided invoices | Your limit, in **Unusual** under *Second approval from €* |

With a single location, everything works except the comparison of locations.

## In the code

| What | File |
|---|---|
| All calculations, without a database | `shared/analytics.ts` |
| Loading, filters, decisions | `server/analyticsRouter.ts` |
| Daily totals: making, sending, checking | `server/workTotals.ts` |
| The page | `client/src/pages/Analytics.tsx`, `client/src/components/analytics/` |
| Tests | `server/analytics.test.ts`, `server/analyticsDb.test.ts` |
| Experiment | `scripts/totals-experiment.ts` |

## References

The same list for LaTeX: [`docs/analytics/references.bib`](analytics/references.bib)

**Spending and prices**

1. W. E. Diewert (2005). Index Number Theory Using Differences Rather Than Ratios. *American Journal of Economics and Sociology* 64(1), 311–360. [RePEc](https://ideas.repec.org/a/bla/ajecsc/v64y2005i1p311-360.html)
2. B. M. Balk, R. Färe, S. Grosskopf (2004). The theory of economic price and quantity indicators. *Economic Theory* 23, 149–164. [doi:10.1007/s00199-003-0364-5](https://doi.org/10.1007/s00199-003-0364-5)
3. The Herfindahl-Hirschman index (1993). *Federal Reserve Bulletin*, March. [FRB](https://fedinprint.org/item/fedgrb/15160)
4. US Department of Justice. Definition of Herfindahl-Hirschman Index. [PDF](https://www.justice.gov/atr/case-document/file/514721/dl)
5. O. Bandiera, A. Prat, T. Valletti (2009). Active and Passive Waste in Government Spending: Evidence from a Policy Experiment. *American Economic Review* 99(4), 1278–1308. [doi:10.1257/aer.99.4.1278](https://doi.org/10.1257/aer.99.4.1278)
6. C. Lotti, A. Muço, G. Spagnolo, T. Valletti (2024). Indirect Savings from Public Procurement Centralization. *American Economic Journal: Economic Policy* 16(3), 347–366. [doi:10.1257/pol.20220357](https://doi.org/10.1257/pol.20220357)

**Price index**

7. L. Ivancic, W. E. Diewert, K. J. Fox (2011). Scanner data, time aggregation and the construction of price indexes. *Journal of Econometrics* 161(1), 24–35. [RePEc](https://ideas.repec.org/a/eee/econom/v161y2011i1p24-35.html)
8. J. de Haan, H. A. van der Grient (2011). Eliminating chain drift in price indexes based on scanner data. *Journal of Econometrics* 161(1), 36–46. [doi:10.1016/j.jeconom.2010.09.004](https://doi.org/10.1016/j.jeconom.2010.09.004)
9. J. de Haan, R. Hendriks, M. Scholz (2021). Price Measurement Using Scanner Data: Time-Product Dummy Versus Time Dummy Hedonic Indexes. *Review of Income and Wealth* 67(2), 394–417. [doi:10.1111/roiw.12468](https://doi.org/10.1111/roiw.12468)
10. W. E. Diewert. The Chain Drift Problem and Multilateral Indexes. Chapter 7 of *Consumer Price Index Theory*, draft. [PDF](https://economics.ubc.ca/wp-content/uploads/sites/38/2021/04/pdf_paper_diewert-erwin_IMFCPIChapter7.pdf)
11. L. von Auer, S. Weinand (2026). Multilateral index approaches in the presence of product-specific price trends and data gaps. *Research Papers in Economics* 8/26, Universität Trier. [PDF](https://www.uni-trier.de/fileadmin/fb4/prof/VWL/EWF/Research_Papers/2026-08.pdf)

**Ordering together**

12. M. Khouja, S. Goyal (2008). A review of the joint replenishment problem literature: 1989–2005. *European Journal of Operational Research* 186(1), 1–16. [doi:10.1016/j.ejor.2007.03.007](https://doi.org/10.1016/j.ejor.2007.03.007)
13. L. Peng, L. Wang, S. Wang (2022). A review of the joint replenishment problem from 2006 to 2022. *Management System Engineering* 1, 9. [doi:10.1007/s44176-022-00010-3](https://doi.org/10.1007/s44176-022-00010-3)

**Forecast**

14. L. J. Tashman (2000). Out-of-sample tests of forecasting accuracy: an analysis and review. *International Journal of Forecasting* 16(4), 437–450. [RePEc](https://ideas.repec.org/a/eee/intfor/v16y2000i4p437-450.html)
15. S. Makridakis, E. Spiliotis, V. Assimakopoulos (2020). The M4 Competition: 100,000 time series and 61 forecasting methods. *International Journal of Forecasting* 36(1), 54–74. [doi:10.1016/j.ijforecast.2019.04.014](https://doi.org/10.1016/j.ijforecast.2019.04.014)
16. A. A. Syntetos, J. E. Boylan (2005). The accuracy of intermittent demand estimates. *International Journal of Forecasting* 21(2), 303–314. [doi:10.1016/j.ijforecast.2004.10.001](https://doi.org/10.1016/j.ijforecast.2004.10.001)
17. J. Lei, M. G'Sell, A. Rinaldo, R. J. Tibshirani, L. Wasserman (2018). Distribution-Free Predictive Inference for Regression. *Journal of the American Statistical Association* 113(523), 1094–1111. [doi:10.1080/01621459.2017.1307116](https://doi.org/10.1080/01621459.2017.1307116)
18. A. N. Angelopoulos, S. Bates (2021). A Gentle Introduction to Conformal Prediction and Distribution-Free Uncertainty Quantification. [arXiv:2107.07511](https://arxiv.org/abs/2107.07511)
19. R. F. Barber, E. J. Candès, A. Ramdas, R. J. Tibshirani (2022). Conformal prediction beyond exchangeability. [arXiv:2202.13415](https://arxiv.org/abs/2202.13415)

**Unusual invoices**

20. B. Iglewicz, D. C. Hoaglin (1993). *How to Detect and Handle Outliers*. ASQC Basic References in Quality Control 16. Formula in the [NIST handbook](https://www.itl.nist.gov/div898/handbook/eda/section3/eda35h.htm)
21. C. Leys, C. Ley, O. Klein, P. Bernard, L. Licata (2013). Detecting outliers: Do not use standard deviation around the mean, use absolute deviation around the median. *Journal of Experimental Social Psychology* 49(4), 764–766. [doi:10.1016/j.jesp.2013.03.013](https://doi.org/10.1016/j.jesp.2013.03.013)
22. C. Durtschi, W. Hillison, C. Pacini (2004). The effective use of Benford's Law to assist in detecting fraud in accounting data. *Journal of Forensic Accounting* 5(1), 17–34. [USF](https://digitalcommons.usf.edu/fac_publications/939/)
23. A. Cerasa (2022). Testing for Benford's Law in very small samples: Simulation study and a new test proposal. *PLOS ONE*. [doi:10.1371/journal.pone.0271969](https://doi.org/10.1371/journal.pone.0271969)

**Data at several locations**

24. P. K. Agarwal, G. Cormode, Z. Huang, J. M. Phillips, Z. Wei, K. Yi (2013). Mergeable summaries. *ACM Transactions on Database Systems* 38(4), 26. [Abstract](https://www.cs.ox.ac.uk/people/graham.cormode/pubs/html/AgarwalCormodeHuangPhillipsWeiYi13.html)
25. C. Masson, J. E. Rim, H. K. Lee (2019). DDSketch: A Fast and Fully-Mergeable Quantile Sketch with Relative-Error Guarantees. *PVLDB* 12(12), 2195–2205. [doi:10.14778/3352063.3352135](https://doi.org/10.14778/3352063.3352135)
26. M. Shapiro, N. Preguiça, C. Baquero, M. Zawirski (2011). Conflict-free Replicated Data Types. *SSS 2011*, 386–400. [doi:10.1007/978-3-642-24550-3_29](https://doi.org/10.1007/978-3-642-24550-3_29)
27. D. Kempe, A. Dobra, J. Gehrke (2003). Gossip-Based Computation of Aggregate Information. *FOCS 2003*, 482–491. [PDF](https://www.cs.cornell.edu/johannes/papers/2003/focs2003-gossip.pdf)
28. P. Bailis, S. Venkataraman, M. J. Franklin, J. M. Hellerstein, I. Stoica (2012). Probabilistically Bounded Staleness for Practical Partial Quorums. *PVLDB* 5(8), 776–787. [arXiv:1204.6082](https://arxiv.org/abs/1204.6082)
29. A. R. Elkordy, Y. H. Ezzeldin, S. Han, S. Sharma, C. He, S. Mehrotra, S. Avestimehr (2023). Federated Analytics: A survey. [arXiv:2302.01326](https://arxiv.org/abs/2302.01326)
30. Z. Wang, H. Ji, Y. Zhu, D. Wang, Z. Han (2024). A Survey on Federated Analytics: Taxonomy, Enabling Techniques, Applications and Open Issues. [arXiv:2404.12666](https://arxiv.org/abs/2404.12666)

**Charts**

31. W. S. Cleveland, R. McGill (1984). Graphical Perception: Theory, Experimentation, and Application to the Development of Graphical Methods. *Journal of the American Statistical Association* 79(387), 531–554. [doi:10.1080/01621459.1984.10478080](https://doi.org/10.1080/01621459.1984.10478080)
32. J. Heer, M. Bostock (2010). Crowdsourcing Graphical Perception: Using Mechanical Turk to Assess Visualization Design. *CHI 2010*, 203–212. [doi:10.1145/1753326.1753357](https://doi.org/10.1145/1753326.1753357)
