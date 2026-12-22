"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../assets/calc.js");

const RATE = [{ from: "2023-02-08", rate: "6.75" }];
const sched = S.normaliseSchedule(RATE).schedule;
const d = S.parseDate;

test("parseDate rejects impossible dates and round-trips valid ones", () => {
  assert.equal(d("2024-02-30"), null);
  assert.equal(d("2024-13-01"), null);
  assert.equal(d("24-01-01"), null);
  assert.equal(S.fmtDate(d("2024-02-29")), "2024-02-29");
});

test("addMonths clamps to month end", () => {
  assert.equal(S.fmtDate(S.addMonths(d("2024-01-31"), 1)), "2024-02-29");
  assert.equal(S.fmtDate(S.addMonths(d("2023-01-31"), 1)), "2023-02-28");
  assert.equal(S.fmtDate(S.addMonths(d("2024-01-31"), 2)), "2024-03-31");
  assert.equal(S.fmtDate(S.addMonths(d("2024-11-15"), 3)), "2025-02-15");
});

test("parseMoney is exact in paise and rejects junk", () => {
  assert.equal(S.parseMoney("1,23,456.78"), 12345678n);
  assert.equal(S.parseMoney("100"), 10000n);
  assert.equal(S.parseMoney("0.1"), 10n);
  assert.equal(S.parseMoney("-5"), null);
  assert.equal(S.parseMoney("1.234"), null);
  assert.equal(S.parseMoney("abc"), null);
});

test("fmtMoney uses Indian digit grouping", () => {
  assert.equal(S.fmtMoney(12345678n), "₹1,23,456.78");
  assert.equal(S.fmtMoney(1234567890n), "₹1,23,45,678.90");
  assert.equal(S.fmtMoney(5n), "₹0.05");
});

test("parseRate gives basis points and bounds", () => {
  assert.equal(S.parseRate("6.75"), 675);
  assert.equal(S.parseRate("6.5"), 650);
  assert.equal(S.parseRate("0"), null);
  assert.equal(S.parseRate("60"), null);
});

test("§15 due date: no agreement = 15 days from acceptance", () => {
  const r = S.statutoryDueDate(d("2024-01-01"), null);
  assert.equal(S.fmtDate(r.due), "2024-01-16");
});

test("§15 due date: agreed date within 45 days is honoured", () => {
  const r = S.statutoryDueDate(d("2024-01-01"), d("2024-02-10"));
  assert.equal(S.fmtDate(r.due), "2024-02-10");
});

test("§15 due date: agreed date beyond 45 days is capped", () => {
  const r = S.statutoryDueDate(d("2024-01-01"), d("2024-04-30"));
  assert.equal(S.fmtDate(r.due), "2024-02-15");
  assert.match(r.basis, /capped/);
});

test("§16 compound interest with monthly rests — worked example", () => {
  // ₹1,00,000, due 16 Jan 2024, paid 26 Mar 2024, bank rate 6.75% → 20.25% p.a.
  const r = S.compoundInterest(10000000n, d("2024-01-16"), d("2024-03-26"), sched);
  assert.equal(r.days, 70);
  assert.equal(r.rests.length, 3);
  assert.equal(r.rests[0].interest, 168750n); // 1,00,000 × 20.25% / 12
  assert.equal(r.rests[1].opening, 10168750n); // interest compounded into the balance
  assert.equal(r.rests[1].interest, 171598n); // 1,01,687.50 × 1.6875% rounded to paisa
  assert.equal(r.rests[2].kind, "days");
  assert.equal(r.rests[2].days, 10);
  assert.equal(r.rests[2].interest, 57368n); // 1,03,403.48 × 20.25% × 10/365
  assert.equal(r.interest, 397716n);
});

test("compounding beats simple interest over a year", () => {
  const r = S.compoundInterest(10000000n, d("2024-01-16"), d("2025-01-16"), sched);
  assert.equal(r.rests.length, 12);
  assert.ok(r.rests.every((x) => x.kind === "month"));
  const simple = 10000000n * 2025n / 10000n;
  assert.ok(r.interest > simple);
  // (1 + 0.016875)^12 − 1 ≈ 22.24% → about ₹22,239
  assert.ok(r.interest > 2223000n && r.interest < 2225000n, String(r.interest));
});

test("no interest when paid on or before due date", () => {
  const r = S.compoundInterest(10000000n, d("2024-01-16"), d("2024-01-16"), sched);
  assert.equal(r.interest, 0n);
  assert.equal(r.days, 0);
});

test("one day late earns one day of interest", () => {
  const r = S.compoundInterest(36500000n, d("2024-01-16"), d("2024-01-17"), sched);
  assert.equal(r.days, 1);
  assert.equal(r.interest, 20250n); // ₹3,65,000 × 20.25% / 365 = ₹202.50
});

