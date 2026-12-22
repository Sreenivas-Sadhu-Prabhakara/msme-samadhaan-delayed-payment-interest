/* DOM glue for the claim builder. All maths lives in calc.js. Data stays in localStorage. */
(function () {
  "use strict";
  var S = window.Samadhaan;
  var KEY = "omsme-samadhaan-v1";
  var PARTY = ["supplierName", "udyam", "category", "supplierAddress", "buyerName", "buyerGstin", "buyerAddress", "goods", "reminders", "place"];
  var INV_COLS = [
    { k: "ref", type: "text", label: "Invoice no." },
    { k: "invoiceDate", type: "date", label: "Invoice / delivery date" },
    { k: "acceptanceDate", type: "date", label: "Acceptance date" },
    { k: "agreedDate", type: "date", label: "Agreed due date" },
    { k: "amount", type: "text", label: "Amount due (₹)", mode: "decimal" },
    { k: "paidDate", type: "date", label: "Paid on" }
  ];

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function blank() {
    return {
      asOf: today(),
      rates: S.rbiRows(),
      rateRule: "days",
      invoices: [{ ref: "", invoiceDate: "", acceptanceDate: "", agreedDate: "", amount: "", paidDate: "" }],
      party: { category: "micro" }
    };
  }

  function example() {
    return {
      asOf: "2024-06-30",
      rates: S.rbiRows(),
      rateRule: "days",
      invoices: [
        { ref: "INV-0412", invoiceDate: "2024-01-01", acceptanceDate: "", agreedDate: "", amount: "1,00,000", paidDate: "2024-03-26" },
        { ref: "INV-0431", invoiceDate: "2024-01-20", acceptanceDate: "", agreedDate: "2024-04-30", amount: "2,36,000", paidDate: "" },
        { ref: "INV-0450", invoiceDate: "2024-02-05", acceptanceDate: "2024-02-08", agreedDate: "2024-03-01", amount: "59,000", paidDate: "2024-02-28" }
      ],
      party: {
        supplierName: "Example Precision Works", udyam: "UDYAM-XX-00-0000000", category: "micro",
        supplierAddress: "Plot 00, Industrial Estate", buyerName: "Example Buyer Pvt Ltd", buyerGstin: "",
        buyerAddress: "", goods: "machined components", place: "",
        reminders: "Reminders were sent by email on 15-02-2024 and 15-03-2024, and a demand notice by registered post on 10-04-2024. INV-0431 remains unpaid."
      }
    };
  }

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.invoices) && Array.isArray(s.rates)) {
        s.party = s.party || {};
        return S.openSaved(s, today());
      }
    } catch (e) { /* corrupt or blocked storage: start fresh */ }
    return blank();
  }

  var state = load();
  var lastClaim = null;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage full or blocked: keep working */ }
  }

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    for (var a in attrs) if (Object.prototype.hasOwnProperty.call(attrs, a)) n.setAttribute(a, attrs[a]);
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function rmButton(label, onClick) {
    var b = el("button", { type: "button", "class": "rm", "aria-label": label }, "×");
    b.addEventListener("click", onClick);
    return b;
  }

  // ---------- invoice rows ----------
  function renderInvoices() {
    var body = $("inv-body");
    body.textContent = "";
    state.invoices.forEach(function (inv, i) {
      var tr = el("tr");
      INV_COLS.forEach(function (c) {
        var td = el("td", { "data-label": c.label });
        var inp = el("input", { type: c.type, "aria-label": c.label + " (row " + (i + 1) + ")" });
        if (c.mode) inp.setAttribute("inputmode", c.mode);
        inp.value = inv[c.k] || "";
        inp.addEventListener("input", function () { inv[c.k] = inp.value; update(); });
        td.appendChild(inp);
        tr.appendChild(td);
      });
      var td = el("td");
      td.appendChild(rmButton("Remove invoice row " + (i + 1), function () {
        state.invoices.splice(i, 1);
        if (!state.invoices.length) state.invoices.push(blank().invoices[0]);
        renderInvoices(); update();
      }));
      tr.appendChild(td);
      body.appendChild(tr);
    });
  }

  // ---------- rate rows ----------
  function renderRates() {
    var body = $("rate-body");
    body.textContent = "";
    state.rates.forEach(function (r, i) {
      var tr = el("tr");
      var from = el("input", { type: "date", "aria-label": "Bank rate effective from (row " + (i + 1) + ")" });
      from.value = r.from || "";
      var rate = el("input", { type: "text", inputmode: "decimal", "aria-label": "Bank rate percent (row " + (i + 1) + ")" });
      rate.value = r.rate || "";
      var out = el("td", { "class": "out", "data-label": "Statutory rate (3×)" });
      function paint() { var b = S.parseRate(rate.value); out.textContent = b === null ? "—" : S.fmtRate(b * 3); }
      from.addEventListener("input", function () { r.from = from.value; update(); });
      rate.addEventListener("input", function () { r.rate = rate.value; paint(); update(); });
      var t1 = el("td", { "data-label": "Effective from" }), t2 = el("td", { "data-label": "Bank rate (% p.a.)" }), t4 = el("td");
      t1.appendChild(from); t2.appendChild(rate);
      t4.appendChild(rmButton("Remove bank rate row " + (i + 1), function () {
        state.rates.splice(i, 1); renderRates(); update();
      }));
      tr.appendChild(t1); tr.appendChild(t2); tr.appendChild(out); tr.appendChild(t4);
      body.appendChild(tr);
      paint();
    });
  }

  function renderRateSources() {
    var p = $("rate-src");
    p.textContent = "Bank rates checked on " + S.fmtDateIN(S.parseDate(S.RBI_CHECKED)) + ". RBI press releases: ";
    S.RBI_RATES.forEach(function (r, i) {
      if (i) p.appendChild(document.createTextNode(", "));
      p.appendChild(el("a", { href: S.RBI_URL + r.prid }, S.fmtDateIN(S.parseDate(r.from))));
    });
    p.appendChild(document.createTextNode(". If the RBI has changed the rate since, add a row."));
  }

  // Says what is out of date in the saved rates and what the RBI rates would give. Changes nothing.
  function renderRateNote(claim) {
    var old = S.firstOutdated(claim.schedule, claim.asOf), text = [];
    if (old) {
      text.push("Your saved bank rate of " + S.fmtRate(old.own) + " has not matched the RBI rate since " + S.fmtDateIN(old.day) +
        ", when that was " + S.fmtRate(old.rbi) + ". The RBI rate is " + S.fmtRate(old.now.bps) + " from " + S.fmtDateIN(old.now.from) + ".");
    }
    if (state.rateRule === "month-start") {
      text.push("This saved claim charges a whole month at the rate of its first day, as the tool did before 22-12-2026. Now each rate counts for its own days.");
    }
    if (text.length) {
      var other = S.computeClaim(state.invoices, state.asOf, S.takeRbiRates(state.rates));
      if (!other.error && other.totals.interest !== claim.totals.interest) {
        text.push("With the RBI rates for their own days the interest is " + S.fmtMoney(other.totals.interest) + " instead of " + S.fmtMoney(claim.totals.interest) + ".");
      }
    }
    setText("rate-note-text", text.join(" "));
    $("rate-note").hidden = !text.length;
    return old;
  }

  // On a phone each table row is stacked, and every value shows its column's name.
  function labelCells(table) {
    var heads = table.querySelectorAll("thead th");
    table.querySelectorAll("tbody tr:not(.total)").forEach(function (tr) {
      for (var i = 0; i < tr.children.length; i++) tr.children[i].setAttribute("data-label", heads[i].textContent);
    });
  }

  // ---------- parties ----------
  function bindParties() {
    PARTY.forEach(function (k) {
      var n = $("p-" + k);
      n.value = state.party[k] || (k === "category" ? "micro" : "");
      n.addEventListener("input", function () { state.party[k] = n.value; update(); });
    });
    var asof = $("asof");
    asof.value = state.asOf || "";
    asof.addEventListener("input", function () { state.asOf = asof.value; update(); });
  }

  // ---------- results ----------
  function setText(id, t) { $(id).textContent = t; }

  function showErrors(list) {
    var box = $("errors");
    box.textContent = "";
    if (!list.length) { box.hidden = true; return; }
    var ul = el("ul");
    list.forEach(function (e) { ul.appendChild(el("li", {}, e)); });
    box.appendChild(ul);
    box.hidden = false;
  }

  function renderAnnex(claim) {
    var body = $("annex-body");
    body.textContent = "";
    claim.rows.forEach(function (r) {
      var tr = el("tr");
      tr.appendChild(el("td", {}, r.ref || "—"));
      tr.appendChild(el("td", {}, S.fmtDateIN(r.invoiceDay)));
      tr.appendChild(el("td", {}, S.fmtDateIN(r.due)));
      tr.appendChild(el("td", { "class": "basis" }, r.basis));
      tr.appendChild(el("td", {}, S.fmtDateIN(r.end) + (r.paid ? " (paid)" : " (unpaid)")));
      tr.appendChild(el("td", { "class": "num" + (r.delayed ? " late" : "") }, String(r.days)));
      tr.appendChild(el("td", { "class": "num" }, S.fmtMoney(r.amount)));
      tr.appendChild(el("td", { "class": "num" }, S.fmtMoney(r.outstanding)));
      tr.appendChild(el("td", { "class": "num" }, S.fmtMoney(r.interest)));
      body.appendChild(tr);
    });
    var t = claim.totals, tr2 = el("tr", { "class": "total" });
    tr2.appendChild(el("td", { colspan: "6" }, "Total"));
    tr2.appendChild(el("td", { "class": "num", "data-label": "Amount" }, S.fmtMoney(t.amount)));
    tr2.appendChild(el("td", { "class": "num", "data-label": "Unpaid" }, S.fmtMoney(t.principalOutstanding)));
    tr2.appendChild(el("td", { "class": "num", "data-label": "Interest" }, S.fmtMoney(t.interest)));
    body.appendChild(tr2);
    labelCells($("annex"));
  }

  function renderWorkings(claim) {
    var box = $("workings");
    box.textContent = "";
    var any = false;
    claim.rows.forEach(function (r) {
      if (!r.rests.length) return;
      any = true;
      var d = el("details", { "class": "work" });
      d.appendChild(el("summary", {}, (r.ref || "Invoice") + " — " + r.days + " days late, interest " + S.fmtMoney(r.interest)));
      var wrap = el("div", { "class": "tablewrap" });
      var tbl = el("table", { "class": "breakdown" });
      var hr = el("tr");
      ["Period", "Days", "Opening balance", "Rate (3 × bank)", "Interest", "Closing balance"].forEach(function (h, i) {
        hr.appendChild(el("th", { scope: "col", "class": i ? "num" : "" }, h));
      });
      var th = el("thead"); th.appendChild(hr); tbl.appendChild(th);
      var tb = el("tbody");
      r.rests.forEach(function (x) {
        var tr = el("tr");
        tr.appendChild(el("td", {}, S.fmtDateIN(x.from) + " to " + S.fmtDateIN(x.to) + (x.kind === "month" ? " · monthly rest" : " · part month")));
        tr.appendChild(el("td", { "class": "num" }, String(x.days)));
        tr.appendChild(el("td", { "class": "num" }, S.fmtMoney(x.opening)));
        tr.appendChild(el("td", { "class": "num" }, S.rateText(x.rates, 3) + (x.kind === "month" ? " ÷ 12" : " × " + x.days + "/365")));
        tr.appendChild(el("td", { "class": "num" }, S.fmtMoney(x.interest)));
        tr.appendChild(el("td", { "class": "num" }, S.fmtMoney(x.closing)));
        tb.appendChild(tr);
      });
      tbl.appendChild(tb); labelCells(tbl); wrap.appendChild(tbl); d.appendChild(wrap);
      box.appendChild(d);
    });
    if (!any) box.appendChild(el("p", { "class": "help" }, "No invoice is past its statutory due date, so there are no interest workings."));
  }

  function update() {
    save();
    var claim = S.computeClaim(state.invoices, state.asOf, state.rates, state.rateRule === "month-start");
    if (claim.error) {
      lastClaim = null;
      $("rate-note").hidden = true;
      showErrors([claim.error]);
      ["r-claim", "r-sub", "r-count", "r-amount", "r-principal", "r-interest", "r-total", "r-asof"].forEach(function (id) { setText(id, "—"); });
      $("annex-body").textContent = ""; $("workings").textContent = "";
      $("narrative").value = ""; setText("narrative-print", "");
      return;
    }
    lastClaim = claim;
    showErrors(claim.errors);
    var old = renderRateNote(claim);
    var t = claim.totals;
    setText("r-asof", S.fmtDateIN(claim.asOf));
    setText("r-claim", S.fmtMoney(t.claim));
    setText("r-sub", t.delayedCount + " of " + claim.rows.length + " invoice(s) paid or still unpaid after the §15 due date" +
      (old ? ". The bank rate used is out of date since " + S.fmtDateIN(old.day) + ": see section 2, RBI bank rate" : ""));
    setText("r-count", String(claim.rows.length));
    setText("r-amount", S.fmtMoney(t.amount));
    setText("r-principal", S.fmtMoney(t.principalOutstanding));
    setText("r-interest", S.fmtMoney(t.interest));
    setText("r-total", S.fmtMoney(t.claim));
    renderAnnex(claim);
    renderWorkings(claim);
    var text = claim.rows.length ? S.narrative(claim, state.party) : "";
    $("narrative").value = text;
    setText("narrative-print", text);
  }

  function status(msg) {
    setText("status", msg);
    setTimeout(function () { if ($("status").textContent === msg) setText("status", ""); }, 3000);
  }

  function download(name, text) {
    var url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    var a = el("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function rerenderAll() {
    renderInvoices(); renderRates();
    PARTY.forEach(function (k) { $("p-" + k).value = state.party[k] || (k === "category" ? "micro" : ""); });
    $("asof").value = state.asOf || "";
    update();
  }

  $("add-inv").addEventListener("click", function () { state.invoices.push(blank().invoices[0]); renderInvoices(); update(); });
  $("add-rate").addEventListener("click", function () { state.rates.push({ from: "", rate: "" }); renderRates(); update(); });
  $("take-rates").addEventListener("click", function () {
    state.rates = S.takeRbiRates(state.rates);
    state.rateRule = "days";
    renderRates(); update(); status("The RBI bank rates are in use.");
  });
  $("copy").addEventListener("click", function () {
    var ta = $("narrative");
    if (!ta.value) { status("Nothing to copy yet."); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value).then(function () { status("Narrative copied."); },
        function () { ta.select(); status("Select-all done — press Ctrl/⌘+C to copy."); });
    } else { ta.select(); status("Select-all done — press Ctrl/⌘+C to copy."); }
  });
  $("csv-a").addEventListener("click", function () {
    if (!lastClaim || !lastClaim.rows.length) { status("Add at least one valid invoice first."); return; }
    download("annexure-a-invoice-claim-" + S.fmtDate(lastClaim.asOf) + ".csv", S.annexureCSV(lastClaim));
  });
  $("csv-b").addEventListener("click", function () {
    if (!lastClaim || !lastClaim.rows.length) { status("Add at least one valid invoice first."); return; }
    download("annexure-b-interest-workings-" + S.fmtDate(lastClaim.asOf) + ".csv", S.workingsCSV(lastClaim));
  });
  $("print").addEventListener("click", function () { window.print(); });
  window.addEventListener("beforeprint", function () {
    var ds = document.querySelectorAll("details.work");
    for (var i = 0; i < ds.length; i++) ds[i].open = true;
  });
  $("example").addEventListener("click", function () {
    if (state.invoices.some(function (inv) { return inv.ref || inv.amount; }) &&
      !window.confirm("Replace the claim you entered with the made-up example?")) return;
    state = example(); rerenderAll(); status("Example loaded.");
  });
  $("clear").addEventListener("click", function () {
    if (!window.confirm("Clear all invoices, rates and party details from this browser?")) return;
    state = blank(); rerenderAll(); status("Cleared.");
  });

  renderInvoices();
  renderRates();
  renderRateSources();
  bindParties();
  update();
})();
