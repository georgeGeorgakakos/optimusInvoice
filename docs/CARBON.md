# Carbon estimate

[← All guides](../README.md#guides)

The page **Carbon estimate** shows roughly how many emissions stand behind your purchases, and which products cause most of them.

> It is an estimate from the money spent. It is **not** a measurement and not enough for an official report.

## How it is calculated

**Net amount in euro × dollars for one euro in 2022 × factor = kg CO₂e**

Example: 1.008,00 € of paper × 1,053 × 0,649 = 689 kg

1. **The group.** Clear words find it first ("χλωρίνη" → cleaning products). If there are none, the meaning of the line is compared with the description of each group. You can choose another group, and the app remembers it.
2. **The factor.** kg CO₂e for one US dollar of 2022, at the price that the buyer pays.
3. **The exchange rate.** The average of the European Central Bank for 2022.

## Where the factors come from

US Environmental Protection Agency: *Supply Chain Greenhouse Gas Emission Factors v1.3 by NAICS-6*, 2024, column "with margins", [doi:10.23719/1531143](https://doi.org/10.23719/1531143). They are in `shared/carbon.ts`, each with its NAICS code.

The idea to find the group with a language model is from A. Jain et al., *Supply chain emission estimation using large language models*, 2023, [arXiv:2308.01741](https://arxiv.org/abs/2308.01741). They trained a model for it. Here words and the ready-made bge-m3 are used.

## Limits

* **The factors describe the US economy.** Greek products can have more or less. Use the result to see where to look first.
* A more expensive product gets a higher estimate, even if it is better for the climate.
* Prices have risen since 2022, so today's amounts give somewhat too much.
* **Electricity has no factor.** Its emissions depend on the kWh and the country. Enter your own value under **The factors**, if you have one.
* The page says how much of the money was counted.

Better values come from your suppliers. You can enter your own factor for each group, in kg for one euro.
