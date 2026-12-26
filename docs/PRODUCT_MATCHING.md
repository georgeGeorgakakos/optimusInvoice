# Product matching by meaning

[← All guides](../README.md#guides)

A supplier writes "Copy paper A4 80gr white". Your ERP has "Χαρτί Α4 80gr λευκό". The app now finds that they are the same product.

![Suggestions by meaning, with the sizes that fit](figures/match_meaning.png)

*The picture was made with a stand-in for the model. Its percentages mean nothing.*

* [What is asked first](#what-is-asked-first)
* [Why the sizes are checked](#why-the-sizes-are-checked)
* [Other locations](#other-locations)
* [Compare prices](#compare-prices)
* [How well does it work?](#how-well-does-it-work)
* [Where the data is](#where-the-data-is)
* [Limits](#limits)
* [The research behind it](#the-research-behind-it)

## What is asked first

| Order | Question | Accepted without a person? |
|---|---|---|
| 1 | Did you choose a product for this supplier code before? | Yes |
| 2 | Does a learned rule give one of our codes? | Yes, from your limit |
| 3 | Is it our own code? | Yes, from your limit |
| 4 | Is the code or the description similar? | Only if you lower the limit |
| 5 | Did **another location** choose a product for the same item of the same supplier? | **Never** |
| 6 | Does another product have the **same meaning**? | **Never** |

For number 6, the app compares the line with two things:

* the descriptions of **your products**
* the descriptions that **somebody matched before**, also of other suppliers. If you matched "Φωτοτυπικό χαρτί Α4" once, a similar line of a new supplier leads to the same product.

You see the suggestions in the invoice under **Match**, and in **ERP Products → Waiting lines**. Switch it off under **Matching settings**.

## Why the sizes are checked

To a language model, "paper A3" and "paper A4" mean almost the same. So the meaning only finds the candidates, and fixed rules compare what is printed:

| Read | Examples | Equal |
|---|---|---|
| Paper size | A4, Α4 | Greek and Latin letters |
| Weight and volume | 80gr, 1 kg, 5L, 5 λίτρα | 1 kg = 1000 γρ. |
| Power and voltage | 9,5W, 230V | |
| Length and size | 1,5 m, 80x110 | 1,5 m = 150 cm |
| Pieces, storage | 10 τεμ., 256GB | |
| Other numbers | HP **305** | 304 is another one |

* **Green**: it fits, or the price is as usual.
* **Orange**: it differs. The suggestion loses a quarter of its percentage for each size that differs.
* A size that one text leaves out proves nothing, so nothing is shown.

## Other locations

With [sharing](../README.md#26-sharing-approved-invoices-between-locations) on, approved invoices already carry the ERP codes of their lines. So the app can say *"Πάτρα chose it 3 times"*. Nothing more is sent than before. It works when all locations use the same ERP codes.

## Compare prices

**ERP Products → Compare prices** shows products that you buy from more than one supplier.

![The same product at two suppliers](figures/compare_prices.png)

* The price is the latest one of each supplier: line amount ÷ quantity, after discounts, without VAT.
* The saving is (your price − lowest price) × quantity of the last 12 months.
* A price for one piece is never compared with a price for one kilo.
* Only lines with a product count. **Other lines with a similar meaning** shows lines that may belong to it, but have no code yet.

## How well does it work?

**ERP Products → How well it works → Measure.** The app hides one of your choices, looks for its product again, and compares the answer with yours. It repeats this for up to 200 choices, in three ways:

| Way | Uses |
|---|---|
| Words, codes and learned rules | As in version 19 |
| Also by meaning | + the embeddings |
| Also with the other locations | + what others chose |

You get two numbers for each way: right in **first place**, and **among the first three**. The CSV file is ready for a table in a paper. The first two rows show what the embeddings add. The last two show what the decentralised network adds.

Fewer than about 100 choices give no reliable percentage.

## Where the data is

| Data | Place |
|---|---|
| Vectors of products and invoice lines | `oi_searchVectors` in OptimusDB. `usedFor`: 1 = invoice line, 2 = product, 3 = both |
| Your choices | `oi_productMappings` |
| Choices of other locations | The shared store `oi_shared_invoices` |

Products get their vectors in the background, after the invoice lines and only while no invoice is being read. A long list takes a while the first time. See [how the vectors are made](SEARCH.md#how-the-vectors-get-into-optimusdb).

| File | Task |
|---|---|
| `shared/measures.ts` | Reads and compares sizes |
| `server/productMeaning.ts` | Suggestions by meaning and from other locations |
| `server/matchingDb.ts` | Joins all ways, and measures them |
| `server/priceCompare.ts` | Prices by supplier |

On a test PC, one line took about 60 ms with 20,000 products.

## Limits

* It needs the embedding model, so it works in the Docker version. The desktop app compares codes and words only.
* The percentage is a similarity, not a chance of being right. Measure it with your own invoices.
* "Black ink" and "blue ink" have a similar meaning, and colours are not checked. Read the suggestion.
* It was tested with a small stand-in for the model. How well bge-m3 matches Greek product names has to be measured with your data.

## The research behind it

The method has the two steps that most papers on *entity matching* use: a quick filter that keeps a few candidates, then a careful check.

| Step here | Research |
|---|---|
| The embeddings choose candidates (*blocking*) | R. Wang, Y. Zhang: *Pre-trained Language Models for Entity Blocking: A Generalization Study*, NAACL 2024, [2024.naacl-long.483](https://aclanthology.org/2024.naacl-long.483.pdf) |
| A second step decides between candidates | T. Wang et al.: *Match, Compare, or Select? An Investigation of Large Language Models for Entity Matching*, [arXiv:2405.16884](https://arxiv.org/abs/2405.16884) |
| Blocking saves expensive comparisons | C. Ma et al.: *Cost-Efficient RAG for Entity Matching with LLMs: A Blocking-based Exploration*, 2026, [arXiv:2602.05708](https://arxiv.org/abs/2602.05708) |
| Small models on ordinary hardware | I. Arvanitis-Kasinikos, G. Papadakis: EDBT/ICDT 2025 workshops, [CEUR Vol-3931](https://ceur-ws.org/Vol-3931/paper4.pdf) |

These papers let a language model make the check. Here fixed rules and a person do it. Checking sizes and using the choices of other locations through OptimusDB are our own additions. We haven't searched the literature for them yet.
