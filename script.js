// =====================================================
// SpendSmart v2 – Expense Tracker
// Plain JavaScript, no libraries.
// Transactions are stored in MongoDB through our Node/Express API.
// Small per-browser settings (budget, theme) stay in localStorage.
// =====================================================

// ---------- 1. Config ----------
const CURRENCY = "₹"; // change to "$", "€", etc.
const STORAGE_KEY = "spendsmart.v1";
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const CATEGORIES = {
  expense: ["Food", "Transport", "Shopping", "Bills", "Entertainment", "Health", "Education", "Other"],
  income: ["Salary", "Freelance", "Gift", "Other"],
};

// A calm, muted palette for the chart and list dots
const CATEGORY_COLORS = {
  Food: "#d97706",
  Transport: "#2563eb",
  Shopping: "#be4b85",
  Bills: "#a16207",
  Entertainment: "#7c3aed",
  Health: "#059669",
  Education: "#0891b2",
  Other: "#64748b",
};

// Small line icons for the Edit / Delete buttons (constant strings, safe to use as HTML)
const SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const ICON_EDIT = `<svg ${SVG_ATTRS}><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const ICON_DELETE = `<svg ${SVG_ATTRS}><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>`;

// One-tap shortcuts shown above the form
const QUICK_ADD = [
  { label: "Lunch", type: "expense", title: "Lunch", category: "Food" },
  { label: "Coffee", type: "expense", title: "Coffee", category: "Food" },
  { label: "Commute", type: "expense", title: "Commute", category: "Transport" },
  { label: "Movie", type: "expense", title: "Movie", category: "Entertainment" },
  { label: "Shopping", type: "expense", title: "Shopping", category: "Shopping" },
  { label: "Salary", type: "income", title: "Salary", category: "Salary" },
];

// ---------- 2. State ----------
let state = { transactions: [], budget: 0, theme: null };
let editingId = null;       // id being edited (null = adding)
let lastAddedId = null;     // used to highlight a new row
let animateAllRows = true;  // stagger-animate the list on first load

// ---------- 3. DOM references ----------
const $ = (id) => document.getElementById(id);
const els = {
  form: $("txForm"), formTitle: $("formTitle"), title: $("title"), amount: $("amount"),
  date: $("date"), category: $("category"), formError: $("formError"),
  submitBtn: $("submitBtn"), cancelEdit: $("cancelEdit"), quickChips: $("quickChips"),
  budgetForm: $("budgetForm"), budgetInput: $("budgetInput"), budgetBar: $("budgetBar"), budgetText: $("budgetText"),
  filterMonth: $("filterMonth"), allTime: $("allTime"), filterType: $("filterType"),
  filterCategory: $("filterCategory"), filterSort: $("filterSort"), search: $("search"),
  balance: $("balance"), totalIncome: $("totalIncome"), totalExpense: $("totalExpense"),
  insights: $("insights"), chart: $("chart"), legend: $("legend"), trend: $("trend"),
  txList: $("txList"), emptyState: $("emptyState"),
  exportBtn: $("exportBtn"), clearBtn: $("clearBtn"),
  themeToggle: $("themeToggle"), greeting: $("greeting"),
  tooltip: $("tooltip"), toasts: $("toasts"),
};

// ---------- 4. Helpers ----------
const pad = (n) => String(n).padStart(2, "0");

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function formatMoney(n) {
  const sign = n < 0 ? "-" : "";
  return sign + CURRENCY + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function currentMonth() {
  return todayISO().slice(0, 7);
}

function selectedType() {
  return document.querySelector('input[name="type"]:checked').value;
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Runs cb(progress) from 0 to 1 over `duration` ms with an ease-out curve
function animate(duration, cb) {
  if (reduceMotion) return cb(1);
  const start = performance.now();
  (function frame(now) {
    const p = Math.min((now - start) / duration, 1);
    cb(1 - Math.pow(1 - p, 3));
    if (p < 1) requestAnimationFrame(frame);
  })(start);
}

// Smoothly counts a number up/down inside an element
function animateNumber(el, to) {
  const from = el._val ?? 0;
  el._val = to;
  el._anim = (el._anim || 0) + 1;
  const id = el._anim;
  if (from === to) return void (el.textContent = formatMoney(to));
  animate(600, (p) => {
    if (id === el._anim) el.textContent = formatMoney(from + (to - from) * p);
  });
}

// ---------- 5. Storage ----------
const API_URL = "http://localhost:3000/api/transactions";

// Talks to our server. Returns the parsed JSON (or null for "204 No Content").
async function api(method, path = "", body) {
  const res = await fetch(API_URL + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let message = "Request failed";
    try {
      message = (await res.json()).error || message;
    } catch { }
    throw new Error(message);
  }
  return res.status === 204 ? null : res.json();
}

// Runs an API action; on failure shows a message and returns null instead of crashing.
async function safely(action) {
  try {
    return await action();
  } catch (err) {
    showToast(err instanceof TypeError ? "Cannot reach the server. Is it running?" : err.message);
    return null;
  }
}

async function loadTransactions() {
  const list = await safely(() => api("GET"));
  if (list) state.transactions = list;
}

// Budget and theme are personal settings for this browser, so they stay in localStorage
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ budget: state.budget, theme: state.theme }));
  } catch (err) {
    console.warn("Could not save to localStorage:", err);
  }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      state.budget = Number(data.budget) || 0;
      state.theme = data.theme || null;
    }
  } catch (err) {
    console.warn("Could not read saved settings, starting fresh:", err);
  }
}

// ---------- 6. Derived data ----------
function getMonthTransactions() {
  const month = els.filterMonth.value;
  return state.transactions.filter((t) => !month || t.date.startsWith(month));
}

function getVisibleTransactions() {
  const type = els.filterType.value;
  const category = els.filterCategory.value;
  const sort = els.filterSort.value;
  const q = els.search.value.trim().toLowerCase();

  return getMonthTransactions()
    .filter((t) => type === "all" || t.type === type)
    .filter((t) => category === "all" || t.category === category)
    .filter((t) => !q || t.title.toLowerCase().includes(q))
    .sort((a, b) => {
      if (sort === "oldest") return a.date.localeCompare(b.date) || a.createdAt - b.createdAt;
      if (sort === "high") return b.amount - a.amount;
      if (sort === "low") return a.amount - b.amount;
      return b.date.localeCompare(a.date) || b.createdAt - a.createdAt;
    });
}

function sumBy(list, type) {
  return list.filter((t) => t.type === type).reduce((total, t) => total + t.amount, 0);
}

function expenseTotalsByCategory(list) {
  const totals = {};
  list.filter((t) => t.type === "expense").forEach((t) => (totals[t.category] = (totals[t.category] || 0) + t.amount));
  return Object.entries(totals).sort((a, b) => b[1] - a[1]);
}

function monthExpenses(monthKey) {
  return sumBy(state.transactions.filter((t) => t.date.startsWith(monthKey)), "expense");
}

// ---------- 7. Rendering ----------
function render() {
  renderSummary();
  renderBudget();
  renderInsights();
  renderChart();
  renderTrend();
  renderList();
}

function renderSummary() {
  const list = getMonthTransactions();
  const income = sumBy(list, "income");
  const expense = sumBy(list, "expense");
  animateNumber(els.totalIncome, income);
  animateNumber(els.totalExpense, expense);
  animateNumber(els.balance, income - expense);
}

function renderBudget() {
  els.budgetBar.className = "";
  els.budgetBar.style.width = "0%";

  if (!state.budget) {
    els.budgetText.textContent = "No budget set.";
    return;
  }
  if (!els.filterMonth.value) {
    els.budgetText.textContent = "Pick a month to compare against your budget.";
    return;
  }

  const spent = sumBy(getMonthTransactions(), "expense");
  const pct = (spent / state.budget) * 100;
  // tiny delay so the bar animates from 0 on each render
  requestAnimationFrame(() => (els.budgetBar.style.width = Math.min(pct, 100) + "%"));
  if (pct >= 100) els.budgetBar.classList.add("over");
  else if (pct >= 80) els.budgetBar.classList.add("warn");

  const left = state.budget - spent;
  els.budgetText.textContent =
    left >= 0
      ? `${formatMoney(spent)} of ${formatMoney(state.budget)} spent (${Math.round(pct)}%) · ${formatMoney(left)} left`
      : `Over budget by ${formatMoney(-left)} (${formatMoney(spent)} of ${formatMoney(state.budget)})`;
}

function renderInsights() {
  const list = getMonthTransactions();
  const month = els.filterMonth.value;
  const income = sumBy(list, "income");
  const expense = sumBy(list, "expense");
  const tips = [];

  const cats = expenseTotalsByCategory(list);
  if (cats.length) {
    const [cat, val] = cats[0];
    tips.push(`<b>${cat}</b> is your largest expense (${Math.round((val / expense) * 100)}% of spending)`);
  }

  if (income > 0) {
    const rate = Math.round(((income - expense) / income) * 100);
    tips.push(rate >= 0 ? `Savings rate: <b>${rate}%</b> of income` : `Spending is above income this period`);
  }

  if (month) {
    const [y, m] = month.split("-").map(Number);
    const prev = new Date(y, m - 2, 1);
    const prevExpense = monthExpenses(`${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`);
    if (prevExpense > 0 && expense > 0) {
      const change = Math.round(((expense - prevExpense) / prevExpense) * 100);
      tips.push(
        change <= 0
          ? `Spending is <b>${Math.abs(change)}% lower</b> than last month`
          : `Spending is <b>${change}% higher</b> than last month`
      );
    }
    if (expense > 0) {
      const days = month === currentMonth() ? new Date().getDate() : new Date(y, m, 0).getDate();
      tips.push(`Average spend: <b>${formatMoney(expense / days)}</b> per day`);
    }
  }

  els.insights.innerHTML = "";
  if (!tips.length) tips.push("Add a few transactions to see insights.");
  tips.forEach((html) => {
    const div = document.createElement("div");
    div.className = "insight";
    div.innerHTML = html; // safe: built only from our own strings and numbers
    els.insights.appendChild(div);
  });
}

function renderList() {
  const list = getVisibleTransactions();
  els.txList.innerHTML = "";
  els.emptyState.classList.toggle("hidden", list.length > 0);

  list.forEach((t, i) => {
    const li = document.createElement("li");
    li.className = `tx ${t.type}`;
    if (t.id === lastAddedId) li.classList.add("flash");
    else if (animateAllRows) {
      li.classList.add("enter");
      li.style.animationDelay = Math.min(i, 12) * 35 + "ms";
    }

    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.style.background = t.type === "income" ? cssVar("--income") : CATEGORY_COLORS[t.category] || CATEGORY_COLORS.Other;

    const info = document.createElement("div");
    info.className = "info";
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = t.title; // textContent (not innerHTML) prevents XSS
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${t.category} · ${formatDate(t.date)}`;
    info.append(title, meta);

    const amount = document.createElement("div");
    amount.className = "amount";
    amount.textContent = (t.type === "expense" ? "-" : "+") + formatMoney(t.amount);

    const edit = document.createElement("button");
    edit.className = "icon-btn";
    edit.title = "Edit";
    edit.setAttribute("aria-label", "Edit");
    edit.innerHTML = ICON_EDIT;
    edit.addEventListener("click", () => startEdit(t.id));

    const del = document.createElement("button");
    del.className = "icon-btn delete";
    del.title = "Delete";
    del.setAttribute("aria-label", "Delete");
    del.innerHTML = ICON_DELETE;
    del.addEventListener("click", () => deleteTransaction(t.id));

    li.append(avatar, info, amount, edit, del);
    els.txList.appendChild(li);
  });

  lastAddedId = null;
  animateAllRows = false;
}