test("a claim saved under the old rule charges a whole month at the rate of its first day", () => {
  const s2 = S.normaliseSchedule([{ from: "2023-02-08", rate: "6.75" }, { from: "2024-02-20", rate: "6.50" }]).schedule;
  const r = S.compoundInterest(10000000n, d("2024-01-16"), d("2024-03-16"), s2, true);
  assert.equal(r.rests[0].rates[0].bankBps, 675);
  assert.deepEqual(r.rests[1].rates, [{ days: 29, bankBps: 675 }]); // month starts 17 Feb, before the change
  const r2 = S.compoundInterest(10000000n, d("2024-01-16"), d("2024-04-16"), s2, true);
  assert.deepEqual(r2.rests[2].rates, [{ days: 31, bankBps: 650 }]);
});

test("missing rate coverage is an error, not a silent zero", () => {
  const late = S.normaliseSchedule([{ from: "2025-01-01", rate: "6.75" }]).schedule;
  const r = S.compoundInterest(10000000n, d("2024-01-16"), d("2024-03-26"), late);
  assert.ok(r.error);
});

test("schedule validation", () => {
  assert.ok(S.normaliseSchedule([]).error);
  assert.ok(S.normaliseSchedule([{ from: "x", rate: "6" }]).error);
  assert.ok(S.normaliseSchedule([{ from: "2024-01-01", rate: "6" }, { from: "2024-01-01", rate: "7" }]).error);
});

test("computeClaim: paid-late and unpaid invoices, totals and validation", () => {
  const claim = S.computeClaim([
    { ref: "INV-1", invoiceDate: "2024-01-01", amount: "1,00,000", paidDate: "2024-03-26" },
    { ref: "INV-2", invoiceDate: "2024-01-01", agreedDate: "2024-01-20", amount: "50000" },
    { ref: "INV-3", invoiceDate: "2024-01-01", amount: "20000", paidDate: "2024-01-10" },
    { ref: "BAD", invoiceDate: "2024-01-01", amount: "" },
    { ref: "", invoiceDate: "", amount: "", paidDate: "" }
  ], "2024-03-26", RATE);
  assert.equal(claim.rows.length, 3);
  assert.equal(claim.errors.length, 1);
  assert.equal(claim.rows[0].interest, 397716n);
  assert.equal(claim.rows[0].outstanding, 0n);
  assert.equal(claim.rows[1].outstanding, 5000000n);
  assert.equal(S.fmtDate(claim.rows[1].due), "2024-01-20");
  assert.equal(claim.rows[2].interest, 0n);
  assert.equal(claim.rows[2].delayed, false);
  assert.equal(claim.totals.delayedCount, 2);
  assert.equal(claim.totals.principalOutstanding, 5000000n);
  assert.equal(claim.totals.claim, 5000000n + claim.totals.interest);
});

test("computeInvoice rejects inconsistent dates", () => {
  const asOf = d("2024-06-01");
  assert.ok(S.computeInvoice({ invoiceDate: "2024-01-10", acceptanceDate: "2024-01-01", amount: "1" }, asOf, sched).error);
  assert.ok(S.computeInvoice({ invoiceDate: "2024-01-10", paidDate: "2024-01-01", amount: "1" }, asOf, sched).error);
  assert.ok(S.computeInvoice({ invoiceDate: "2024-01-10", paidDate: "2024-07-01", amount: "1" }, asOf, sched).error);
});

test("acceptance date shifts the due date", () => {
  const r = S.computeInvoice({ invoiceDate: "2024-01-01", acceptanceDate: "2024-01-10", amount: "100" }, d("2024-06-01"), sched);
  assert.equal(S.fmtDate(r.due), "2024-01-25");
  assert.equal(S.fmtDate(r.interestFrom), "2024-01-26");
});

test("annexure CSV has header, rows, totals and escapes commas", () => {
  const claim = S.computeClaim([{ ref: "A,1", invoiceDate: "2024-01-01", amount: "100000", paidDate: "2024-03-26" }], "2024-03-26", RATE);
  const csv = S.annexureCSV(claim);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^"A,1",2024-01-01/);
  assert.match(lines[1], /3977\.16/);
  assert.match(lines[3], /3977\.16/);
  const w = S.workingsCSV(claim).trim().split("\r\n");
  assert.equal(w.length, 4);
});

test("narrative cites the Act and states the total", () => {
  const claim = S.computeClaim([{ ref: "INV-2", invoiceDate: "2024-01-01", amount: "50000" }], "2024-03-26", RATE);
  const text = S.narrative(claim, { supplierName: "Acme Tools", buyerName: "Big Buyer Ltd", udyam: "UDYAM-KR-03-0000000" });
  assert.match(text, /Section 16/);
  assert.match(text, /Section 18/);
  assert.match(text, /Acme Tools v\. Big Buyer Ltd/);
  assert.ok(text.includes(S.fmtMoney(claim.totals.claim)));
  assert.match(text, /20\.25% \(3 × bank rate 6\.75%\)/);
});

const RBI = S.normaliseSchedule(S.rbiRows()).schedule;

