/* MSMED Act §15–16 delayed-payment interest — pure logic, no DOM, no network.
   Money is BigInt paise; rates are integer basis points; dates are UTC day numbers. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Samadhaan = api;
})(this, function () {
  "use strict";

  var DAY_MS = 86400000;
  var ACCEPT_DAYS_NO_AGREEMENT = 15; // §2(b) "appointed day" / §15
  var MAX_AGREED_DAYS = 45; // §15 proviso
  var MULTIPLIER = 3; // §16: three times the bank rate

  // ---------- dates ----------
  function parseDate(s) {
    if (typeof s !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var t = Date.UTC(y, mo - 1, d);
    var back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return Math.round(t / DAY_MS);
  }

  function fmtDate(n) {
    return new Date(n * DAY_MS).toISOString().slice(0, 10);
  }

  function fmtDateIN(n) {
    var iso = fmtDate(n);
    return iso.slice(8, 10) + "-" + iso.slice(5, 7) + "-" + iso.slice(0, 4);
  }

  // Calendar months from a base day; the day-of-month is clamped (31 Jan + 1 = 28/29 Feb).
  function addMonths(n, k) {
    var d = new Date(n * DAY_MS);
    var y = d.getUTCFullYear(), m = d.getUTCMonth() + k, day = d.getUTCDate();
    var ty = y + Math.floor(m / 12), tm = ((m % 12) + 12) % 12;
    var last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
    return Math.round(Date.UTC(ty, tm, Math.min(day, last)) / DAY_MS);
  }

  // ---------- money ----------
  // "1,23,456.78" -> 12345678n paise. Rejects negatives, >2 decimals, junk.
  function parseMoney(s) {
    if (typeof s !== "string") return null;
    var t = s.replace(/[,\s₹]/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    var parts = t.split(".");
    var frac = ((parts[1] || "") + "00").slice(0, 2);
    return BigInt(parts[0]) * 100n + BigInt(frac);
  }

  function groupIN(digits) {
    if (digits.length <= 3) return digits;
    var head = digits.slice(0, -3), tail = digits.slice(-3);
    return head.replace(/\B(?=(\d{2})+$)/g, ",") + "," + tail;
  }

  function fmtMoney(paise) {
    var neg = paise < 0n;
    var a = neg ? -paise : paise;
    var r = (a / 100n).toString(), p = (a % 100n).toString().padStart(2, "0");
    return (neg ? "-" : "") + "₹" + groupIN(r) + "." + p;
  }

  function fmtPlain(paise) {
    var r = (paise / 100n).toString(), p = (paise % 100n).toString().padStart(2, "0");
    return r + "." + p;
  }

  // ---------- rates ----------
  // "6.75" -> 675 bps. Up to two decimals, 0 < rate <= 50.
  function parseRate(s) {
    if (typeof s !== "string" && typeof s !== "number") return null;
    var t = String(s).trim();
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    var parts = t.split(".");
    var bps = +parts[0] * 100 + +(((parts[1] || "") + "00").slice(0, 2));
    return bps > 0 && bps <= 5000 ? bps : null;
  }

  function fmtRate(bps) {
    return (bps / 100).toFixed(2) + "%";
  }

  // rows: [{from:"YYYY-MM-DD", rate:"6.75"}] -> sorted [{from:day, bps}] or {error}
  function normaliseSchedule(rows) {
    var out = [];
    for (var i = 0; i < (rows || []).length; i++) {
      var r = rows[i];
      if (!r || (!r.from && !r.rate)) continue;
      var from = parseDate(r.from), bps = parseRate(r.rate);
      if (from === null) return { error: "Bank-rate row " + (i + 1) + ": enter a valid 'effective from' date." };
      if (bps === null) return { error: "Bank-rate row " + (i + 1) + ": enter a bank rate between 0.01 and 50 (%)." };
      out.push({ from: from, bps: bps });
    }
    if (!out.length) return { error: "Enter at least one RBI bank rate." };
    out.sort(function (a, b) { return a.from - b.from; });
    for (var j = 1; j < out.length; j++) {
      if (out[j].from === out[j - 1].from) return { error: "Two bank-rate rows share the date " + fmtDate(out[j].from) + "." };
    }
    return { schedule: out };
  }

  // Bank rate in force on `day`, or null if the schedule starts later.
  function rateOn(schedule, day) {
    var hit = null;
    for (var i = 0; i < schedule.length; i++) if (schedule[i].from <= day) hit = schedule[i].bps;
    return hit;
  }

  // Round half-up for non-negative BigInt division.
  function divRound(n, d) {
    return (n * 2n + d) / (2n * d);
  }

  // ---------- §15 due date ----------
  // Last day the buyer may pay without interest. Interest runs from the next day (§16).
  function statutoryDueDate(acceptance, agreed) {
    var cap = acceptance + MAX_AGREED_DAYS;
    if (agreed === null || agreed === undefined) {
      return { due: acceptance + ACCEPT_DAYS_NO_AGREEMENT, basis: "no written agreement: " + ACCEPT_DAYS_NO_AGREEMENT + " days from acceptance (appointed day)" };
    }
    if (agreed > cap) {
      return { due: cap, basis: "agreed date exceeds " + MAX_AGREED_DAYS + " days, capped at " + MAX_AGREED_DAYS + " days from acceptance" };
    }
    return { due: agreed, basis: "agreed in writing (within " + MAX_AGREED_DAYS + " days)" };
  }

  // ---------- §16 compound interest, monthly rests ----------
  // Interest accrues from due+1 to `end` inclusive (end - due days). Rests fall on monthly
  // anniversaries of the due date; each full month earns balance × (3 × bank rate) / 12, and is
  // added to the balance. A final part-month earns simple interest × days / 365.
  // The bank rate used for a month is the one in force on that month's first interest day.
  function compoundInterest(principal, due, end, schedule) {
    var rests = [];
    var bal = principal;
    if (end <= due) return { interest: 0n, days: 0, rests: rests, closing: principal };
    var k = 1, start = due;
    while (true) {
      var next = addMonths(due, k);
      var full = next <= end;
      var stop = full ? next : end;
      var bank = rateOn(schedule, start + 1);
      if (bank === null) return { error: "No bank rate covers " + fmtDate(start + 1) + ". Add a bank-rate row effective on or before that date." };
      var annual = BigInt(bank * MULTIPLIER);
      var days = stop - start;
      var interest = full
        ? divRound(bal * annual, 12n * 10000n)
        : divRound(bal * annual * BigInt(days), 365n * 10000n);
      rests.push({
        from: start + 1, to: stop, days: days, kind: full ? "month" : "days",
        opening: bal, bankBps: bank, annualBps: bank * MULTIPLIER, interest: interest, closing: bal + interest
      });
      bal += interest;
      if (!full || next === end) break;
      start = next;
      k++;
    }
    return { interest: bal - principal, days: end - due, rests: rests, closing: bal };
  }

  // ---------- one invoice ----------
  // inv: {ref, invoiceDate, acceptanceDate, agreedDate, amount, paidDate} as strings from the form.
  function computeInvoice(inv, asOf, schedule) {
    var label = inv.ref ? "Invoice " + inv.ref : "This invoice";
    var invDay = parseDate(inv.invoiceDate);
    if (invDay === null) return { error: label + ": enter a valid invoice / delivery date." };
    var accDay = inv.acceptanceDate ? parseDate(inv.acceptanceDate) : invDay;
    if (accDay === null) return { error: label + ": acceptance date is not a valid date." };
    if (accDay < invDay) return { error: label + ": acceptance date is before the invoice / delivery date." };
    var agreed = null;
    if (inv.agreedDate) {
      agreed = parseDate(inv.agreedDate);
      if (agreed === null) return { error: label + ": agreed due date is not a valid date." };
      if (agreed < invDay) return { error: label + ": agreed due date is before the invoice date." };
    }
    var amount = parseMoney(String(inv.amount || ""));
    if (amount === null || amount === 0n) return { error: label + ": enter the amount due in rupees (e.g. 125000 or 1,25,000.50)." };
    var paid = null;
    if (inv.paidDate) {
      paid = parseDate(inv.paidDate);
      if (paid === null) return { error: label + ": payment date is not a valid date." };
      if (paid < invDay) return { error: label + ": payment date is before the invoice date." };
      if (paid > asOf) return { error: label + ": payment date is after the claim (as-of) date." };
    }
    var dd = statutoryDueDate(accDay, agreed);
    var end = paid === null ? asOf : paid;
    var ci = compoundInterest(amount, dd.due, end, schedule);
    if (ci.error) return { error: label + ": " + ci.error };
    return {
      ref: inv.ref || "", invoiceDay: invDay, acceptanceDay: accDay, agreedDay: agreed,
      due: dd.due, basis: dd.basis, interestFrom: dd.due + 1, end: end, paid: paid !== null,
      amount: amount, outstanding: paid === null ? amount : 0n,
      days: ci.days, interest: ci.interest, rests: ci.rests, delayed: ci.days > 0
    };
  }

  // ---------- whole claim ----------
  function computeClaim(invoices, asOfStr, scheduleRows) {
    var asOf = parseDate(asOfStr);
    if (asOf === null) return { error: "Enter a valid claim (as-of) date." };
    var ns = normaliseSchedule(scheduleRows);
    if (ns.error) return { error: ns.error };
    var rows = [], errors = [];
    var tot = { principalOutstanding: 0n, interest: 0n, amount: 0n, delayedCount: 0 };
    for (var i = 0; i < invoices.length; i++) {
      var inv = invoices[i];
      if (!inv.ref && !inv.invoiceDate && !inv.amount && !inv.paidDate) continue; // blank row
      var r = computeInvoice(inv, asOf, ns.schedule);
      if (r.error) { errors.push(r.error); continue; }
      rows.push(r);
      tot.amount += r.amount;
      tot.principalOutstanding += r.outstanding;
      tot.interest += r.interest;
      if (r.delayed) tot.delayedCount++;
    }
    return {
      asOf: asOf, schedule: ns.schedule, rows: rows, errors: errors,
      totals: {
        amount: tot.amount, principalOutstanding: tot.principalOutstanding, interest: tot.interest,
        claim: tot.principalOutstanding + tot.interest, delayedCount: tot.delayedCount
      }
    };
  }

  // ---------- annexure CSV ----------
  function csvCell(v) {
    var s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function annexureCSV(claim) {
    var head = ["Invoice no.", "Invoice date", "Acceptance date", "Agreed due date", "Statutory due date",
      "Interest from", "Paid on / up to", "Status", "Days delayed", "Invoice amount (Rs)",
      "Principal outstanding (Rs)", "Interest (Rs)", "Due-date basis"];
    var lines = [head.map(csvCell).join(",")];
    claim.rows.forEach(function (r) {
      lines.push([r.ref, fmtDate(r.invoiceDay), fmtDate(r.acceptanceDay), r.agreedDay === null ? "" : fmtDate(r.agreedDay),
        fmtDate(r.due), fmtDate(r.interestFrom), fmtDate(r.end), r.paid ? "Paid late" : "Unpaid",
        r.days, fmtPlain(r.amount), fmtPlain(r.outstanding), fmtPlain(r.interest), r.basis].map(csvCell).join(","));
    });
    var t = claim.totals;
    lines.push(["TOTAL", "", "", "", "", "", "", "", "", fmtPlain(t.amount), fmtPlain(t.principalOutstanding), fmtPlain(t.interest), ""].map(csvCell).join(","));
    lines.push(["CLAIM (outstanding principal + interest)", "", "", "", "", "", "", "", "", "", "", fmtPlain(t.claim), ""].map(csvCell).join(","));
    return lines.join("\r\n") + "\r\n";
  }

  // Month-by-month workings for every invoice, as CSV.
  function workingsCSV(claim) {
    var lines = [["Invoice no.", "Period from", "Period to", "Type", "Days", "Opening balance (Rs)",
      "Bank rate", "Statutory rate (3x)", "Interest (Rs)", "Closing balance (Rs)"].map(csvCell).join(",")];
    claim.rows.forEach(function (r) {
      r.rests.forEach(function (x) {
        lines.push([r.ref, fmtDate(x.from), fmtDate(x.to), x.kind === "month" ? "Monthly rest" : "Part month",
          x.days, fmtPlain(x.opening), fmtRate(x.bankBps), fmtRate(x.annualBps), fmtPlain(x.interest), fmtPlain(x.closing)].map(csvCell).join(","));
      });
    });
    return lines.join("\r\n") + "\r\n";
  }

  // ---------- claim narrative ----------
  function narrative(claim, p) {
    p = p || {};
    var sup = p.supplierName || "[Supplier name]";
    var udyam = p.udyam || "[Udyam Registration Number]";
    var cat = p.category || "micro/small";
    var buyer = p.buyerName || "[Buyer name]";
    var t = claim.totals;
    var delayed = claim.rows.filter(function (r) { return r.delayed; });
    var rates = {};
    delayed.forEach(function (r) { r.rests.forEach(function (x) { rates[x.bankBps] = true; }); });
    var rateList = Object.keys(rates).map(Number).sort(function (a, b) { return a - b; });
    var rateText = rateList.length
      ? rateList.map(function (b) { return fmtRate(b * MULTIPLIER) + " (3 × bank rate " + fmtRate(b) + ")"; }).join(", ")
      : "three times the bank rate notified by the Reserve Bank of India";
    var out = [];
    out.push("Subject: Reference under Section 18 of the MSMED Act, 2006 for recovery of delayed payment with interest under Sections 15–17 — " + sup + " v. " + buyer);
    out.push("");
    out.push("1. " + sup + " is a " + cat + " enterprise holding Udyam Registration No. " + udyam +
      (p.supplierAddress ? ", having its place of business at " + p.supplierAddress : "") + ". It is a \"supplier\" within the meaning of Section 2(n) of the Micro, Small and Medium Enterprises Development Act, 2006 (MSMED Act).");
    out.push("");
    out.push("2. " + sup + " supplied goods and/or rendered services to " + buyer +
      (p.buyerGstin ? " (GSTIN " + p.buyerGstin + ")" : "") + (p.buyerAddress ? ", " + p.buyerAddress : "") +
      " against the " + claim.rows.length + " invoice(s) listed in Annexure A" + (p.goods ? ", being " + p.goods : "") + ".");
    out.push("");
    out.push("3. Under Section 15 of the MSMED Act, the buyer was required to pay on or before the date agreed in writing, which cannot exceed 45 days from the day of acceptance or deemed acceptance, or, where there is no agreement, before the appointed day (the day following 15 days from acceptance). The statutory due date for each invoice and its basis are shown in Annexure A.");
    out.push("");
    if (delayed.length) {
      out.push("4. Payment of " + delayed.length + " invoice(s) was not made by the statutory due date. Under Section 16, the buyer is liable, notwithstanding any agreement or law to the contrary, to pay compound interest with monthly rests at three times the bank rate notified by the Reserve Bank, from the day following the due date. Interest has been computed at " + rateText + ", month by month, as set out in Annexure B (workings).");
    } else {
      out.push("4. On the dates entered, no invoice was paid after its statutory due date, so no interest arises under Section 16.");
    }
    out.push("");
    out.push("5. As on " + fmtDateIN(claim.asOf) + ", the amounts due are:");
    out.push("   (a) Principal outstanding: " + fmtMoney(t.principalOutstanding));
    out.push("   (b) Interest under Section 16 (on paid-late and unpaid invoices): " + fmtMoney(t.interest));
    out.push("   (c) Total claimed under Section 17: " + fmtMoney(t.claim));
    out.push("   Interest continues to accrue on unpaid amounts at the same rate with monthly rests until payment.");
    out.push("");
    out.push("6. " + (p.reminders || "[Describe reminders / demand notices sent to the buyer, with dates.]"));
    out.push("");
    out.push("7. The supplier therefore requests the Micro and Small Enterprises Facilitation Council to take up this reference under Section 18 of the MSMED Act and direct " + buyer + " to pay " + fmtMoney(t.claim) + " together with further interest under Section 16 until the date of payment.");
    out.push("");
    out.push("Enclosures: Annexure A (invoice-wise claim), Annexure B (interest workings), copies of invoices, proof of delivery / acceptance, purchase orders or agreements, ledger statement, correspondence, Udyam Registration Certificate.");
    out.push("");
    out.push("Place: " + (p.place || "[Place]") + "    Date: " + fmtDateIN(claim.asOf));
    out.push("For " + sup + " — Authorised signatory");
    return out.join("\n");
  }

  return {
    parseDate: parseDate, fmtDate: fmtDate, fmtDateIN: fmtDateIN, addMonths: addMonths,
    parseMoney: parseMoney, fmtMoney: fmtMoney, fmtPlain: fmtPlain, parseRate: parseRate, fmtRate: fmtRate,
    normaliseSchedule: normaliseSchedule, rateOn: rateOn, statutoryDueDate: statutoryDueDate,
    compoundInterest: compoundInterest, computeInvoice: computeInvoice, computeClaim: computeClaim,
    annexureCSV: annexureCSV, workingsCSV: workingsCSV, narrative: narrative
  };
});