// ---------- 7a. Donut chart (interactive) ----------
const DONUT = { size: 240, cx: 120, cy: 120, r: 86, lw: 28 };
const donut = { entries: [], total: 0, hover: -1, progress: 1, sig: "", anim: 0 };

function renderChart() {
  const entries = expenseTotalsByCategory(getMonthTransactions());
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const sig = JSON.stringify(entries);

  donut.entries = entries;
  donut.total = total;
  if (donut.hover >= entries.length) donut.hover = -1;

  // Legend (click to filter by that category)
  els.legend.innerHTML = "";
  entries.forEach(([cat, value], i) => {
    const li = document.createElement("li");
    if (els.filterCategory.value === cat) li.classList.add("active");
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = CATEGORY_COLORS[cat] || CATEGORY_COLORS.Other;
    const name = document.createElement("span");
    name.textContent = `${cat} (${Math.round((value / total) * 100)}%)`;
    const amt = document.createElement("span");
    amt.className = "amt";
    amt.textContent = formatMoney(value);
    li.append(dot, name, amt);
    li.addEventListener("mouseenter", () => { donut.hover = i; drawDonut(); });
    li.addEventListener("mouseleave", () => { donut.hover = -1; drawDonut(); });
    li.addEventListener("click", () => toggleCategoryFilter(cat));
    els.legend.appendChild(li);
  });

  if (sig !== donut.sig) {
    donut.sig = sig;
    const id = ++donut.anim;
    animate(700, (p) => {
      if (id !== donut.anim) return;
      donut.progress = p;
      drawDonut();
    });
  } else {
    drawDonut();
  }
}