test("RBI bank rate on the last day of each rate and the first day of the next", () => {
  [["2023-02-08", 675], ["2025-02-06", 675], ["2025-02-07", 650], ["2025-04-08", 650], ["2025-04-09", 625],
    ["2025-06-05", 625], ["2025-06-06", 575], ["2025-12-04", 575], ["2025-12-05", 550],
    ["2026-10-06", 550], ["2026-10-07", 575], ["2026-12-03", 575], ["2026-12-04", 625], ["2026-12-22", 625]]
    .forEach(([day, bps]) => assert.equal(S.rateOn(RBI, d(day)), bps, day));
  assert.equal(S.rateOn(RBI, d("2023-02-07")), null);
});

test("each rate counts for its own days when it changes inside a month", () => {
  // Interest days 21 Nov to 20 Dec 2026: 13 at 17.25%, 17 at 18.75%, average 18.10%.
  const r = S.compoundInterest(10000000n, d("2026-11-20"), d("2026-12-20"), RBI);
  assert.deepEqual(r.rests[0].rates, [{ days: 13, bankBps: 575 }, { days: 17, bankBps: 625 }]);
  assert.equal(r.interest, 150833n); // 1,00,000 x 18.10% / 12
  // One day each side of the change.
  assert.equal(S.compoundInterest(10000000n, d("2026-12-02"), d("2026-12-03"), RBI).interest, 4726n);
  assert.equal(S.compoundInterest(10000000n, d("2026-12-03"), d("2026-12-04"), RBI).interest, 5137n);
  assert.equal(S.rateText(r.rests[0].rates, 3), "17.25% (13 days) / 18.75% (17 days)");
});

test("the old prefilled rate is named as out of date, with the date", () => {
  assert.deepEqual(S.firstOutdated(sched, d("2026-12-22")),
    { day: d("2025-02-07"), own: 675, rbi: 650, now: { from: d("2026-12-04"), bps: 625 } });
  assert.equal(S.firstOutdated(sched, d("2025-02-06")), null);
  assert.equal(S.firstOutdated(RBI, d("2026-12-22")), null);
});

test("a user's own newer or older row is kept and is not called out of date", () => {
  const rows = [{ from: "2022-12-07", rate: "6.50" }, { from: "2023-02-08", rate: "6.75" }, { from: "2027-02-05", rate: "6.00" }];
  const taken = S.takeRbiRates(rows);
  assert.equal(taken.length, S.RBI_RATES.length + 2);
  const s = S.normaliseSchedule(taken).schedule;
  assert.equal(S.firstOutdated(s, d("2027-03-01")), null);
  assert.equal(S.rateOn(s, d("2027-02-04")), 625);
  assert.equal(S.rateOn(s, d("2027-02-05")), 600);
});

test("exports show both rates of a split month", () => {
  const claim = S.computeClaim([{ ref: "A", invoiceDate: "2026-11-05", amount: "100000" }], "2026-12-20", S.rbiRows());
  assert.match(S.workingsCSV(claim), /5\.75% \(13 days\) \/ 6\.25% \(17 days\),17\.25% \(13 days\) \/ 18\.75% \(17 days\),1508\.33/);
  assert.match(S.narrative(claim, {}), /17\.25% \(3 × bank rate 5\.75%\), 18\.75% \(3 × bank rate 6\.25%\), as the bank rate changed/);
});

test("a saved claim with no invoice starts with the RBI rates and today's date", () => {
  const blank = { ref: "", invoiceDate: "", amount: "" };
  const s = S.openSaved({ asOf: "2026-09-10", rates: [{ from: "2023-02-08", rate: "6.75" }], invoices: [blank], party: {} }, "2026-12-22");
  assert.deepEqual([s.asOf, s.rates, s.rateRule], ["2026-12-22", S.rbiRows(), "days"]);
});

test("a saved claim with an invoice keeps its date, rates and rule", () => {
  const rates = [{ from: "2023-02-08", rate: "6.75" }];
  const inv = { ref: "A", invoiceDate: "2025-01-10", amount: "100" };
  const one = S.openSaved({ asOf: "2026-09-10", rates, invoices: [inv] }, "2026-12-22");
  assert.deepEqual([one.asOf, one.rates, one.rateRule], ["2026-09-10", rates, "days"]);
  const two = S.openSaved({ asOf: "2026-09-10", rates: rates.concat({ from: "2025-02-07", rate: "6.50" }), invoices: [inv] }, "2026-12-22");
  assert.equal(two.rateRule, "month-start");
});

test("an unpaid invoice that can still be paid in time is named, up to and on its due date", () => {
  const inv = [{ ref: "N", invoiceDate: "2026-12-01", amount: "100" }]; // due 16 December 2026
  assert.match(S.computeClaim(inv, "2026-12-16", S.rbiRows()).errors[0], /Invoice N can still be paid in time until 16-12-2026/);
  assert.deepEqual(S.computeClaim(inv, "2026-12-17", S.rbiRows()).errors, []);
});

test("annexure CSV does not call an invoice paid on its due date late", () => {
  const paid = (on) => S.annexureCSV(S.computeClaim([{ ref: "P", invoiceDate: "2026-12-01", amount: "100", paidDate: on }], "2026-12-22", S.rbiRows()));
  assert.match(paid("2026-12-16"), /Paid in time/);
  assert.match(paid("2026-12-17"), /Paid late/);
});
