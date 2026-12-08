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

test("bank rate change applies from the month that starts after it", () => {
  const s2 = S.normaliseSchedule([{ from: "2023-02-08", rate: "6.75" }, { from: "2024-02-20", rate: "6.50" }]).schedule;
  const r = S.compoundInterest(10000000n, d("2024-01-16"), d("2024-03-16"), s2);
  assert.equal(r.rests[0].bankBps, 675);
  assert.equal(r.rests[1].bankBps, 675); // month starts 17 Feb, before the change
  const r2 = S.compoundInterest(10000000n, d("2024-01-16"), d("2024-04-16"), s2);
  assert.equal(r2.rests[2].bankBps, 650);
  assert.equal(r2.rests[2].annualBps, 1950);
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