function drawDonut() {
  const { size, cx, cy, r, lw } = DONUT;
  const dpr = window.devicePixelRatio || 1;
  const canvas = els.chart;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.textAlign = "center";

  const { entries, total, hover, progress } = donut;
  const text = cssVar("--text");
  const muted = cssVar("--muted");

  if (!total) {
    ctx.strokeStyle = cssVar("--border");
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.font = "14px system-ui, sans-serif";
    ctx.fillText("No expenses yet", cx, cy + 5);
    return;
  }

  const limit = -Math.PI / 2 + progress * Math.PI * 2; // how far the intro animation has swept
  let start = -Math.PI / 2;
  entries.forEach(([cat, val], i) => {
    const angle = (val / total) * Math.PI * 2;
    const end = Math.min(start + angle, limit) - (entries.length > 1 ? 0.025 : 0);
    if (end > start) {
      ctx.globalAlpha = hover < 0 || hover === i ? 1 : 0.35;
      ctx.lineWidth = hover === i ? lw + 8 : lw;
      ctx.strokeStyle = CATEGORY_COLORS[cat] || CATEGORY_COLORS.Other;
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, end);
      ctx.stroke();
    }
    start += angle;
  });
  ctx.globalAlpha = 1;

  // Centre text
  if (hover >= 0 && entries[hover]) {
    const [cat, val] = entries[hover];
    ctx.fillStyle = muted;
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText(cat, cx, cy - 10);
    ctx.fillStyle = text;
    ctx.font = "bold 19px system-ui, sans-serif";
    ctx.fillText(formatMoney(val), cx, cy + 14);
    ctx.fillStyle = muted;
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillText(`${Math.round((val / total) * 100)}% of spending`, cx, cy + 33);
  } else {
    ctx.fillStyle = muted;
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText("Total spent", cx, cy - 8);
    ctx.fillStyle = text;
    ctx.font = "bold 19px system-ui, sans-serif";
    ctx.fillText(formatMoney(total), cx, cy + 16);
  }
}

