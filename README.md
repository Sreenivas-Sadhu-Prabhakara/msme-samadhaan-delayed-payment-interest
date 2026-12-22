# MSME delayed-payment interest claim builder

A free, single-page tool that works out the **statutory interest a buyer owes a micro or small
supplier for paying late** — compound interest with monthly rests at three times the RBI bank rate,
under the MSMED Act, 2006 — and drafts a **claim narrative plus annexures** ready to paste into a
delayed-payment case on the **MSME ODR portal**. Part of **Open MSME**, open-source tools for micro
and small businesses in India and the Philippines.

Live: <https://sreenivas-sadhu-prabhakara.github.io/msme-samadhaan-delayed-payment-interest/>

## What it does

- Takes one row per invoice: invoice / delivery date, acceptance date (optional), agreed due date
  (optional), amount, and payment date (blank = still unpaid).
- Works out the **Section 15 due date** for each invoice: the agreed date if it is within 45 days of
  acceptance, otherwise capped at 45 days; acceptance + 15 days when nothing was agreed in writing.
- Computes **Section 16 interest** from the day after the due date to the payment date (or the claim
  date for unpaid invoices): compound, monthly rests, at 3 × the RBI bank rate. The rates since
  8 February 2023 are filled in and each counts for the days it was in force; you can edit or add rows.
- Shows **Annexure A** (invoice-wise claim) and **Annexure B** (month-by-month interest workings),
  both downloadable as CSV, and a **claim narrative** you can copy, print or save as PDF.
- Saves your entries in the browser's local storage. No network calls, no accounts.

## Who it's for

Micro and small suppliers (Udyam-registered) chasing overdue payments from buyers, and the
accountants who help them file on the MSME ODR portal.

## Named rules it implements

| Rule | What the tool does with it |
|------|----------------------------|
| MSMED Act 2006, §2(b) — "appointed day" | With no written agreement, the last interest-free day is acceptance + 15 days |
| MSMED Act 2006, §15 | Agreed payment period honoured up to 45 days from acceptance / deemed acceptance, capped beyond that |
| MSMED Act 2006, §16 | Compound interest with monthly rests at three times the RBI-notified bank rate, from the day after the due date |
| MSMED Act 2006, §17 | Claim = unpaid principal + §16 interest |
| MSMED Act 2006, §18 | The narrative is framed as a reference to the Micro and Small Enterprises Facilitation Council |
| Filing place for new cases: MSME ODR portal, <https://odr.msme.gov.in>, from 15 October 2025 (Ministry of MSME letter of 3 October 2025, [copy](https://taxguru.in/?p=994192); notice on [samadhaan.msme.gov.in](https://samadhaan.msme.gov.in/MyMsme/MSEFC/MSEFC_Welcome.aspx)) | The portal the narrative and annexures are prepared for. The older MSME Samadhaan portal keeps cases filed before that date |
| RBI bank rate, by date | Filled in from the table below; you can change or add rows |

| From | Bank rate | Interest (3×) | Source |
|------|-----------|---------------|--------|
| 8 February 2023 | 6.75% | 20.25% | [RBI press release](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=55178) |
| 7 February 2025 | 6.50% | 19.50% | [RBI press release](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=59692) |
| 9 April 2025 | 6.25% | 18.75% | [RBI press release](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=60176) |
| 6 June 2025 | 5.75% | 17.25% | [RBI press release](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=60604) |
| 5 December 2025 | 5.50% | 16.50% | [RBI press release](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=61749) |
| 7 October 2026 | 5.75% | 17.25% | [RBI press release](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=63742) |
| 4 December 2026 | 6.25% | 18.75% | [RBI press release](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=64116) |

Checked on 22 December 2026. The figures are in one place, `RBI_RATES` in `assets/calc.js`. The RBI can
change the rate at any policy decision: add a row when it does.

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
  interest on a 365-day year; interest is rounded to the paisa at each rest; a month in which the
  bank rate changed is charged at the average of the rates, weighted by the days each was in force. Days late = payment date − due date.
- **Blank acceptance date = invoice / delivery date** (deemed acceptance). If the buyer objected in
  writing, enter the real acceptance date.
- **Part payments** are not appropriated automatically — enter each paid portion as its own row.
  Whether a part payment goes to interest or principal first can be disputed.
- **Bank rates before 8 February 2023 are not built in.** Enter them for an older claim; the tool
  reports an error for an invoice whose period no rate covers.
- **Claims saved in your browser before 22 December 2026** open with the same figures. Until then the
  tool filled in one rate, 6.75% from 8 February 2023, which has been too high since 7 February 2025,
  and charged a whole month at the rate of its first day. The tool shows what is out of date and what
  the RBI rates would give; one button takes them. A claim you already filed does not change.
- The **MSMED (Amendment) Act 2026**, in force since 15 October 2026, changed how councils handle a
  case. It did not change the 15 and 45 days or the interest rate. The tool does not track the new
  council steps and time limits: ask your council.
- It does **not** check eligibility (Udyam registration as micro/small at the time of supply),
  limitation, or the buyer's defences, does not file anything on the MSME ODR portal, and does not
  cover the Income Tax Act treatment of the interest. The narrative is a draft to review, not legal
  advice.

MIT licensed.
