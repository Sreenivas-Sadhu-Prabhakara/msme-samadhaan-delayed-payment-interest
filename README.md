# MSME Samadhaan delayed-payment interest claim builder

A free, single-page tool that works out the **statutory interest a buyer owes a micro or small
supplier for paying late** — compound interest with monthly rests at three times the RBI bank rate,
under the MSMED Act, 2006 — and drafts a **claim narrative plus annexures** ready to paste into an
**MSME Samadhaan** delayed-payment application. Part of **Open MSME**, open-source tools for micro
and small businesses in India and the Philippines.

Live: <https://sreenivas-sadhu-prabhakara.github.io/msme-samadhaan-delayed-payment-interest/>

## What it does

- Takes one row per invoice: invoice / delivery date, acceptance date (optional), agreed due date
  (optional), amount, and payment date (blank = still unpaid).
- Works out the **Section 15 due date** for each invoice: the agreed date if it is within 45 days of
  acceptance, otherwise capped at 45 days; acceptance + 15 days when nothing was agreed in writing.
- Computes **Section 16 interest** from the day after the due date to the payment date (or the claim
  date for unpaid invoices): compound, monthly rests, at 3 × the bank rate you enter. Supports a
  bank-rate schedule so a claim can span rate changes.
- Shows **Annexure A** (invoice-wise claim) and **Annexure B** (month-by-month interest workings),
  both downloadable as CSV, and a **claim narrative** you can copy, print or save as PDF.
- Saves your entries in the browser's local storage. No network calls, no accounts.

## Who it's for

Micro and small suppliers (Udyam-registered) chasing overdue payments from buyers, and the
accountants who help them file on MSME Samadhaan.

## Named rules it implements

| Rule | What the tool does with it |
|------|----------------------------|
| MSMED Act 2006, §2(b) — "appointed day" | With no written agreement, the last interest-free day is acceptance + 15 days |
| MSMED Act 2006, §15 | Agreed payment period honoured up to 45 days from acceptance / deemed acceptance, capped beyond that |
| MSMED Act 2006, §16 | Compound interest with monthly rests at three times the RBI-notified bank rate, from the day after the due date |
| MSMED Act 2006, §17 | Claim = unpaid principal + §16 interest |
| MSMED Act 2006, §18 | The narrative is framed as a reference to the Micro and Small Enterprises Facilitation Council |
| MSME Samadhaan portal (Ministry of MSME) | The filing channel the narrative and annexures are prepared for |
| RBI bank rate | **User-entered** — the prefilled row is an example; check current rules on the RBI website |

## Install and run

Static page, no build step, no dependencies:

```sh
python3 -m http.server 8137
# open http://localhost:8137/
```

Tests (Node 20+), covering due dates, compounding, rounding, rate changes, validation, CSV and
narrative:

```sh
node --test
```

The maths is in `assets/calc.js` (pure functions, money as BigInt paise, rates as basis points);
`assets/app.js` is the page glue.

## Scope and accuracy

- **Calculation conventions** (the Act does not spell these out, councils differ): monthly rests fall
  on monthly anniversaries of the due date (day clamped to month end); a final part-month earns simple
  interest on a 365-day year; interest is rounded to the paisa at each rest; each month uses the bank
  rate in force on its first interest day. Days late = payment date − due date.
- **Blank acceptance date = invoice / delivery date** (deemed acceptance). If the buyer objected in
  writing, enter the real acceptance date.
- **Part payments** are not appropriated automatically — enter each paid portion as its own row.
  Whether a part payment goes to interest or principal first can be disputed.
- **Bank rate is not built in.** The tool does not ship a history of RBI bank rates; you enter the
  notified rate(s) for your period.
- It does **not** check eligibility (Udyam registration as micro/small at the time of supply),
  limitation, or the buyer's defences, does not file anything on the Samadhaan portal, and does not
  cover the Income Tax Act treatment of the interest. The narrative is a draft to review, not legal
  advice.

MIT licensed.