// Which slice is under the mouse? (null/-1 if none)
function donutHit(e) {
  const rect = els.chart.getBoundingClientRect();
  const scale = DONUT.size / rect.width;
  const dx = (e.clientX - rect.left) * scale - DONUT.cx;
  const dy = (e.clientY - rect.top) * scale - DONUT.cy;
  const dist = Math.hypot(dx, dy);
  if (!donut.total || Math.abs(dist - DONUT.r) > DONUT.lw / 2 + 4) return -1;

  let angle = Math.atan2(dy, dx) + Math.PI / 2; // 0 at 12 o'clock
  if (angle < 0) angle += Math.PI * 2;
  let acc = 0;
  for (let i = 0; i < donut.entries.length; i++) {
    acc += (donut.entries[i][1] / donut.total) * Math.PI * 2;
    if (angle <= acc) return i;
  }
  return -1;
}

function toggleCategoryFilter(cat) {
  els.filterCategory.value = els.filterCategory.value === cat ? "all" : cat;
  render();
}

// ---------- 7b. Bar chart: last 6 months (interactive) ----------
const trend = { data: [], hover: -1, progress: 1, sig: "", anim: 0, geo: null };

function getTrendData() {
  const base = els.filterMonth.value || currentMonth();
  const [y, m] = base.split("-").map(Number);
  const out = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    const list = state.transactions.filter((t) => t.date.startsWith(key));
    out.push({
      key,
      label: d.toLocaleDateString("en-IN", { month: "short" }),
      full: d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
      income: sumBy(list, "income"),
      expense: sumBy(list, "expense"),
    });
  }
  return out;
}

function renderTrend() {
  const data = getTrendData();
  const sig = JSON.stringify(data.map((d) => [d.key, d.income, d.expense]));
  trend.data = data;
  if (sig !== trend.sig) {
    trend.sig = sig;
    const id = ++trend.anim;
    animate(700, (p) => {
      if (id !== trend.anim) return;
      trend.progress = p;
      drawTrend();
    });
  } else {
    drawTrend();
  }
}

function drawTrend() {
  const wrap = els.trend.parentElement;
  const w = Math.max(wrap.clientWidth, 260);
  const h = 230;
  const dpr = window.devicePixelRatio || 1;
  const canvas = els.trend;
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const padL = 8, padR = 8, padT = 14, padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const base = padT + plotH;
  const { data, hover, progress } = trend;
  const gw = plotW / data.length;
  trend.geo = { padL, gw, count: data.length };

  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  const selected = els.filterMonth.value;

  // grid lines
  ctx.strokeStyle = cssVar("--border");
  ctx.lineWidth = 1;
  [0, 0.5, 1].forEach((f) => {
    const y = base - f * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
  });

  const bar = (x, y, bw, bh, color) => {
    if (bh <= 0) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, [5, 5, 0, 0]);
    else ctx.rect(x, y, bw, bh);
    ctx.fill();
  };

  data.forEach((d, i) => {
    const gx = padL + i * gw;
    if (i === hover || d.key === selected) {
      ctx.fillStyle = i === hover ? "rgba(100,116,139,0.16)" : "rgba(100,116,139,0.09)";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(gx + 3, padT - 6, gw - 6, plotH + 6, 10);
      else ctx.rect(gx + 3, padT - 6, gw - 6, plotH + 6);
      ctx.fill();
    }

    const bw = Math.min(22, gw * 0.28);
    const x1 = gx + gw / 2 - bw - 2;
    const x2 = gx + gw / 2 + 2;
    const hi = d.income ? Math.max(2, (d.income / max) * plotH * progress) : 0;
    const he = d.expense ? Math.max(2, (d.expense / max) * plotH * progress) : 0;
    bar(x1, base - hi, bw, hi, cssVar("--income"));
    bar(x2, base - he, bw, he, cssVar("--expense"));

    ctx.fillStyle = d.key === selected ? cssVar("--primary") : cssVar("--muted");
    ctx.font = (d.key === selected ? "bold " : "") + "12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(d.label, gx + gw / 2, h - 10);
  });
}

function trendHit(e) {
  if (!trend.geo) return -1;
  const rect = els.trend.getBoundingClientRect();
  const x = e.clientX - rect.left - trend.geo.padL;
  const i = Math.floor(x / trend.geo.gw);
  return i >= 0 && i < trend.geo.count ? i : -1;
}

// ---------- 8. Tooltip and toast ----------
function showTip(html, x, y) {
  els.tooltip.innerHTML = html;
  els.tooltip.classList.add("show");
  const left = Math.min(x + 14, window.innerWidth - els.tooltip.offsetWidth - 8);
  els.tooltip.style.left = left + "px";
  els.tooltip.style.top = y + 14 + "px";
}
function hideTip() {
  els.tooltip.classList.remove("show");
}

function showToast(message, actionLabel, onAction) {
  const toast = document.createElement("div");
  toast.className = "toast";
  const span = document.createElement("span");
  span.textContent = message;
  toast.appendChild(span);

  const close = () => {
    toast.classList.add("out");
    setTimeout(() => toast.remove(), 300);
  };
  if (actionLabel) {
    const btn = document.createElement("button");
    btn.textContent = actionLabel;
    btn.addEventListener("click", () => { onAction(); close(); });
    toast.appendChild(btn);
  }
  els.toasts.appendChild(toast);
  setTimeout(close, 5000);
}

// ---------- 9. Dropdowns & quick chips ----------
function fillCategorySelect() {
  els.category.innerHTML = "";
  CATEGORIES[selectedType()].forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c;
    els.category.appendChild(opt);
  });
}

function fillFilterCategories() {
  const all = [...new Set([...CATEGORIES.expense, ...CATEGORIES.income])];
  els.filterCategory.innerHTML = '<option value="all">All</option>';
  all.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c;
    els.filterCategory.appendChild(opt);
  });
}

function buildQuickChips() {
  QUICK_ADD.forEach((q) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = q.label;
    btn.addEventListener("click", () => {
      document.querySelector(`input[name="type"][value="${q.type}"]`).checked = true;
      fillCategorySelect();
      els.title.value = q.title;
      els.category.value = q.category;
      els.amount.focus();
    });
    els.quickChips.appendChild(btn);
  });
}

// ---------- 10. Add / edit / delete ----------
function showError(msg) {
  els.formError.textContent = msg;
}

function resetForm() {
  editingId = null;
  els.form.reset();
  els.date.value = todayISO();
  fillCategorySelect();
  showError("");
  els.formTitle.textContent = "Add transaction";
  els.submitBtn.textContent = "Add";
  els.cancelEdit.classList.add("hidden");
}

function budgetPercent() {
  if (!state.budget || !els.filterMonth.value) return null;
  return (sumBy(getMonthTransactions(), "expense") / state.budget) * 100;
}

async function handleSubmit(e) {
  e.preventDefault();

  const title = els.title.value.trim();
  const amount = parseFloat(els.amount.value);
  const date = els.date.value;

  if (!title) return showError("Please enter a title.");
  if (!(amount > 0)) return showError("Amount must be greater than 0.");
  if (!date) return showError("Please pick a date.");

  const data = {
    type: selectedType(),
    title,
    amount: Math.round(amount * 100) / 100,
    category: els.category.value,
    date,
  };

  const wasEditing = !!editingId;
  const before = budgetPercent();

  // Send to the server (PUT = update, POST = create)
  els.submitBtn.disabled = true;
  const saved = await safely(() => (wasEditing ? api("PUT", "/" + editingId, data) : api("POST", "", data)));
  els.submitBtn.disabled = false;
  if (!saved) return; // an error message was shown; keep the form so nothing is lost

  if (wasEditing) {
    const i = state.transactions.findIndex((t) => t.id === saved.id);
    if (i >= 0) state.transactions[i] = saved;
    showToast("Transaction updated");
  } else {
    state.transactions.push(saved);
    lastAddedId = saved.id;
    if (els.filterMonth.value && !saved.date.startsWith(els.filterMonth.value)) {
      els.filterMonth.value = saved.date.slice(0, 7); // jump to the month of the new entry
    }
  }

  resetForm();
  render();

  if (!wasEditing) {
    if (data.type === "income") {
      showToast(`Income added: +${formatMoney(data.amount)}`);
    } else {
      const after = budgetPercent();
      if (after !== null && after >= 100) showToast("You are over your monthly budget");
      else if (after !== null && after >= 80 && (before === null || before < 80)) showToast("You have used 80% of your monthly budget");
      else showToast(`Expense added: -${formatMoney(data.amount)}`);
    }
  }
}

function startEdit(id) {
  const tx = state.transactions.find((t) => t.id === id);
  if (!tx) return;
  editingId = id;

  document.querySelector(`input[name="type"][value="${tx.type}"]`).checked = true;
  fillCategorySelect();
  els.title.value = tx.title;
  els.amount.value = tx.amount;
  els.date.value = tx.date;
  els.category.value = tx.category;

  els.formTitle.textContent = "Edit transaction";
  els.submitBtn.textContent = "Update";
  els.cancelEdit.classList.remove("hidden");
  showError("");
  els.form.scrollIntoView({ behavior: "smooth", block: "center" });
  els.title.focus();
}

async function deleteTransaction(id) {
  const removed = state.transactions.find((t) => t.id === id);
  if (!removed) return;

  const ok = await safely(async () => {
    await api("DELETE", "/" + id);
    return true;
  });
  if (!ok) return;

  state.transactions = state.transactions.filter((t) => t.id !== id);
  if (editingId === id) resetForm();
  render();

  // Undo re-creates the transaction on the server (it gets a new id)
  showToast(`Deleted \u201c${removed.title}\u201d`, "Undo", async () => {
    const { type, title, amount, category, date } = removed;
    const restored = await safely(() => api("POST", "", { type, title, amount, category, date }));
    if (restored) {
      state.transactions.push(restored);
      render();
    }
  });
}

// ---------- 11. Budget, CSV, sample data, theme ----------
function handleBudget(e) {
  e.preventDefault();
  const value = parseFloat(els.budgetInput.value);
  state.budget = value > 0 ? value : 0;
  save();
  renderBudget();
  showToast(state.budget ? `Budget set to ${formatMoney(state.budget)}` : "Budget cleared");
}

function exportCSV() {
  const rows = [["Date", "Type", "Title", "Category", "Amount"]];
  getVisibleTransactions().forEach((t) => rows.push([t.date, t.type, t.title, t.category, t.amount]));
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "spendsmart-transactions.csv";
  a.click();
  URL.revokeObjectURL(url);
}

async function clearAll() {
  if (!state.transactions.length) return;
  if (!confirm("This will delete ALL transactions from the database. Continue?")) return;

  const ok = await safely(async () => {
    await api("DELETE");
    return true;
  });
  if (!ok) return;

  state.transactions = [];
  resetForm();
  render();
  showToast("All transactions deleted");
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  els.themeToggle.textContent = theme === "dark" ? "Light" : "Dark";
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  state.theme = next;
  applyTheme(next);
  save();
  drawDonut(); // canvases read theme colours, so redraw them
  drawTrend();
}

function setGreeting() {
  const h = new Date().getHours();
  const word = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  els.greeting.textContent = `${word}. Here is your spending overview.`;
}

// ---------- 12. Wire up events & start ----------
async function init() {
  load();

  applyTheme(state.theme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  setGreeting();
  fillFilterCategories();
  buildQuickChips();
  els.filterMonth.value = currentMonth();
  els.budgetInput.value = state.budget || "";
  resetForm();

  els.form.addEventListener("submit", handleSubmit);
  els.cancelEdit.addEventListener("click", resetForm);
  document.querySelectorAll('input[name="type"]').forEach((r) => r.addEventListener("change", fillCategorySelect));
  els.budgetForm.addEventListener("submit", handleBudget);

  els.filterMonth.addEventListener("input", render);
  els.filterType.addEventListener("change", render);
  els.filterCategory.addEventListener("change", render);
  els.filterSort.addEventListener("change", renderList);
  els.search.addEventListener("input", renderList);
  els.allTime.addEventListener("click", () => { els.filterMonth.value = ""; render(); });

  els.exportBtn.addEventListener("click", exportCSV);
  els.clearBtn.addEventListener("click", clearAll);
  els.themeToggle.addEventListener("click", toggleTheme);

  // Donut: hover + click
  els.chart.addEventListener("mousemove", (e) => {
    const i = donutHit(e);
    els.chart.style.cursor = i >= 0 ? "pointer" : "default";
    if (i !== donut.hover) { donut.hover = i; drawDonut(); }
  });
  els.chart.addEventListener("mouseleave", () => { donut.hover = -1; drawDonut(); });
  els.chart.addEventListener("click", (e) => {
    const i = donutHit(e);
    if (i >= 0) toggleCategoryFilter(donut.entries[i][0]);
  });

  // Bar chart: hover tooltip + click to jump to that month
  els.trend.addEventListener("mousemove", (e) => {
    const i = trendHit(e);
    if (i !== trend.hover) { trend.hover = i; drawTrend(); }
    if (i >= 0) {
      const d = trend.data[i];
      showTip(`<b>${d.full}</b><br>Income: ${formatMoney(d.income)}<br>Expenses: ${formatMoney(d.expense)}`, e.clientX, e.clientY);
    } else hideTip();
  });
  els.trend.addEventListener("mouseleave", () => { trend.hover = -1; hideTip(); drawTrend(); });
  els.trend.addEventListener("click", (e) => {
    const i = trendHit(e);
    if (i >= 0) { els.filterMonth.value = trend.data[i].key; render(); }
  });

  // Keyboard shortcut: "/" jumps to search
  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing) { e.preventDefault(); els.search.focus(); }
  });

  // Keep the bar chart sized to its card
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawTrend, 120);
  });

  render(); // draw the page straight away...
  await loadTransactions(); // ...then fetch the real data from the database
  animateAllRows = true;
  render();
}

init();