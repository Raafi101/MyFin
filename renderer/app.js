const NAV_ITEMS = [
  ["dashboard", "Dashboard", "Net worth, debt, liquidity, and forward projection.", "↗"],
  ["forecast", "Cash Flow", "Notebook-style checkings and savings forecast with labeled events.", "$"],
  ["portfolio", "Stocks", "Holdings breakdown, variance, scenarios, forecast, and Markowitz optimization.", "◔"],
  ["accounts", "Assets/Liabilities", "Accounts, properties, debts, and linked balances that drive net worth.", "▦"],
  ["connections", "Connections", "Plaid and provider settings.", "⚙"]
];

const EVENT_COLORS = {
  pay: "#4ade80",
  hysa: "#f8fafc",
  extra: "#fb7185",
  investment: "#2dd4bf",
  property: "#f59e0b",
  transfer: "#94a3b8"
};

const INCOME_TYPE_OPTIONS = [
  ["fixed", "Fixed amount"],
  ["apy", "APY interest"]
];
const CASH_ACCOUNT_OPTIONS = [
  ["checking", "Checking"],
  ["savings", "Savings"]
];
const CASH_CADENCE_OPTIONS = [
  ["monthly", "Monthly"],
  ["semimonthly", "Twice monthly"],
  ["weekly", "Weekly"],
  ["daily", "Daily"]
];
const TRANSFER_MODE_OPTIONS = [
  ["cashMoved", "Cash moved"],
  ["totalContribution", "Total contribution"]
];
const EXPENSE_SOURCE_OPTIONS = [
  ["fixed", "Fixed amount"],
  ["linkedCredit", "Linked credit card"]
];

const TRADING_DAYS = 252;
const MONTE_CARLO_PATHS = 1600;
const AUTO_REFRESH_MS = 60 * 1000;
const MODEL_SOURCES = [
  {
    title: "Markowitz mean-variance optimization",
    detail: "Portfolio Selection, The Journal of Finance, 1952",
    url: "https://www.jstor.org/stable/2975974"
  },
  {
    title: "Geometric Brownian motion option model",
    detail: "Black and Scholes, The Pricing of Options and Corporate Liabilities, 1973",
    url: "https://doi.org/10.1086/260062"
  },
  {
    title: "Continuous-time portfolio theory",
    detail: "Merton, An Intertemporal Capital Asset Pricing Model, 1973",
    url: "https://www.jstor.org/stable/1913811"
  },
  {
    title: "Technical indicator context",
    detail: "RSI, moving averages, MACD, and Bollinger-style bands as descriptive signals",
    url: "https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/overview"
  },
  {
    title: "Public daily price history",
    detail: "Yahoo Finance chart data first, with Stooq as a fallback when available",
    url: "https://finance.yahoo.com/"
  }
];

const state = {
  data: null,
  view: "dashboard",
  forecast: [],
  analytics: null,
  dataPath: "",
  refreshInProgress: false,
  autoRefreshTimer: null,
  sidebarCollapsed: false
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

document.addEventListener("DOMContentLoaded", init);

async function init() {
  try {
    state.data = normalizeAppData(await window.portfolioApp.loadData());
    setForecastStartDateToToday(state.data);
    state.dataPath = await window.portfolioApp.dataPath();
    $("#data-path").textContent = state.dataPath;
    $("#sync-button").addEventListener("click", refreshAll);
    $("#sidebar-toggle").addEventListener("click", toggleSidebar);
    restoreSidebarState();
    renderNav();
    render();
    startAutoRefresh();
    refreshAll({ silent: true, source: "startup" }).catch((error) => showStatus(error.message, "error"));
  } catch (error) {
    showStatus(error.message, "error");
  }
}

function normalizeAppData(data) {
  if (!data) return data;
  normalizeCashflowCollections(data);
  return data;
}

function normalizeCashflowCollections(data) {
  data.cashflow = data.cashflow || {};
  const cf = data.cashflow;
  if (!Array.isArray(cf.bills)) cf.bills = [];
  cf.bills = cf.bills.map(normalizeBillRow);
  if (!Array.isArray(cf.recurringPay)) cf.recurringPay = migrateRecurringPay(cf);
  if (!Array.isArray(cf.transfers)) cf.transfers = migrateRecurringTransfers(cf);
  cf.recurringPay = cf.recurringPay.map(normalizeRecurringPayRow);
  cf.transfers = cf.transfers.map(normalizeTransferRow);
  migrateLegacyHysaFee(cf);
  cf.bills = cf.bills.map(normalizeBillRow);
}

function setForecastStartDateToToday(data) {
  if (!data) return false;
  data.cashflow = data.cashflow || {};
  const today = localToday();
  if (data.cashflow.startDate === today) return false;
  data.cashflow.startDate = today;
  return true;
}

function migrateRecurringPay(cf) {
  const rows = [];
  const payDays = String(cf.payDays || "").trim();
  if (num(cf.pay) > 0 && payDays) {
    rows.push(normalizeRecurringPayRow({
      id: "pay_primary",
      label: "Paycheck",
      type: "fixed",
      account: "checking",
      cadence: payDays.includes(",") ? "semimonthly" : "monthly",
      schedule: payDays,
      amount: num(cf.pay),
      color: EVENT_COLORS.pay,
      enabled: true,
      overrides: ""
    }));
  }

  if (num(cf.weeklyExtra) !== 0) {
    rows.push(normalizeRecurringPayRow({
      id: "pay_weekly",
      label: "Weekly pay",
      type: "fixed",
      account: "checking",
      cadence: "weekly",
      schedule: String(num(cf.weeklyExtraWeekday, 1)),
      amount: num(cf.weeklyExtra),
      color: "#2dd4bf",
      enabled: true,
      overrides: ""
    }));
  }

  if (num(cf.monthlyExtra) !== 0) {
    rows.push(normalizeRecurringPayRow({
      id: "pay_monthly_extra",
      label: "Monthly pay",
      type: "fixed",
      account: "checking",
      cadence: "monthly",
      schedule: String(num(cf.monthlyExtraDay, 1)),
      amount: num(cf.monthlyExtra),
      color: "#22c55e",
      enabled: true,
      overrides: ""
    }));
  }

  if (num(cf.dailyExtra) !== 0) {
    rows.push(normalizeRecurringPayRow({
      id: "pay_daily_extra",
      label: "Daily pay",
      type: "fixed",
      account: "checking",
      cadence: "daily",
      schedule: "",
      amount: num(cf.dailyExtra),
      color: "#34d399",
      enabled: true,
      overrides: ""
    }));
  }

  if (num(cf.hysaApy) > 0) {
    rows.push(normalizeRecurringPayRow({
      id: "pay_hysa_interest",
      label: "HYSA interest",
      type: "apy",
      account: "savings",
      cadence: "monthly",
      schedule: String(num(cf.hysaDay, 1)),
      amount: num(cf.hysaApy),
      color: EVENT_COLORS.hysa,
      enabled: true,
      overrides: ""
    }));
  }

  return rows;
}

function migrateRecurringTransfers(cf) {
  if (num(cf.hysaContribution) > 0) {
    return [
      normalizeTransferRow({
        id: "transfer_hysa_contribution",
        label: "HYSA contribution",
        from: "checking",
        to: "savings",
        cadence: "monthly",
        schedule: String(num(cf.hysaDay, 1)),
        amount: num(cf.hysaContribution),
        amountMode: "totalContribution",
        color: EVENT_COLORS.transfer,
        enabled: true
      })
    ];
  }
  return [];
}

function normalizeRecurringPayRow(row) {
  return {
    id: row.id || crypto.randomUUID(),
    label: row.label || "Pay",
    type: row.type === "apy" ? "apy" : "fixed",
    account: row.account === "savings" ? "savings" : "checking",
    cadence: normalizedCadence(row.cadence),
    schedule: String(row.schedule ?? row.days ?? row.day ?? ""),
    amount: num(row.amount),
    color: row.color || (row.type === "apy" ? EVENT_COLORS.hysa : EVENT_COLORS.pay),
    enabled: row.enabled !== false,
    overrides: String(row.overrides || "")
  };
}

function normalizeTransferRow(row) {
  return {
    id: row.id || crypto.randomUUID(),
    label: row.label || "Transfer",
    from: row.from === "savings" ? "savings" : "checking",
    to: row.to === "checking" ? "checking" : "savings",
    cadence: normalizedCadence(row.cadence),
    schedule: String(row.schedule ?? row.day ?? ""),
    amount: num(row.amount),
    amountMode: row.amountMode === "totalContribution" ? "totalContribution" : "cashMoved",
    color: row.color || EVENT_COLORS.transfer,
    enabled: row.enabled !== false,
    overrides: String(row.overrides || "")
  };
}

function normalizeBillRow(row) {
  const linkedAccountId = String(row.linkedAccountId || "");
  const inferredSource = linkedAccountId ? "linkedCredit" : "fixed";
  const amountSource = ["fixed", "linkedCredit"].includes(row.amountSource) ? row.amountSource : inferredSource;
  return {
    id: row.id || crypto.randomUUID(),
    label: row.label || "expense",
    amount: num(row.amount),
    day: Math.max(1, Math.min(31, Math.round(num(row.day, 1)))),
    color: row.color || "#2dd4bf",
    enabled: row.enabled !== false,
    amountSource,
    linkedAccountId: amountSource === "linkedCredit" ? linkedAccountId : "",
    overrides: String(row.overrides || "")
  };
}

function normalizedCadence(value) {
  return ["monthly", "semimonthly", "weekly", "daily"].includes(value) ? value : "monthly";
}

function migrateLegacyHysaFee(cf) {
  const hysaFee = num(cf.hysaFee);
  if (hysaFee <= 0) return;
  const hasFeeRow = cf.bills.some((bill) => normalizeMatchText(bill.label).includes("hysa fee"));
  if (hasFeeRow) return;
  cf.bills.push({
    id: "bill_hysa_fee",
    label: "HYSA fee",
    amount: hysaFee,
    day: Math.max(1, Math.min(31, Math.round(num(cf.hysaDay, 1)))),
    color: "#fb7185",
    enabled: true,
    overrides: ""
  });
  cf.hysaFee = 0;
}

function renderNav() {
  const nav = $("#nav");
  nav.innerHTML = NAV_ITEMS.map(([id, label, _subtitle, icon]) => `
    <button type="button" data-view="${id}" title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">
      <span class="nav-icon">${escapeHtml(icon)}</span>
      <span class="nav-label">${escapeHtml(label)}</span>
    </button>
  `).join("");
  $$("button", nav).forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      render();
    });
  });
}

function render() {
  if (!state.data) return;
  normalizeAppData(state.data);
  state.forecast = generateForecast(state.data);
  state.analytics = computePortfolioAnalytics(state.data);

  $$("[data-view]", $("#nav")).forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.view);
  });

  const item = NAV_ITEMS.find(([id]) => id === state.view);
  $("#view-title").textContent = item ? item[1] : "MyFin";
  $("#view-subtitle").textContent = item ? item[2] : "";

  const content = $("#content");
  const views = {
    dashboard: renderDashboard,
    accounts: renderAssetsLiabilitiesView,
    forecast: renderForecastView,
    portfolio: renderPortfolioView,
    properties: renderAssetsLiabilitiesView,
    connections: renderConnectionsView
  };
  content.innerHTML = views[state.view]();
  bindViewEvents(content);
}

function showStatus(message, type = "info") {
  const status = $("#status");
  status.textContent = message;
  status.className = `status ${type === "error" ? "error" : ""}`;
  status.hidden = false;
  clearTimeout(showStatus.timeout);
  showStatus.timeout = setTimeout(() => {
    status.hidden = true;
  }, 6500);
}

function setSaveState(label) {
  $("#save-state").textContent = label;
}

async function persist(silent = false) {
  setSaveState("Saving...");
  state.data = normalizeAppData(await window.portfolioApp.saveData(state.data));
  setSaveState("Saved");
  if (!silent) showStatus("Saved locally.");
  render();
}

async function saveWithoutRender() {
  setSaveState("Saving...");
  state.data = normalizeAppData(await window.portfolioApp.saveData(state.data));
  setSaveState("Saved");
}

async function resetDemoData() {
  const ok = window.confirm("Reset MyFin back to the seeded local data?");
  if (!ok) return;
  state.data = normalizeAppData(await window.portfolioApp.resetDemo());
  showStatus("Demo data reset.");
  render();
}

function restoreSidebarState() {
  state.sidebarCollapsed = localStorage.getItem("myFinSidebarCollapsed") === "true" || localStorage.getItem("portfolioSidebarCollapsed") === "true";
  applySidebarState();
}

function toggleSidebar() {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  localStorage.setItem("myFinSidebarCollapsed", String(state.sidebarCollapsed));
  applySidebarState();
}

function applySidebarState() {
  $("#app").classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
  const toggle = $("#sidebar-toggle");
  if (toggle) {
    toggle.textContent = state.sidebarCollapsed ? "›" : "‹";
    toggle.title = state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar";
    toggle.setAttribute("aria-label", toggle.title);
  }
}

function startAutoRefresh() {
  clearInterval(state.autoRefreshTimer);
  state.autoRefreshTimer = setInterval(() => {
    refreshAll({ silent: true, source: "auto", skipIfEditing: true });
  }, AUTO_REFRESH_MS);
}

function setRefreshButtonBusy(isBusy) {
  const button = $("#sync-button");
  const label = button ? $(".button-label", button) : null;
  if (button) {
    button.disabled = isBusy;
    button.classList.toggle("is-refreshing", isBusy);
  }
  if (label) label.textContent = isBusy ? "Refreshing..." : "Refresh All";
}

function refreshStatusLabel(prefix) {
  const time = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${prefix} ${time}`;
}

function isEditingField() {
  const active = document.activeElement;
  if (!active) return false;
  if (active.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName);
}

async function refreshAll(options = {}) {
  const { silent = false, source = "manual", skipIfEditing = false } = options;
  if (skipIfEditing && isEditingField()) {
    setSaveState("Auto refresh paused while editing");
    return { skipped: true, reason: "editing" };
  }
  if (state.refreshInProgress) {
    if (!silent) showStatus("Refresh already running.");
    return { skipped: true };
  }

  state.refreshInProgress = true;
  setRefreshButtonBusy(true);

  let plaidResult = null;
  let plaidError = null;
  let marketResult = null;
  let marketError = null;
  let shouldSaveRefreshState = setForecastStartDateToToday(state.data);

  try {
    setSaveState(source === "auto" ? "Auto refreshing..." : "Refreshing...");
    if (!silent) showStatus("Refreshing Plaid accounts, balances, holdings, then market data...");

    try {
      plaidResult = await window.portfolioApp.plaidSync();
      state.data = normalizeAppData(plaidResult.data);
      shouldSaveRefreshState = setForecastStartDateToToday(state.data) || shouldSaveRefreshState;
    } catch (error) {
      plaidError = error;
    }

    try {
      marketResult = await refreshMarketData({ silent: true, renderAfter: false });
    } catch (error) {
      marketError = error;
    }

    shouldSaveRefreshState = setForecastStartDateToToday(state.data) || shouldSaveRefreshState;
    if (shouldSaveRefreshState) {
      state.data = normalizeAppData(await window.portfolioApp.saveData(state.data));
      setForecastStartDateToToday(state.data);
    }

    setSaveState("Saved");
    const shouldRender = !((source === "auto" || source === "startup") && isEditingField());
    if (shouldRender) render();
    else setSaveState("Auto refresh ready after edit");

    const parts = [];
    if (plaidResult) {
      parts.push(`Plaid: ${plaidResult.syncedAccounts} accounts, ${plaidResult.syncedHoldings} holdings`);
      if (plaidResult.errors && plaidResult.errors.length) parts.push(`Plaid notes: ${plaidResult.errors.join(" ")}`);
    } else if (plaidError) {
      parts.push(`Plaid skipped: ${plaidError.message}`);
    }

    if (marketResult) {
      parts.push(`Market data: ${marketResult.updatedHoldings} holdings updated`);
      if (marketResult.errors.length) {
        parts.push(`Market skips: ${marketResult.errors.slice(0, 3).join(" | ")}${marketResult.errors.length > 3 ? " ..." : ""}`);
      }
    } else if (marketError) {
      parts.push(`Market data skipped: ${marketError.message}`);
    }

    const hasHardIssue = plaidError || marketError || (marketResult && marketResult.errors.length && !marketResult.updatedHoldings);
    if (silent) {
      setSaveState(refreshStatusLabel(hasHardIssue ? "Auto refresh issue" : "Auto refreshed"));
    } else {
      showStatus(`Refresh complete. ${parts.join(". ")}.`, hasHardIssue ? "error" : "info");
    }
  } finally {
    state.refreshInProgress = false;
    setRefreshButtonBusy(false);
  }
}

function renderDashboard() {
  const snapshot = computeSnapshot(state.data);
  const final = state.forecast[state.forecast.length - 1];
  const delta = final ? final.netWorth - snapshot.netWorth : 0;
  const score = state.data.settings.creditScore || "Add score";
  const freedom = computeFinancialFreedom(state.data, snapshot, state.analytics);

  return `
    <section class="metric-grid">
      ${metric("Net Worth", money(snapshot.netWorth), money(delta), delta >= 0)}
      ${metric("Liquid Cash", money(snapshot.cash), `${snapshot.cashAccounts} cash accounts`, true)}
      ${metric("Investments", money(snapshot.investments), `${state.data.holdings.length} holdings`, true)}
      ${metric("Debt", money(snapshot.debt + snapshot.propertyDebt), "Cards, loans, mortgages", false)}
      ${metric("Credit Score", escapeHtml(String(score)), "Manual until connected provider", true)}
    </section>

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Credit Score</h2>
          <p>Add or update your score manually. It appears on the dashboard immediately.</p>
        </div>
      </div>
      <div class="form-grid">
        ${settingInput("Current score", "creditScore", state.data.settings.creditScore || "", "number")}
      </div>
    </section>

    <section class="split">
      <div class="band allocation-band">
        <div class="section-header">
          <div>
            <h2>Net Worth Forecast</h2>
            <p>Combines cash-flow events, HYSA interest, property appreciation, and portfolio growth.</p>
          </div>
        </div>
        ${renderNetWorthChart(state.forecast)}
      </div>
      <div class="band optimization-band">
        <div class="section-header">
          <div>
            <h2>Composition</h2>
            <p>Current value by balance-sheet category.</p>
          </div>
        </div>
        ${renderComposition(snapshot)}
      </div>
    </section>

    ${renderFinancialFreedomSection(freedom)}

    ${renderGoalTrackerSection(state.data, snapshot)}

    <section class="grid cols-2">
      <div class="band flush">
        <div class="section-header" style="padding: 16px 16px 4px">
          <div>
            <h2>Accounts</h2>
            <p>Assets and liabilities included in net worth.</p>
          </div>
        </div>
        ${accountTable(state.data.accounts.slice(0, 8), false)}
      </div>
      <div class="band flush">
        <div class="section-header" style="padding: 16px 16px 4px">
          <div>
            <h2>Upcoming Cash Events</h2>
            <p>Next labeled inflows and outflows from the forecast.</p>
          </div>
        </div>
        ${eventTable(upcomingEvents(state.forecast, 14))}
      </div>
    </section>
  `;
}

function renderAssetsLiabilitiesView() {
  return `
    <section class="band">
      <div class="section-header">
        <div>
          <h2>Add Account</h2>
          <p>Use positive balances for accounts. Credit cards and loans are subtracted from net worth.</p>
        </div>
      </div>
      <form id="add-account-form" class="inline-form">
        ${field("Institution", "institution", "Manual")}
        ${field("Name", "name", "Account")}
        ${selectField("Category", "category", ["checking", "savings", "credit", "loan", "investment", "crypto", "other"])}
        ${field("Subtype", "subtype", "")}
        ${field("Balance", "balance", "0", "number")}
        ${field("Currency", "currency", "USD")}
        <button class="primary-button" type="submit">Add</button>
      </form>
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Accounts</h2>
          <p>Editable manual accounts plus Plaid-synced accounts.</p>
        </div>
      </div>
      ${accountTable(state.data.accounts, true)}
    </section>

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Add Holding</h2>
          <p>Manual securities and crypto positions attach to investment or crypto accounts and flow into stock analysis.</p>
        </div>
      </div>
      <form id="add-holding-form" class="inline-form">
        ${selectField("Account", "accountId", state.data.accounts.filter((a) => ["investment", "crypto"].includes(a.category)).map((a) => [a.id, `${a.institution} - ${a.name}`]))}
        ${field("Symbol", "symbol", "VOO")}
        ${field("Name", "name", "Security")}
        ${field("Quantity", "quantity", "0", "number")}
        ${field("Price", "price", "0", "number")}
        ${field("Expected return", "expectedReturn", "0.07", "number", "0.001")}
        <button class="primary-button" type="submit">Add</button>
      </form>
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Properties</h2>
          <p>Track value, debt, equity, projected appreciation, and whether each property is included in calculations.</p>
        </div>
      </div>
      ${propertyTable(state.data.properties)}
    </section>

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Add Property By Address</h2>
          <p>Open Zillow or Redfin from the address, paste the estimate, and save the property into net worth.</p>
        </div>
      </div>
      <form id="add-property-form" class="inline-form compact">
        ${field("Address", "address", "")}
        ${field("Name", "name", "Home")}
        ${field("Estimated value", "value", "0", "number")}
        ${field("Mortgage balance", "mortgageBalance", "0", "number")}
        ${field("Source", "valueSource", "Zillow")}
        ${field("Appreciation", "appreciationRate", "0.03", "number", "0.001")}
        <button id="open-zillow-button" class="secondary-button" type="button">Zillow</button>
        <button id="open-redfin-button" class="secondary-button" type="button">Redfin</button>
        <button class="primary-button" type="submit">Add</button>
      </form>
      <p class="note" style="margin: 12px 0 0">
        Zillow/Redfin valuations are recorded from the source you choose. Automated estimate imports require approved third-party real-estate valuation API access.
      </p>
    </section>
  `;
}

function renderForecastView() {
  const cf = state.data.cashflow;
  const final = state.forecast[state.forecast.length - 1];
  const first = state.forecast[0];
  const trend = final && first ? final.netWorth - first.netWorth : 0;
  const spending = computeSpendingIntelligence(state.data, computeSnapshot(state.data));

  return `
    <section class="grid cols-4">
      ${metric("Final Checkings", money(final ? final.checking : 0), "End of forecast", true)}
      ${metric("Final Savings", money(final ? final.savings : 0), "End of forecast", true)}
      ${metric("Final Net Worth", money(final ? final.netWorth : 0), `${cf.months} month horizon`, trend >= 0)}
      ${metric("Daily Net Change", money(averageDailyNetChange(state.forecast)), "Regression-like average", averageDailyNetChange(state.forecast) >= 0)}
    </section>

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Forecast Controls</h2>
          <p>Set the forecast horizon and starting cash balances. Recurring rows below drive inflows, transfers, and expenses.</p>
        </div>
      </div>
      <div class="form-grid">
        ${cashInput("Start date", "startDate", cf.startDate, "date")}
        ${cashInput("Months", "months", cf.months, "number")}
        ${cashInput("Manual checking", "initialCheckings", cf.initialCheckings, "number")}
        ${cashInput("Manual savings", "initialSavings", cf.initialSavings, "number")}
        <label class="field">
          <span>Use account balances</span>
          <select data-cash-field="useAccountBalances">
            <option value="true" ${cf.useAccountBalances ? "selected" : ""}>Yes</option>
            <option value="false" ${!cf.useAccountBalances ? "selected" : ""}>No</option>
          </select>
        </label>
        <label class="field">
          <span>Table scale</span>
          <select data-cash-field="timeScale">
            ${["daily", "weekly", "monthly"].map((scale) => `<option value="${scale}" ${cf.timeScale === scale ? "selected" : ""}>${titleCase(scale)}</option>`).join("")}
          </select>
        </label>
      </div>
      <p class="note" style="margin: 12px 0 0">
        When Use account balances is Yes, connected Plaid checking and savings balances seed the forecast automatically.
        Linked credit-card expenses can use Plaid statement/current balances for payment schedules.
      </p>
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Recurring Pay</h2>
          <p>Income and interest credits. Schedule uses day numbers for monthly/twice monthly, weekday 0-6 for weekly, and blank for daily.</p>
        </div>
      </div>
      ${recurringPayTable(cf.recurringPay)}
      <div style="padding: 14px 16px">
        <form id="add-income-form" class="inline-form compact">
          ${field("Label", "label", "income")}
          ${selectField("Type", "type", INCOME_TYPE_OPTIONS)}
          ${selectField("Account", "account", CASH_ACCOUNT_OPTIONS)}
          ${selectField("Cadence", "cadence", CASH_CADENCE_OPTIONS)}
          ${field("Amount/APY", "amount", "0", "number", "any")}
          ${field("Schedule", "schedule", "1")}
          ${field("Color", "color", "#4ade80", "color")}
          ${field("Overrides", "overrides", "")}
          <button class="primary-button" type="submit">Add pay</button>
        </form>
      </div>
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Recurring Transfers</h2>
          <p>Move cash between checking and savings. Total contribution subtracts same-day interest from the cash moved.</p>
        </div>
      </div>
      ${transferTable(cf.transfers)}
      <div style="padding: 14px 16px">
        <form id="add-transfer-form" class="inline-form compact">
          ${field("Label", "label", "transfer")}
          ${selectField("From", "from", CASH_ACCOUNT_OPTIONS)}
          ${selectField("To", "to", [["savings", "Savings"], ["checking", "Checking"]])}
          ${selectField("Cadence", "cadence", CASH_CADENCE_OPTIONS)}
          ${field("Amount", "amount", "0", "number", "any")}
          ${field("Schedule", "schedule", "1")}
          ${selectField("Mode", "amountMode", TRANSFER_MODE_OPTIONS)}
          ${field("Color", "color", "#94a3b8", "color")}
          ${field("Overrides", "overrides", "")}
          <button class="primary-button" type="submit">Add transfer</button>
        </form>
      </div>
    </section>

    ${renderSpendingIntelligenceSection(spending)}

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Checkings and Savings</h2>
          <p>Vertical markers show every labeled event in the forecast range.</p>
        </div>
      </div>
      ${renderCashflowChart(state.forecast)}
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Recurring Expenses</h2>
          <p>Fixed expenses use the amount typed here. Linked credit-card expenses use Plaid statement/current balances first; overrides are fallback values when Plaid has no statement amount.</p>
        </div>
      </div>
      ${billTable(cf.bills)}
      <div style="padding: 14px 16px">
        <form id="add-bill-form" class="inline-form compact">
          ${field("Label", "label", "expense")}
          ${selectField("Amount source", "amountSource", EXPENSE_SOURCE_OPTIONS)}
          ${selectField("Linked card", "linkedAccountId", creditAccountOptions(true))}
          ${field("Amount", "amount", "0", "number")}
          ${field("Day", "day", "1", "number")}
          ${field("Color", "color", "#2dd4bf", "color")}
          ${field("Overrides", "overrides", "")}
          <button class="primary-button" type="submit">Add expense</button>
        </form>
      </div>
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Forecast Table</h2>
          <p>${titleCase(cf.timeScale)} view. Event chips retain the underlying daily labels.</p>
        </div>
      </div>
      ${forecastTable(scaleForecastRows(state.forecast, cf.timeScale))}
    </section>
  `;
}

function renderPortfolioView() {
  const analytics = state.analytics;
  return `
    <section class="grid cols-4">
      ${metric("Stock Value", money(analytics.totalValue), `${state.data.holdings.length} holdings`, true)}
      ${metric("Expected Return", pct(analytics.expectedReturn), "Blended annual drift", analytics.expectedReturn >= 0)}
      ${metric("Variance", pct(analytics.variance), "Covariance estimate", true)}
      ${metric("Volatility", pct(analytics.volatility), "Annualized", analytics.volatility < 0.25)}
    </section>

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Quant Forecast</h2>
          <p>GBM, Monte Carlo, technical indicators, and downside estimates for every position.</p>
        </div>
      </div>
      ${renderPortfolioQuant(analytics)}
    </section>

    <section class="grid cols-2">
      <div class="band">
        <div class="section-header">
          <div>
            <h2>Allocation</h2>
            <p>Breakdown by ticker and asset class.</p>
          </div>
        </div>
        ${renderAllocation(analytics)}
      </div>
      <div class="band">
        <div class="section-header">
          <div>
            <h2>Markowitz Optimization</h2>
            <p>Randomized mean-variance search using your expected returns and volatility inputs.</p>
          </div>
        </div>
        ${renderOptimization(analytics)}
      </div>
    </section>

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Stock Forecast</h2>
          <p>Expected path with 50% and 90% GBM confidence cones from current stock drift and volatility.</p>
        </div>
      </div>
      ${renderPortfolioProjection(analytics)}
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Scenario Engine</h2>
          <p>Stress test contribution plans, return assumptions, and volatility regimes against the current stock book.</p>
        </div>
      </div>
      ${renderStockScenarioEngine(state.data, analytics)}
    </section>

    <section class="band">
      <div class="section-header">
        <div>
          <h2>Model Sources</h2>
          <p>Academic and industry references behind the analysis methods.</p>
        </div>
      </div>
      ${renderModelSources()}
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Holdings</h2>
          <p>Expected return and volatility drive forecast and optimization.</p>
        </div>
      </div>
      ${holdingTable(state.data.holdings)}
    </section>
  `;
}

function renderPropertiesView() {
  return `
    <section class="band">
      <div class="section-header">
        <div>
          <h2>Add Property By Address</h2>
          <p>Open Zillow or Redfin from the address, paste the estimate, and save the property into net worth.</p>
        </div>
      </div>
      <form id="add-property-form" class="inline-form compact">
        ${field("Address", "address", "")}
        ${field("Name", "name", "Home")}
        ${field("Estimated value", "value", "0", "number")}
        ${field("Mortgage balance", "mortgageBalance", "0", "number")}
        ${field("Source", "valueSource", "Zillow")}
        ${field("Appreciation", "appreciationRate", "0.03", "number", "0.001")}
        <button id="open-zillow-button" class="secondary-button" type="button">Zillow</button>
        <button id="open-redfin-button" class="secondary-button" type="button">Redfin</button>
        <button class="primary-button" type="submit">Add</button>
      </form>
      <p class="note" style="margin: 12px 0 0">
        Zillow/Redfin valuations are recorded from the source you choose. Automated estimate imports require approved third-party real-estate valuation API access.
      </p>
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Properties</h2>
          <p>Track value, debt, equity, and projected appreciation.</p>
        </div>
      </div>
      ${propertyTable(state.data.properties)}
    </section>
  `;
}

function renderConnectionsView() {
  const plaid = state.data.settings.plaid;
  return `
    <section class="connection-grid">
      <div class="band">
        <div class="section-header">
          <div>
            <h2>Plaid</h2>
            <p>Connect checking, savings, credit cards, loans, and supported investment accounts.</p>
          </div>
        </div>
        <div class="form-grid">
          ${settingInput("Client ID", "plaid.clientId", plaid.clientId)}
          ${settingInput("Secret", "plaid.secret", plaid.secret, "password")}
          <label class="field">
            <span>Environment</span>
            <select data-setting-path="plaid.environment">
              ${["sandbox", "development", "production"].map((env) => `<option value="${env}" ${plaid.environment === env ? "selected" : ""}>${titleCase(env)}</option>`).join("")}
            </select>
          </label>
          ${settingInput("Products", "plaid.products", (plaid.products || []).join(","))}
          ${settingInput("Country codes", "plaid.countryCodes", (plaid.countryCodes || []).join(","))}
          ${settingInput("Phone number", "plaid.phoneNumber", plaid.phoneNumber || "")}
          ${settingInput("Credit score", "creditScore", state.data.settings.creditScore || "", "number")}
        </div>
        <div style="display: grid; grid-template-columns: minmax(260px, 360px) auto auto; gap: 8px; margin-top: 14px; align-items: end">
          <label class="field">
            <span>Connection type</span>
            <select id="plaid-product-mode">
              <option value="investments">Investments only - brokerages</option>
              <option value="transactions">Banking only - checking and savings</option>
              <option value="liabilities">Liabilities only - credit cards and loans</option>
              <option value="custom">Custom product list</option>
            </select>
          </label>
          <button id="plaid-link-button" class="primary-button" type="button">Link selected type</button>
          <button id="plaid-browser-link-button" class="secondary-button" type="button">Link in browser</button>
        </div>
        <p class="note" style="margin-top: 12px">
          For brokerages, use Investments only. Liability mode is for cards and loans.
          Secrets are stored in the local Electron app-data JSON file on this machine.
        </p>
      </div>

      <div class="band">
        <div class="section-header">
          <div>
            <h2>Manual Holdings</h2>
            <p>Record holdings under Assets/Liabilities when a provider cannot be linked through Plaid.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Linked Items</h2>
          <p>Connected providers saved locally.</p>
        </div>
      </div>
      ${linkedItemsTable(state.data.connections.linkedItems || [])}
    </section>
  `;
}

function bindViewEvents(root) {
  bindEditableTables(root);
  bindCashflowChartHover(root);
  bindForecastLineChartHover(root);
  bindPortfolioConeHover(root);

  $("#add-account-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.data.accounts.push({
      id: crypto.randomUUID(),
      provider: "manual",
      providerAccountId: "",
      institution: String(form.get("institution") || "Manual"),
      name: String(form.get("name") || "Account"),
      category: String(form.get("category") || "other"),
      subtype: String(form.get("subtype") || ""),
      balance: num(form.get("balance")),
      currency: String(form.get("currency") || "USD"),
      includeInNetWorth: true,
      updatedAt: new Date().toISOString()
    });
    await persist(true);
  });

  $("#add-bill-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const linkedAccountId = String(form.get("linkedAccountId") || "");
    state.data.cashflow.bills.push(normalizeBillRow({
      id: crypto.randomUUID(),
      label: String(form.get("label") || "expense"),
      amount: num(form.get("amount")),
      day: Math.max(1, Math.min(31, Math.round(num(form.get("day"), 1)))),
      color: String(form.get("color") || "#2dd4bf"),
      enabled: true,
      amountSource: linkedAccountId ? "linkedCredit" : String(form.get("amountSource") || "fixed"),
      linkedAccountId,
      overrides: String(form.get("overrides") || "")
    }));
    await persist(true);
  });

  $("#add-income-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.data.cashflow.recurringPay = state.data.cashflow.recurringPay || [];
    state.data.cashflow.recurringPay.push(normalizeRecurringPayRow({
      id: crypto.randomUUID(),
      label: String(form.get("label") || "income"),
      type: String(form.get("type") || "fixed"),
      account: String(form.get("account") || "checking"),
      cadence: String(form.get("cadence") || "monthly"),
      amount: num(form.get("amount")),
      schedule: String(form.get("schedule") || ""),
      color: String(form.get("color") || EVENT_COLORS.pay),
      enabled: true,
      overrides: String(form.get("overrides") || "")
    }));
    await persist(true);
  });

  $("#add-transfer-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const from = String(form.get("from") || "checking");
    const to = String(form.get("to") || (from === "checking" ? "savings" : "checking"));
    state.data.cashflow.transfers = state.data.cashflow.transfers || [];
    state.data.cashflow.transfers.push(normalizeTransferRow({
      id: crypto.randomUUID(),
      label: String(form.get("label") || "transfer"),
      from,
      to: from === to ? (from === "checking" ? "savings" : "checking") : to,
      cadence: String(form.get("cadence") || "monthly"),
      amount: num(form.get("amount")),
      schedule: String(form.get("schedule") || ""),
      amountMode: String(form.get("amountMode") || "cashMoved"),
      color: String(form.get("color") || EVENT_COLORS.transfer),
      enabled: true,
      overrides: String(form.get("overrides") || "")
    }));
    await persist(true);
  });

  $("#add-goal-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.data.settings.goals = state.data.settings.goals || [];
    state.data.settings.goals.push({
      id: crypto.randomUUID(),
      name: String(form.get("name") || "Goal"),
      category: String(form.get("category") || "manual"),
      target: num(form.get("target")),
      current: num(form.get("current"))
    });
    await persist(true);
  });

  $("#add-holding-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const quantity = num(form.get("quantity"));
    const price = num(form.get("price"));
    state.data.holdings.push({
      id: crypto.randomUUID(),
      provider: "manual",
      accountId: String(form.get("accountId") || ""),
      symbol: String(form.get("symbol") || "UNKNOWN").toUpperCase(),
      name: String(form.get("name") || form.get("symbol") || "Security"),
      assetClass: "Equity",
      quantity,
      price,
      marketValue: quantity * price,
      expectedReturn: num(form.get("expectedReturn"), 0.07),
      volatility: 0.18,
      updatedAt: new Date().toISOString()
    });
    await persist(true);
  });

  $("#add-scenario-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.data.settings.stockScenarios = state.data.settings.stockScenarios || [];
    state.data.settings.stockScenarios.push({
      id: crypto.randomUUID(),
      name: String(form.get("name") || "Scenario"),
      annualReturnAdjustment: num(form.get("annualReturnAdjustment")),
      volatilityMultiplier: Math.max(0.05, num(form.get("volatilityMultiplier"), 1)),
      monthlyContribution: num(form.get("monthlyContribution")),
      years: Math.max(1, Math.round(num(form.get("years"), 10)))
    });
    await persist(true);
  });

  $("#add-property-form", root)?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.data.properties.push({
      id: crypto.randomUUID(),
      name: String(form.get("name") || "Property"),
      address: String(form.get("address") || ""),
      value: num(form.get("value")),
      mortgageBalance: num(form.get("mortgageBalance")),
      appreciationRate: num(form.get("appreciationRate"), 0.03),
      valueSource: String(form.get("valueSource") || ""),
      includeInNetWorth: true,
      notes: "",
      updatedAt: new Date().toISOString()
    });
    await persist(true);
  });

  $("#open-zillow-button", root)?.addEventListener("click", () => openPropertySearch("zillow", root));
  $("#open-redfin-button", root)?.addEventListener("click", () => openPropertySearch("redfin", root));
  $$("[data-open-url]", root).forEach((button) => {
    button.addEventListener("click", () => window.portfolioApp.openExternal(button.dataset.openUrl));
  });

  $$("[data-cash-field]", root).forEach((input) => {
    const applyCashField = () => {
      const fieldName = input.dataset.cashField;
      if (["startDate", "timeScale"].includes(fieldName)) state.data.cashflow[fieldName] = input.value;
      else if (fieldName === "useAccountBalances") state.data.cashflow[fieldName] = input.value === "true";
      else state.data.cashflow[fieldName] = num(input.value);
    };

    if (input.dataset.cashField === "startDate") {
      input.addEventListener("input", applyCashField);
      input.addEventListener("change", async () => {
        applyCashField();
        await saveWithoutRender();
      });
      input.addEventListener("blur", async () => {
        applyCashField();
        await persist(true);
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") input.blur();
      });
      return;
    }

    input.addEventListener("change", async () => {
      applyCashField();
      await persist(true);
    });
  });

  $$("[data-setting-path]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      setPath(state.data.settings, input.dataset.settingPath, normalizeSettingValue(input.dataset.settingPath, input.value));
      await persist(true);
    });
  });

  $("#plaid-link-button", root)?.addEventListener("click", startPlaidLink);
  $("#plaid-browser-link-button", root)?.addEventListener("click", startPlaidBrowserLink);
}

function bindEditableTables(root) {
  $$("[data-account-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const account = state.data.accounts.find((item) => item.id === input.dataset.accountId);
      if (!account) return;
      account[input.dataset.field] = coerceField(input.dataset.field, input);
      account.updatedAt = new Date().toISOString();
      await persist(true);
    });
  });

  $$("[data-holding-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const holding = state.data.holdings.find((item) => item.id === input.dataset.holdingId);
      if (!holding) return;
      holding[input.dataset.field] = coerceField(input.dataset.field, input);
      if (["quantity", "price"].includes(input.dataset.field)) {
        holding.marketValue = num(holding.quantity) * num(holding.price);
      }
      holding.updatedAt = new Date().toISOString();
      await persist(true);
    });
  });

  $$("[data-property-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const property = state.data.properties.find((item) => item.id === input.dataset.propertyId);
      if (!property) return;
      property[input.dataset.field] = coerceField(input.dataset.field, input);
      property.updatedAt = new Date().toISOString();
      await persist(true);
    });
  });

  $$("[data-bill-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const bill = state.data.cashflow.bills.find((item) => item.id === input.dataset.billId);
      if (!bill) return;
      bill[input.dataset.field] = coerceField(input.dataset.field, input);
      if (input.dataset.field === "linkedAccountId") bill.amountSource = bill.linkedAccountId ? "linkedCredit" : "fixed";
      if (input.dataset.field === "amountSource" && bill.amountSource !== "linkedCredit") bill.linkedAccountId = "";
      state.data.cashflow.bills = state.data.cashflow.bills.map(normalizeBillRow);
      await persist(true);
    });
  });

  $$("[data-income-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const row = state.data.cashflow.recurringPay.find((item) => item.id === input.dataset.incomeId);
      if (!row) return;
      row[input.dataset.field] = coerceField(input.dataset.field, input);
      state.data.cashflow.recurringPay = state.data.cashflow.recurringPay.map(normalizeRecurringPayRow);
      await persist(true);
    });
  });

  $$("[data-transfer-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const row = state.data.cashflow.transfers.find((item) => item.id === input.dataset.transferId);
      if (!row) return;
      row[input.dataset.field] = coerceField(input.dataset.field, input);
      if (row.from === row.to) row.to = row.from === "checking" ? "savings" : "checking";
      state.data.cashflow.transfers = state.data.cashflow.transfers.map(normalizeTransferRow);
      await persist(true);
    });
  });

  $$("[data-goal-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const goals = state.data.settings.goals || [];
      const goal = goals.find((item) => item.id === input.dataset.goalId);
      if (!goal) return;
      goal[input.dataset.field] = coerceField(input.dataset.field, input);
      await persist(true);
    });
  });

  $$("[data-scenario-id][data-field]", root).forEach((input) => {
    input.addEventListener("change", async () => {
      const scenarios = state.data.settings.stockScenarios || [];
      const scenario = scenarios.find((item) => item.id === input.dataset.scenarioId);
      if (!scenario) return;
      scenario[input.dataset.field] = coerceField(input.dataset.field, input);
      await persist(true);
    });
  });

  $$("[data-delete]", root).forEach((button) => {
    button.addEventListener("click", async () => {
      const [collection, id] = button.dataset.delete.split(":");
      if (!window.confirm("Delete this item?")) return;
      if (collection === "accounts") state.data.accounts = state.data.accounts.filter((item) => item.id !== id);
      if (collection === "holdings") state.data.holdings = state.data.holdings.filter((item) => item.id !== id);
      if (collection === "properties") state.data.properties = state.data.properties.filter((item) => item.id !== id);
      if (collection === "bills") state.data.cashflow.bills = state.data.cashflow.bills.filter((item) => item.id !== id);
      if (collection === "income") state.data.cashflow.recurringPay = state.data.cashflow.recurringPay.filter((item) => item.id !== id);
      if (collection === "transfers") state.data.cashflow.transfers = state.data.cashflow.transfers.filter((item) => item.id !== id);
      if (collection === "goals") state.data.settings.goals = (state.data.settings.goals || []).filter((item) => item.id !== id);
      if (collection === "scenarios") state.data.settings.stockScenarios = (state.data.settings.stockScenarios || []).filter((item) => item.id !== id);
      await persist(true);
    });
  });
}

async function startPlaidLink() {
  try {
    await loadPlaidScript();
    const products = selectedPlaidProducts();
    const tokenResponse = await window.portfolioApp.plaidCreateLinkToken({ products });
    const handler = window.Plaid.create({
      token: tokenResponse.link_token,
      onSuccess: async (publicToken, metadata) => {
        const result = await window.portfolioApp.plaidExchangePublicToken({
          publicToken,
          institutionName: metadata.institution ? metadata.institution.name : "Plaid",
          products
        });
        state.data = normalizeAppData(result.data);
        showStatus(`Linked and synced ${result.syncedAccounts} accounts and ${result.syncedHoldings} holdings.`);
        render();
      },
      onExit: (error) => {
        if (error) showStatus(error.display_message || error.error_message || "Plaid Link exited.", "error");
      }
    });
    handler.open();
  } catch (error) {
    showStatus(error.message, "error");
  }
}

async function startPlaidBrowserLink() {
  try {
    const products = selectedPlaidProducts();
    showStatus("Opened Plaid in your browser. Complete the flow there, then return here.");
    const result = await window.portfolioApp.plaidStartExternalLink({ products });
    state.data = normalizeAppData(result.data);
    showStatus(`Linked and synced ${result.syncedAccounts} accounts and ${result.syncedHoldings} holdings.`);
    render();
  } catch (error) {
    showStatus(error.message, "error");
  }
}

function loadPlaidScript() {
  return new Promise((resolve, reject) => {
    if (window.Plaid) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Could not load Plaid Link script."));
    document.head.appendChild(script);
  });
}

function selectedPlaidProducts() {
  const mode = $("#plaid-product-mode") ? $("#plaid-product-mode").value : "custom";
  if (mode === "investments") return ["investments"];
  if (mode === "transactions") return ["transactions"];
  if (mode === "liabilities") return ["liabilities"];
  return state.data.settings.plaid.products || ["transactions"];
}

function openPropertySearch(provider, root) {
  const address = String($('[name="address"]', root)?.value || "").trim();
  if (!address) {
    showStatus("Enter a property address first.", "error");
    return;
  }
  window.portfolioApp.openExternal(propertySearchUrl(provider, address));
}

function propertySearchUrl(provider, address) {
  const encoded = encodeURIComponent(address);
  if (provider === "zillow") return `https://www.zillow.com/homes/${encoded}_rb/`;
  return `https://www.redfin.com/homes-for-sale#!search_location=${encoded}`;
}

function bindCashflowChartHover(root) {
  const svg = $("[data-cashflow-chart]", root);
  if (!svg) return;
  const hitbox = $(".chart-hitbox", svg);
  const hover = $(".cashflow-hover-ui", svg);
  if (!hitbox || !hover) return;

  const chart = {
    width: num(svg.dataset.width),
    height: num(svg.dataset.height),
    left: num(svg.dataset.left),
    right: num(svg.dataset.right),
    top: num(svg.dataset.top),
    bottom: num(svg.dataset.bottom),
    checkingMin: num(svg.dataset.checkingMin),
    checkingMax: num(svg.dataset.checkingMax),
    savingsMin: num(svg.dataset.savingsMin),
    savingsMax: num(svg.dataset.savingsMax)
  };
  const plotW = chart.width - chart.left - chart.right;
  const plotH = chart.height - chart.top - chart.bottom;
  const points = state.forecast;
  if (!points.length || plotW <= 0 || plotH <= 0) return;

  const x = (index) => chart.left + (index / Math.max(points.length - 1, 1)) * plotW;
  const yChecking = (value) => chart.top + (1 - (value - chart.checkingMin) / (chart.checkingMax - chart.checkingMin)) * plotH;
  const ySavings = (value) => chart.top + (1 - (value - chart.savingsMin) / (chart.savingsMax - chart.savingsMin)) * plotH;

  const setText = (selector, value) => {
    const node = $(selector, hover);
    if (node) node.textContent = value;
  };

  const move = (event) => {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const cursor = point.matrixTransform(svg.getScreenCTM().inverse());
    const clampedX = clamp(cursor.x, chart.left, chart.width - chart.right);
    const index = Math.max(0, Math.min(points.length - 1, Math.round(((clampedX - chart.left) / plotW) * (points.length - 1))));
    const row = points[index];
    const xx = x(index);
    const checkingY = yChecking(row.checking);
    const savingsY = ySavings(row.savings);
    const cardW = 248;
    const cardH = 108;
    const cardX = xx + cardW + 14 > chart.width - 10 ? xx - cardW - 14 : xx + 14;
    const cardY = Math.max(chart.top + 8, Math.min(chart.height - chart.bottom - cardH - 8, Math.min(checkingY, savingsY) - 18));

    $(".hover-crosshair", hover)?.setAttribute("x1", xx);
    $(".hover-crosshair", hover)?.setAttribute("x2", xx);
    $(".hover-checking-dot", hover)?.setAttribute("cx", xx);
    $(".hover-checking-dot", hover)?.setAttribute("cy", checkingY);
    $(".hover-savings-dot", hover)?.setAttribute("cx", xx);
    $(".hover-savings-dot", hover)?.setAttribute("cy", savingsY);
    $(".hover-card-group", hover)?.setAttribute("transform", `translate(${cardX} ${cardY})`);

    setText(".hover-date", formatHoverDate(row.date));
    setText(".hover-checking-value", money(row.checking, 0));
    setText(".hover-savings-value", money(row.savings, 0));
    setText(".hover-events-value", cashflowHoverEvents(row.events));
    hover.setAttribute("opacity", "1");
  };

  hitbox.addEventListener("mousemove", move);
  hitbox.addEventListener("mouseenter", move);
  hitbox.addEventListener("mouseleave", () => hover.setAttribute("opacity", "0"));
}

function cashflowHoverEvents(events) {
  if (!events || !events.length) return "No events";
  return events.slice(0, 3).map((evt) => `${evt.label} ${money(evt.amount, 0)}`).join(" | ");
}

function formatHoverDate(value) {
  const date = parseIsoDate(value);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function bindForecastLineChartHover(root) {
  $$("[data-line-chart]", root).forEach((svg) => {
    const hitbox = $(".chart-hitbox", svg);
    const hover = $(".line-chart-hover-ui", svg);
    if (!hitbox || !hover) return;

    const chart = readChartDataset(svg);
    const points = state.forecast;
    const seriesRows = $$("[data-hover-series-key]", hover);
    const dots = $$("[data-hover-dot-key]", hover);
    if (!points.length || !seriesRows.length) return;

    const plotW = chart.width - chart.left - chart.right;
    const plotH = chart.height - chart.top - chart.bottom;
    const x = (index) => chart.left + (index / Math.max(points.length - 1, 1)) * plotW;
    const y = (value) => chart.top + (1 - (value - chart.minY) / (chart.maxY - chart.minY)) * plotH;
    const cardW = num(svg.dataset.cardWidth, 264);
    const cardH = num(svg.dataset.cardHeight, 112);

    const move = (event) => {
      const cursor = svgCursorPoint(svg, event);
      const clampedX = clamp(cursor.x, chart.left, chart.width - chart.right);
      const index = Math.max(0, Math.min(points.length - 1, Math.round(((clampedX - chart.left) / plotW) * (points.length - 1))));
      const row = points[index];
      const xx = x(index);
      const firstY = y(num(row[seriesRows[0].dataset.hoverSeriesKey]));
      const cardX = xx + cardW + 14 > chart.width - 10 ? xx - cardW - 14 : xx + 14;
      const cardY = Math.max(chart.top + 8, Math.min(chart.height - chart.bottom - cardH - 8, firstY - 18));

      $(".hover-crosshair", hover)?.setAttribute("x1", xx);
      $(".hover-crosshair", hover)?.setAttribute("x2", xx);
      $(".hover-card-group", hover)?.setAttribute("transform", `translate(${cardX} ${cardY})`);
      const dateNode = $(".hover-date", hover);
      if (dateNode) dateNode.textContent = formatHoverDate(row.date);

      dots.forEach((dot) => {
        const key = dot.dataset.hoverDotKey;
        dot.setAttribute("cx", xx);
        dot.setAttribute("cy", y(num(row[key])));
      });

      seriesRows.forEach((text) => {
        const key = text.dataset.hoverSeriesKey;
        text.textContent = money(row[key], 0);
      });

      hover.setAttribute("opacity", "1");
    };

    hitbox.addEventListener("mousemove", move);
    hitbox.addEventListener("mouseenter", move);
    hitbox.addEventListener("mouseleave", () => hover.setAttribute("opacity", "0"));
  });
}

function bindPortfolioConeHover(root) {
  const svg = $("[data-portfolio-cone]", root);
  if (!svg || !state.analytics || !state.analytics.totalValue) return;
  const hitbox = $(".chart-hitbox", svg);
  const hover = $(".portfolio-cone-hover-ui", svg);
  if (!hitbox || !hover) return;

  const chart = readChartDataset(svg);
  const years = num(svg.dataset.years, 10);
  const rows = portfolioProjectionCone(state.analytics, years);
  const plotW = chart.width - chart.left - chart.right;
  const plotH = chart.height - chart.top - chart.bottom;
  const x = (year) => chart.left + (year / years) * plotW;
  const y = (value) => chart.top + (1 - (value - chart.minY) / (chart.maxY - chart.minY)) * plotH;
  const cardW = 284;
  const cardH = 132;

  const setText = (selector, value) => {
    const node = $(selector, hover);
    if (node) node.textContent = value;
  };

  const move = (event) => {
    const cursor = svgCursorPoint(svg, event);
    const clampedX = clamp(cursor.x, chart.left, chart.width - chart.right);
    const year = Math.max(0, Math.min(years, Math.round(((clampedX - chart.left) / plotW) * years)));
    const row = rows[year];
    const xx = x(year);
    const expectedY = y(row.expected);
    const cardX = xx + cardW + 14 > chart.width - 10 ? xx - cardW - 14 : xx + 14;
    const cardY = Math.max(chart.top + 8, Math.min(chart.height - chart.bottom - cardH - 8, expectedY - 34));

    $(".hover-crosshair", hover)?.setAttribute("x1", xx);
    $(".hover-crosshair", hover)?.setAttribute("x2", xx);
    $(".hover-expected-dot", hover)?.setAttribute("cx", xx);
    $(".hover-expected-dot", hover)?.setAttribute("cy", expectedY);
    $(".hover-p5-dot", hover)?.setAttribute("cx", xx);
    $(".hover-p5-dot", hover)?.setAttribute("cy", y(row.p5));
    $(".hover-p95-dot", hover)?.setAttribute("cx", xx);
    $(".hover-p95-dot", hover)?.setAttribute("cy", y(row.p95));
    $(".hover-card-group", hover)?.setAttribute("transform", `translate(${cardX} ${cardY})`);

    setText(".hover-date", year === 0 ? "Now" : `Year ${year}`);
    setText(".hover-expected-value", money(row.expected, 0));
    setText(".hover-interval-90-value", `${money(row.p5, 0)} to ${money(row.p95, 0)}`);
    setText(".hover-interval-50-value", `${money(row.p25, 0)} to ${money(row.p75, 0)}`);
    setText(".hover-median-value", money(row.median, 0));
    hover.setAttribute("opacity", "1");
  };

  hitbox.addEventListener("mousemove", move);
  hitbox.addEventListener("mouseenter", move);
  hitbox.addEventListener("mouseleave", () => hover.setAttribute("opacity", "0"));
}

function readChartDataset(svg) {
  return {
    width: num(svg.dataset.width),
    height: num(svg.dataset.height),
    left: num(svg.dataset.left),
    right: num(svg.dataset.right),
    top: num(svg.dataset.top),
    bottom: num(svg.dataset.bottom),
    minY: num(svg.dataset.minY),
    maxY: num(svg.dataset.maxY)
  };
}

function svgCursorPoint(svg, event) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  return point.matrixTransform(svg.getScreenCTM().inverse());
}

async function refreshMarketData(options = {}) {
  const { silent = false, renderAfter = true } = options;
  const holdings = state.data.holdings || [];
  const symbols = Array.from(new Set(holdings.map(marketLookupSymbol).filter(Boolean)));
  if (!symbols.length) {
    const result = { updatedHoldings: 0, totalSymbols: 0, errors: ["Add holdings before refreshing market data."] };
    if (!silent) showStatus(result.errors[0], "error");
    return result;
  }

  const results = new Map();
  const errors = [];
  if (!silent) {
    setSaveState("Fetching market data...");
    showStatus(`Fetching market history for ${symbols.length} symbol${symbols.length === 1 ? "" : "s"}...`);
  }

  for (const symbol of symbols) {
    try {
      results.set(symbol, await window.portfolioApp.marketHistory({ symbol }));
    } catch (error) {
      errors.push(`${symbol}: ${error.message}`);
    }
  }

  let updatedHoldings = 0;
  for (const holding of holdings) {
    const symbol = marketLookupSymbol(holding);
    const result = results.get(symbol);
    if (!result || !result.history.length) continue;
    const last = result.history[result.history.length - 1];
    if (result.symbol && result.symbol !== holding.symbol) {
      holding.originalSymbol = holding.originalSymbol || holding.symbol;
      holding.symbol = result.symbol;
    }
    holding.marketHistory = result.history;
    holding.marketDataSource = `${result.source} (${result.providerSymbol})`;
    holding.marketDataUpdatedAt = result.updatedAt;
    holding.marketDataProviderSymbol = result.providerSymbol;
    holding.marketSymbol = result.symbol || result.providerSymbol;
    holding.lastMarketPrice = last.close;
    if (num(holding.quantity) > 0) {
      holding.price = last.close;
      holding.marketValue = num(holding.quantity) * last.close;
    }
    holding.updatedAt = new Date().toISOString();
    updatedHoldings += 1;
  }

  if (updatedHoldings > 0) {
    setSaveState("Saving...");
    state.data = normalizeAppData(await window.portfolioApp.saveData(state.data));
    setSaveState("Saved");
  } else if (!silent) {
    setSaveState("Saved");
  }

  if (renderAfter) render();

  const tail = errors.length ? ` Skipped ${errors.length}: ${errors.slice(0, 3).join(" | ")}${errors.length > 3 ? " ..." : ""}` : "";
  if (!silent) {
    showStatus(`Updated market history for ${updatedHoldings} holding${updatedHoldings === 1 ? "" : "s"}.${tail}`, errors.length && !updatedHoldings ? "error" : "info");
  }
  return { updatedHoldings, totalSymbols: symbols.length, errors };
}

function marketLookupSymbol(holding) {
  return String(holding.marketSymbol || holding.symbol || "").trim().toUpperCase();
}

function computeSnapshot(data) {
  const includedAccounts = data.accounts.filter((account) => account.includeInNetWorth !== false);
  const includedProperties = includedPropertyList(data.properties);
  const holdingValueByAccount = groupSum(data.holdings, (holding) => holding.accountId || "", holdingValue);
  const accountsWithHoldings = new Set(Object.keys(holdingValueByAccount));

  let cash = 0;
  let debt = 0;
  let investmentFallback = 0;
  let cashAccounts = 0;
  for (const account of includedAccounts) {
    const balance = num(account.balance);
    if (["checking", "savings"].includes(account.category)) {
      cash += balance;
      cashAccounts += 1;
    } else if (["credit", "loan"].includes(account.category)) {
      debt += Math.abs(balance);
    } else if (["investment", "crypto"].includes(account.category) && !accountsWithHoldings.has(account.id)) {
      investmentFallback += Math.max(balance, 0);
    }
  }

  const holdingTotal = data.holdings.reduce((sum, holding) => sum + holdingValue(holding), 0);
  const propertyValue = includedProperties.reduce((sum, property) => sum + num(property.value), 0);
  const propertyDebt = includedProperties.reduce((sum, property) => sum + num(property.mortgageBalance), 0);
  const investments = holdingTotal + investmentFallback;
  const netWorth = cash + investments + propertyValue - propertyDebt - debt;

  return {
    cash,
    cashAccounts,
    debt,
    investments,
    holdingTotal,
    investmentFallback,
    propertyValue,
    propertyDebt,
    netWorth
  };
}

function computePortfolioAnalytics(data) {
  const holdings = data.holdings.map((holding) => ({ ...holding, value: holdingValue(holding) })).filter((holding) => holding.value > 0);
  const totalValue = holdings.reduce((sum, holding) => sum + holding.value, 0);
  if (!holdings.length || totalValue <= 0) {
    return {
      holdings: [],
      totalValue: 0,
      expectedReturn: 0,
      variance: 0,
      volatility: 0,
      bySymbol: [],
      byAssetClass: [],
      optimization: null,
      projection: [],
      quant: { holdings: [], portfolio: null }
    };
  }

  const weights = holdings.map((holding) => holding.value / totalValue);
  const holdingModels = holdings.map((holding, index) => analyzeHoldingModel(holding, weights[index]));
  const modelHoldings = holdings.map((holding, index) => ({
    ...holding,
    expectedReturn: holdingModels[index].annualDrift,
    volatility: holdingModels[index].annualVolatility,
    model: holdingModels[index]
  }));
  const returns = modelHoldings.map((holding) => holding.expectedReturn);
  const volatilities = modelHoldings.map((holding) => Math.max(holding.volatility, 0.001));
  const expectedReturn = dot(weights, returns);
  const variance = portfolioVariance(weights, modelHoldings, volatilities);
  const volatility = Math.sqrt(variance);
  const portfolioModel = analyzePortfolioModel(totalValue, weights, modelHoldings, holdingModels, variance);

  return {
    holdings: modelHoldings,
    totalValue,
    expectedReturn,
    variance,
    volatility,
    bySymbol: allocationRows(modelHoldings, (holding) => holding.symbol),
    byAssetClass: allocationRows(modelHoldings, (holding) => holding.assetClass || "other"),
    optimization: optimizePortfolio(modelHoldings, data.settings.riskFreeRate),
    projection: projectValue(totalValue, expectedReturn, 10),
    quant: {
      holdings: holdingModels,
      portfolio: portfolioModel
    }
  };
}

function portfolioVariance(weights, holdings, volatilities) {
  let variance = 0;
  for (let i = 0; i < holdings.length; i += 1) {
    for (let j = 0; j < holdings.length; j += 1) {
      const corr = i === j ? 1 : correlation(holdings[i], holdings[j]);
      variance += weights[i] * weights[j] * volatilities[i] * volatilities[j] * corr;
    }
  }
  return variance;
}

function correlation(a, b) {
  if ((a.symbol || "").toUpperCase() === (b.symbol || "").toUpperCase()) return 1;
  if ((a.assetClass || "") === (b.assetClass || "")) return 0.65;
  if ([a.assetClass, b.assetClass].includes("crypto")) return 0.35;
  if ([a.assetClass, b.assetClass].includes("bond")) return 0.2;
  return 0.45;
}

function analyzeHoldingModel(holding, weight = 0) {
  const history = normalizePriceHistory(holding.marketHistory || holding.history || []);
  const closes = history.map((row) => row.close).filter((value) => Number.isFinite(value) && value > 0);
  const currentPrice = currentHoldingPrice(holding, closes);
  const manualReturn = clamp(num(holding.expectedReturn, 0.07), -0.95, 1.5);
  const manualVolatility = clamp(Math.max(num(holding.volatility, 0.18), 0.001), 0.01, 2.5);
  let annualDrift = manualReturn;
  let annualVolatility = manualVolatility;
  let dataSource = "Manual assumptions";

  if (closes.length >= 8) {
    const simpleReturns = computeSimpleReturns(closes);
    const logReturns = computeLogReturns(closes);
    const historicalDrift = clamp(mean(simpleReturns) * TRADING_DAYS, -0.95, 1.5);
    const historicalVolatility = clamp(standardDeviation(logReturns) * Math.sqrt(TRADING_DAYS), 0.01, 2.5);
    const confidence = Math.min(1, Math.max(0.25, logReturns.length / (TRADING_DAYS * 2)));
    annualDrift = (historicalDrift * confidence) + (manualReturn * (1 - confidence));
    annualVolatility = (historicalVolatility * confidence) + (manualVolatility * (1 - confidence));
    dataSource = `${logReturns.length} sessions${confidence < 1 ? " + prior" : ""}`;
  }

  annualDrift = clamp(annualDrift, -0.95, 1.5);
  annualVolatility = clamp(annualVolatility, 0.01, 2.5);

  const seed = stringSeed(`${holding.symbol || holding.id}:${Math.round(holding.value || 0)}`);
  const simulations = simulateGbmSummaries(currentPrice, annualDrift, annualVolatility, [21, 63, TRADING_DAYS], MONTE_CARLO_PATHS, seed);
  const indicators = technicalIndicators(closes);

  return {
    id: holding.id,
    symbol: String(holding.symbol || "UNKNOWN").toUpperCase(),
    name: holding.name || holding.symbol || "Security",
    assetClass: holding.assetClass || "other",
    value: holding.value,
    weight,
    currentPrice,
    annualDrift,
    annualVolatility,
    variance: annualVolatility ** 2,
    dataSource,
    sampleDays: Math.max(0, closes.length - 1),
    marketDataUpdatedAt: holding.marketDataUpdatedAt || "",
    oneMonth: simulations[21],
    quarter: simulations[63],
    oneYear: simulations[TRADING_DAYS],
    indicators
  };
}

function analyzePortfolioModel(totalValue, weights, holdings, holdingModels, variance) {
  if (!totalValue || !holdings.length) return null;
  const annualDrift = dot(weights, holdings.map((holding) => holding.expectedReturn));
  const annualVolatility = Math.sqrt(Math.max(variance, 0));
  const weightedVolatility = dot(weights, holdingModels.map((model) => model.annualVolatility));
  const seed = stringSeed(holdings.map((holding) => `${holding.symbol}:${Math.round(holding.value)}`).join("|"));
  const simulations = simulateGbmSummaries(totalValue, annualDrift, annualVolatility, [63, TRADING_DAYS], MONTE_CARLO_PATHS * 2, seed);

  return {
    totalValue,
    annualDrift,
    annualVolatility,
    weightedVolatility,
    diversificationBenefit: Math.max(0, weightedVolatility - annualVolatility),
    quarter: simulations[63],
    oneYear: simulations[TRADING_DAYS]
  };
}

function normalizePriceHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.map((row) => ({
    date: row.date,
    close: num(row.close)
  })).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(String(row.date)) && row.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function currentHoldingPrice(holding, closes) {
  if (num(holding.lastMarketPrice) > 0) return num(holding.lastMarketPrice);
  if (closes.length) return closes[closes.length - 1];
  if (num(holding.price) > 0) return num(holding.price);
  const quantity = num(holding.quantity);
  return quantity > 0 ? holdingValue(holding) / quantity : 0;
}

function computeSimpleReturns(values) {
  const returns = [];
  for (let index = 1; index < values.length; index += 1) {
    if (values[index - 1] > 0 && values[index] > 0) returns.push((values[index] / values[index - 1]) - 1);
  }
  return returns;
}

function computeLogReturns(values) {
  const returns = [];
  for (let index = 1; index < values.length; index += 1) {
    if (values[index - 1] > 0 && values[index] > 0) returns.push(Math.log(values[index] / values[index - 1]));
  }
  return returns;
}

function simulateGbmSummaries(startValue, annualDrift, annualVolatility, horizons, pathCount, seed) {
  const rng = seededRandom(seed);
  const results = {};
  for (const days of horizons) {
    const years = days / TRADING_DAYS;
    const driftTerm = (annualDrift - (0.5 * annualVolatility ** 2)) * years;
    const shockScale = annualVolatility * Math.sqrt(years);
    const outcomes = [];
    for (let path = 0; path < pathCount; path += 1) {
      const normal = normalRandom(rng);
      outcomes.push(startValue * Math.exp(driftTerm + (shockScale * normal)));
    }
    results[days] = summarizeOutcomes(startValue, outcomes);
  }
  return results;
}

function summarizeOutcomes(startValue, outcomes) {
  const sorted = outcomes.slice().sort((a, b) => a - b);
  const returns = sorted.map((value) => startValue ? (value / startValue) - 1 : 0);
  const var95 = percentile(returns, 0.05);
  const tail = returns.filter((value) => value <= var95);
  return {
    expectedValue: mean(sorted),
    p5: percentile(sorted, 0.05),
    p25: percentile(sorted, 0.25),
    p50: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    p95: percentile(sorted, 0.95),
    probabilityLoss: sorted.filter((value) => value < startValue).length / sorted.length,
    var95,
    cvar95: tail.length ? mean(tail) : var95
  };
}

function technicalIndicators(closes) {
  const price = closes.length ? closes[closes.length - 1] : null;
  const shortWindow = Math.min(20, closes.length);
  const midWindow = Math.min(50, closes.length);
  const longWindow = Math.min(200, closes.length);
  const sma20 = shortWindow >= 3 ? simpleMovingAverage(closes, shortWindow) : null;
  const sma50 = midWindow >= 5 ? simpleMovingAverage(closes, midWindow) : null;
  const sma200 = longWindow >= 20 ? simpleMovingAverage(closes, longWindow) : null;
  const sd20 = shortWindow >= 3 ? trailingStandardDeviation(closes, shortWindow) : null;
  const rsi14 = closes.length >= 4 ? relativeStrengthIndex(closes, Math.min(14, closes.length - 1)) : null;
  const macd = macdSnapshot(closes);
  const drawdown = maxDrawdown(closes);
  const bollingerZ = price != null && sma20 != null && sd20 ? (price - sma20) / (2 * sd20) : null;

  return {
    price,
    sma20,
    sma50,
    sma200,
    rsi14,
    macd,
    bollingerZ,
    maxDrawdown: drawdown,
    trend: trendLabel(price, sma50, sma200),
    momentum50: price != null && sma50 ? (price / sma50) - 1 : null
  };
}

function simpleMovingAverage(values, period) {
  if (values.length < period) return null;
  return mean(values.slice(-period));
}

function trailingStandardDeviation(values, period) {
  if (values.length < period) return null;
  return standardDeviation(values.slice(-period));
}

function relativeStrengthIndex(values, period = 14) {
  if (values.length <= period) return null;
  let gain = 0;
  let loss = 0;
  const slice = values.slice(-(period + 1));
  for (let index = 1; index < slice.length; index += 1) {
    const delta = slice[index] - slice[index - 1];
    if (delta >= 0) gain += delta;
    else loss -= delta;
  }
  if (loss === 0) return 100;
  const rs = gain / period / (loss / period);
  return 100 - (100 / (1 + rs));
}

function macdSnapshot(values) {
  if (values.length < 8) return null;
  const fastPeriod = values.length >= 35 ? 12 : Math.max(3, Math.floor(values.length / 3));
  const slowPeriod = values.length >= 35 ? 26 : Math.max(fastPeriod + 2, Math.floor(values.length * 0.66));
  const signalPeriod = values.length >= 35 ? 9 : Math.max(3, Math.min(9, values.length - slowPeriod + 2));
  const ema12 = exponentialMovingAverageSeries(values, fastPeriod);
  const ema26 = exponentialMovingAverageSeries(values, slowPeriod);
  const macdLine = ema12.map((value, index) => value - ema26[index]);
  const signal = exponentialMovingAverageSeries(macdLine, signalPeriod);
  const last = macdLine.length - 1;
  return {
    line: macdLine[last],
    signal: signal[last],
    histogram: macdLine[last] - signal[last]
  };
}

function exponentialMovingAverageSeries(values, period) {
  const alpha = 2 / (period + 1);
  const series = [];
  for (let index = 0; index < values.length; index += 1) {
    series[index] = index === 0 ? values[index] : (values[index] * alpha) + (series[index - 1] * (1 - alpha));
  }
  return series;
}

function maxDrawdown(values) {
  if (values.length < 2) return null;
  let peak = values[0];
  let maxDrop = 0;
  for (const value of values) {
    peak = Math.max(peak, value);
    if (peak > 0) maxDrop = Math.min(maxDrop, (value / peak) - 1);
  }
  return maxDrop;
}

function trendLabel(price, sma50, sma200) {
  if (price == null || sma50 == null) return "Manual";
  if (sma200 != null && price > sma50 && sma50 > sma200) return "Uptrend";
  if (sma200 != null && price < sma50 && sma50 < sma200) return "Downtrend";
  if (price > sma50) return "Positive";
  if (price < sma50) return "Negative";
  return "Flat";
}

function optimizePortfolio(holdings, riskFreeRate = 0.045) {
  if (holdings.length < 2) return null;
  const returns = holdings.map((holding) => num(holding.expectedReturn, 0.07));
  const volatilities = holdings.map((holding) => Math.max(num(holding.volatility, 0.18), 0.001));
  const totalValue = holdings.reduce((sum, holding) => sum + num(holding.value), 0) || 1;
  const currentWeights = holdings.map((holding) => num(holding.value) / totalValue);
  const currentExpectedReturn = dot(currentWeights, returns);
  const currentVariance = portfolioVariance(currentWeights, holdings, volatilities);
  const currentVolatility = Math.sqrt(currentVariance);
  const currentSharpe = currentVolatility > 0 ? (currentExpectedReturn - riskFreeRate) / currentVolatility : 0;
  const current = {
    weights: currentWeights,
    expectedReturn: currentExpectedReturn,
    variance: currentVariance,
    volatility: currentVolatility,
    sharpe: currentSharpe
  };
  let bestSharpe = null;
  let minVariance = null;
  const points = [];
  const rng = seededRandom(stringSeed(holdings.map((holding) => `${holding.symbol}:${holding.value}:${holding.expectedReturn}:${holding.volatility}`).join("|")));

  for (let run = 0; run < 7000; run += 1) {
    const raw = holdings.map(() => rng() ** 1.6);
    const total = raw.reduce((sum, value) => sum + value, 0);
    const weights = raw.map((value) => value / total);
    const expectedReturn = dot(weights, returns);
    const variance = portfolioVariance(weights, holdings, volatilities);
    const volatility = Math.sqrt(variance);
    const sharpe = volatility > 0 ? (expectedReturn - riskFreeRate) / volatility : 0;
    const candidate = { weights, expectedReturn, variance, volatility, sharpe };
    if (!bestSharpe || candidate.sharpe > bestSharpe.sharpe) bestSharpe = candidate;
    if (!minVariance || candidate.variance < minVariance.variance) minVariance = candidate;
    if (run % 35 === 0) points.push(candidate);
  }

  return { bestSharpe, minVariance, current, points };
}

function generateForecast(data) {
  normalizeAppData(data);
  const cf = data.cashflow;
  const snapshot = computeSnapshot(data);
  const analytics = computePortfolioAnalytics(data);
  const start = parseIsoDate(cf.startDate || new Date().toISOString().slice(0, 10));
  const end = addMonths(start, Math.max(1, Math.round(num(cf.months, 6))));
  const dailyInvestmentRate = analytics.expectedReturn ? (1 + analytics.expectedReturn) ** (1 / 365) - 1 : 0;
  const includedProperties = includedPropertyList(data.properties);
  const propertyBase = includedProperties.reduce((sum, property) => sum + num(property.value), 0);
  const propertyDebt = includedProperties.reduce((sum, property) => sum + num(property.mortgageBalance), 0);
  const propertyReturn = weightedPropertyReturn(includedProperties);
  const dailyPropertyRate = propertyReturn ? (1 + propertyReturn) ** (1 / 365) - 1 : 0;
  const accountBalances = cashAccountBalances(data.accounts);

  let checking = cf.useAccountBalances ? accountBalances.checking : num(cf.initialCheckings, 0);
  let savings = cf.useAccountBalances ? accountBalances.savings : num(cf.initialSavings, 0);
  let investments = snapshot.investments;
  let properties = propertyBase;
  const debt = snapshot.debt + propertyDebt;
  const rows = [];
  const billContext = buildBillForecastContext(cf.bills || [], data.accounts || []);

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const date = new Date(d);
    const applyFlows = cf.includeStartDayFlows !== false || date.getTime() !== start.getTime();
    const events = [];

    if (investments > 0) investments += investments * dailyInvestmentRate;
    if (properties > 0) properties += properties * dailyPropertyRate;

    if (applyFlows) {
      const creditedIncome = { checking: 0, savings: 0 };
      for (const income of cf.recurringPay || []) {
        if (income.enabled === false || !recurringItemDue(income, date)) continue;
        const amount = recurringIncomeAmountForDate(income, date, { checking, savings });
        if (amount === 0) continue;
        if (income.account === "savings") savings += amount;
        else checking += amount;
        creditedIncome[income.account] += amount;
        events.push(event(income.label || "pay", amount, income.color || EVENT_COLORS.pay, { account: income.account, type: income.type }));
      }

      for (const transfer of cf.transfers || []) {
        if (transfer.enabled === false || !recurringItemDue(transfer, date)) continue;
        const targetAmount = recurringBaseAmountForDate(transfer, date);
        const offset = transfer.amountMode === "totalContribution" ? Math.max(0, creditedIncome[transfer.to] || 0) : 0;
        const cashMoved = Math.max(0, targetAmount - offset);
        if (cashMoved === 0 && targetAmount === 0) continue;
        const checkingDelta = transferDeltaForAccount(transfer, "checking", cashMoved);
        const savingsDelta = transferDeltaForAccount(transfer, "savings", cashMoved);
        checking += checkingDelta;
        savings += savingsDelta;
        events.push(event(transfer.label || "transfer", checkingDelta || savingsDelta, transfer.color || EVENT_COLORS.transfer, {
          checkingDelta,
          savingsDelta,
          transferAmount: cashMoved,
          targetAmount,
          amountMode: transfer.amountMode
        }));
      }

      for (const bill of cf.bills || []) {
        if (bill.enabled === false) continue;
        if (date.getDate() !== Math.round(num(bill.day, 1))) continue;
        const amount = billAmountForDate(bill, date, billContext);
        checking -= amount;
        events.push(event(bill.label || "bill", -amount, bill.color || EVENT_COLORS.extra));
      }
    }

    rows.push({
      date: iso(date),
      checking,
      savings,
      investments,
      properties,
      debt,
      netWorth: checking + savings + investments + properties - debt,
      events
    });
  }

  return rows;
}

function event(label, amount, color, extra = {}) {
  return { label, amount, color: color || EVENT_COLORS[label] || "#94a3b8", ...extra };
}

function cashAccountBalances(accounts) {
  const included = accounts.filter((account) => account.includeInNetWorth !== false);
  return {
    checking: included.filter((account) => account.category === "checking").reduce((sum, account) => sum + num(account.balance), 0),
    savings: included.filter((account) => account.category === "savings").reduce((sum, account) => sum + num(account.balance), 0)
  };
}

function buildBillForecastContext(bills, accounts) {
  const cardPayments = {};
  for (const bill of bills) {
    if (bill.amountSource !== "linkedCredit" || !bill.linkedAccountId) continue;
    const account = creditCardAccountForBill(bill, accounts);
    if (!account) continue;
    cardPayments[bill.id] = {
      account,
      currentBalance: Math.abs(num(account.balance)),
      paymentsSeen: 0,
      firstPayment: 0
    };
  }
  return { cardPayments };
}

function creditCardAccountForBill(bill, accounts) {
  if (bill.amountSource !== "linkedCredit" || !bill.linkedAccountId) return null;
  const creditAccounts = accounts.filter((account) => account.category === "credit" && account.includeInNetWorth !== false);
  return creditAccounts.find((account) => account.id === bill.linkedAccountId) || null;
}

function normalizeMatchText(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
}

function billAmountForDate(bill, date, context = null) {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const override = parseOverrides(bill.overrides)[key];
  const baseAmount = override == null ? num(bill.amount) : override;
  const cardPayment = context && context.cardPayments ? context.cardPayments[bill.id] : null;
  if (!cardPayment) return baseAmount;

  cardPayment.paymentsSeen += 1;
  if (cardPayment.paymentsSeen === 1) {
    const firstAmount = firstLinkedCardPaymentAmount(cardPayment.account, baseAmount);
    cardPayment.firstPayment = firstAmount;
    return firstAmount;
  }

  if (cardPayment.paymentsSeen === 2) {
    return secondLinkedCardPaymentAmount(cardPayment, baseAmount);
  }

  return baseAmount;
}

function secondLinkedCardPaymentAmount(cardPayment, fallbackAmount) {
  const remainingBalance = roundCents(Math.max(cardPayment.currentBalance - cardPayment.firstPayment, 0));
  const normalAmount = Math.max(0, num(fallbackAmount));
  if (normalAmount > 0 && remainingBalance < normalAmount) return normalAmount;
  return remainingBalance;
}

function firstLinkedCardPaymentAmount(account, fallbackAmount) {
  const statementBalance = Math.abs(num(account.statementBalance));
  if (statementBalance > 0) return roundCents(statementBalance);
  return fallbackAmount;
}

function recurringItemDue(item, date) {
  const cadence = normalizedCadence(item.cadence);
  if (cadence === "daily") return true;
  if (cadence === "weekly") return date.getDay() === clamp(Math.round(num(item.schedule, 1)), 0, 6);
  const days = parseDayList(item.schedule);
  return days.length ? days.includes(date.getDate()) : date.getDate() === 1;
}

function recurringIncomeAmountForDate(item, date, balances) {
  const baseAmount = recurringBaseAmountForDate(item, date);
  if (item.type !== "apy") return baseAmount;
  const balance = item.account === "savings" ? balances.savings : balances.checking;
  const periodRate = apyPeriodRate(baseAmount, item.cadence, item.schedule);
  return roundCents(Math.max(0, balance) * periodRate);
}

function recurringBaseAmountForDate(item, date) {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const override = parseOverrides(item.overrides)[key];
  return override == null ? num(item.amount) : override;
}

function apyPeriodRate(apy, cadence, schedule) {
  const annualRate = num(apy);
  if (annualRate <= -1) return -1;
  if (cadence === "daily") return (1 + annualRate) ** (1 / 365) - 1;
  if (cadence === "weekly") return (1 + annualRate) ** (7 / 365) - 1;
  const monthlyEvents = Math.max(1, parseDayList(schedule).length);
  return (1 + annualRate) ** (1 / (12 * monthlyEvents)) - 1;
}

function transferDeltaForAccount(transfer, account, amount) {
  if (transfer.from === account) return -amount;
  if (transfer.to === account) return amount;
  return 0;
}

function parseOverrides(text) {
  return String(text || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const [key, value] = part.split(":").map((item) => item.trim());
      if (/^\d{4}-\d{2}$/.test(key) && Number.isFinite(Number(value))) acc[key] = Number(value);
      return acc;
    }, {});
}

function parseDayList(text) {
  return String(text || "")
    .split(",")
    .map((part) => Math.round(num(part)))
    .filter((day) => day >= 1 && day <= 31);
}

function weightedPropertyReturn(properties) {
  const total = properties.reduce((sum, property) => sum + num(property.value), 0);
  if (!total) return 0;
  return properties.reduce((sum, property) => sum + (num(property.value) / total) * num(property.appreciationRate, 0.03), 0);
}

function includedPropertyList(properties) {
  return (properties || []).filter((property) => property.includeInNetWorth !== false);
}

function renderCashflowChart(points) {
  return renderDualAxisCashflowChart(points);
}

function renderDualAxisCashflowChart(points) {
  if (!points.length) return `<div class="empty">No forecast data yet.</div>`;
  const width = 1440;
  const height = 560;
  const margin = { top: 30, right: 94, bottom: 64, left: 94 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const checkingDomain = paddedDomain(points.map((point) => point.checking));
  const savingsDomain = paddedDomain(points.map((point) => point.savings));
  const x = (index) => margin.left + (index / Math.max(points.length - 1, 1)) * plotW;
  const yChecking = (value) => margin.top + (1 - (value - checkingDomain.min) / (checkingDomain.max - checkingDomain.min)) * plotH;
  const ySavings = (value) => margin.top + (1 - (value - savingsDomain.min) / (savingsDomain.max - savingsDomain.min)) * plotH;
  const grid = Array.from({ length: 5 }, (_, i) => {
    const ratio = i / 4;
    const yy = margin.top + ratio * plotH;
    const checkingValue = checkingDomain.max - ratio * (checkingDomain.max - checkingDomain.min);
    const savingsValue = savingsDomain.max - ratio * (savingsDomain.max - savingsDomain.min);
    return `
      <line x1="${margin.left}" x2="${width - margin.right}" y1="${yy}" y2="${yy}" stroke="#28313c"/>
      <text x="16" y="${yy + 4}" fill="#60a5fa" font-size="12">${money(checkingValue, 0)}</text>
      <text x="${width - 16}" y="${yy + 4}" fill="#f59e0b" font-size="12" text-anchor="end">${money(savingsValue, 0)}</text>
    `;
  }).join("");
  const checkingLine = points.map((point, index) => `${x(index)},${yChecking(point.checking)}`).join(" ");
  const savingsLine = points.map((point, index) => `${x(index)},${ySavings(point.savings)}`).join(" ");
  const checkingZeroLine = checkingDomain.min <= 0 && checkingDomain.max >= 0 ? `
    <line class="checking-zero-line" x1="${margin.left}" x2="${width - margin.right}" y1="${yChecking(0)}" y2="${yChecking(0)}"/>
    <text x="${margin.left + 8}" y="${yChecking(0) - 8}" fill="#ffffff" font-size="12" font-weight="800">Checking $0</text>
  ` : "";
  const eventLines = points.map((point, index) => {
    if (!point.events.length) return "";
    const xx = x(index);
    return point.events.map((evt, j) => {
      const labelY = margin.top + 14 + (j * 62) % Math.max(plotH - 24, 50);
      return `
        <line x1="${xx}" x2="${xx}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="${evt.color}" stroke-width="1" stroke-dasharray="4 5" opacity="0.5"/>
        <text x="${xx + 5}" y="${labelY}" transform="rotate(90 ${xx + 5} ${labelY})" fill="${evt.color}" font-size="12" font-weight="700">${escapeSvg(evt.label)}</text>
      `;
    }).join("");
  }).join("");
  const ticks = sampleIndexes(points.length, 10).map((index) => {
    const xx = x(index);
    return `<text x="${xx}" y="${height - 22}" fill="#aab5c0" font-size="12" text-anchor="middle">${points[index].date.slice(5)}</text>`;
  }).join("");

  return `
    <div class="chart-box cashflow-chart-box">
      <svg class="cashflow-chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Checkings and savings dual-axis forecast chart"
        data-cashflow-chart="true"
        data-width="${width}"
        data-height="${height}"
        data-left="${margin.left}"
        data-right="${margin.right}"
        data-top="${margin.top}"
        data-bottom="${margin.bottom}"
        data-checking-min="${checkingDomain.min}"
        data-checking-max="${checkingDomain.max}"
        data-savings-min="${savingsDomain.min}"
        data-savings-max="${savingsDomain.max}">
        <rect x="0" y="0" width="${width}" height="${height}" fill="#0f1319"/>
        ${grid}
        ${checkingZeroLine}
        ${eventLines}
        <polyline points="${checkingLine}" fill="none" stroke="#60a5fa" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>
        <polyline points="${savingsLine}" fill="none" stroke="#f59e0b" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>
        <line x1="${margin.left}" x2="${width - margin.right}" y1="${height - margin.bottom}" y2="${height - margin.bottom}" stroke="#3a4654"/>
        <text x="${margin.left}" y="20" fill="#60a5fa" font-size="14" font-weight="700">Checkings</text>
        <text x="${width - margin.right}" y="20" fill="#f59e0b" font-size="14" font-weight="700" text-anchor="end">Savings</text>
        ${ticks}
        <g class="cashflow-hover-ui" opacity="0" pointer-events="none">
          <line class="hover-crosshair" x1="${margin.left}" x2="${margin.left}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="#d8e2eb" stroke-width="1.2" stroke-dasharray="5 6" opacity="0.72"/>
          <circle class="hover-checking-dot" cx="${margin.left}" cy="${margin.top}" r="6" fill="#60a5fa" stroke="#0f1319" stroke-width="3"/>
          <circle class="hover-savings-dot" cx="${margin.left}" cy="${margin.top}" r="6" fill="#f59e0b" stroke="#0f1319" stroke-width="3"/>
          <g class="hover-card-group" transform="translate(${margin.left + 14} ${margin.top + 8})">
            <rect class="hover-card" width="248" height="108" rx="8"/>
            <text class="hover-date" x="12" y="22"></text>
            <text x="12" y="48" fill="#60a5fa" font-weight="700">Checkings</text>
            <text class="hover-checking-value" x="236" y="48" text-anchor="end"></text>
            <text x="12" y="72" fill="#f59e0b" font-weight="700">Savings</text>
            <text class="hover-savings-value" x="236" y="72" text-anchor="end"></text>
            <text class="hover-events-value" x="12" y="96"></text>
          </g>
        </g>
        <rect class="chart-hitbox" x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}"/>
      </svg>
      <div class="chart-legend">
        <span class="legend-key"><span class="legend-swatch" style="background:#60a5fa"></span>Checkings - left axis</span>
        <span class="legend-key"><span class="legend-swatch" style="background:#f59e0b"></span>Savings - right axis</span>
        <span class="legend-key"><span class="legend-swatch" style="background:#94a3b8"></span>Event markers</span>
      </div>
    </div>
  `;
}

function renderNetWorthChart(points) {
  return renderLineChart({
    points,
    series: [
      { key: "netWorth", label: "Net Worth", color: "#2dd4bf" },
      { key: "investments", label: "Investments", color: "#a78bfa" },
      { key: "properties", label: "Properties", color: "#f59e0b" }
    ],
    showEvents: false
  });
}

function paddedDomain(values) {
  let min = Math.min(...values.map(num));
  let max = Math.max(...values.map(num));
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const pad = (max - min) * 0.08;
  return { min: min - pad, max: max + pad };
}

function renderLineChart({ points, series, showEvents }) {
  if (!points.length) return `<div class="empty">No forecast data yet.</div>`;
  const width = 1120;
  const height = 390;
  const margin = { top: 20, right: 28, bottom: 48, left: 76 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const values = points.flatMap((point) => series.map((item) => num(point[item.key])));
  let minY = Math.min(...values);
  let maxY = Math.max(...values);
  if (minY === maxY) {
    minY -= 1;
    maxY += 1;
  }
  const pad = (maxY - minY) * 0.08;
  minY -= pad;
  maxY += pad;
  const x = (index) => margin.left + (index / Math.max(points.length - 1, 1)) * plotW;
  const y = (value) => margin.top + (1 - (value - minY) / (maxY - minY)) * plotH;
  const grid = Array.from({ length: 5 }, (_, i) => {
    const ratio = i / 4;
    const value = maxY - ratio * (maxY - minY);
    const yy = margin.top + ratio * plotH;
    return `<line x1="${margin.left}" x2="${width - margin.right}" y1="${yy}" y2="${yy}" stroke="#28313c"/><text x="10" y="${yy + 4}" fill="#aab5c0" font-size="11">${money(value, 0)}</text>`;
  }).join("");
  const lines = series.map((item) => {
    const d = points.map((point, index) => `${x(index)},${y(point[item.key])}`).join(" ");
    return `<polyline points="${d}" fill="none" stroke="${item.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join("");
  const eventLines = showEvents ? points.map((point, index) => {
    if (!point.events.length) return "";
    const xx = x(index);
    return point.events.map((evt, j) => {
      const labelY = margin.top + 12 + (j * 54) % Math.max(plotH - 20, 50);
      return `
        <line x1="${xx}" x2="${xx}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="${evt.color}" stroke-width="1" stroke-dasharray="4 5" opacity="0.5"/>
        <text x="${xx + 4}" y="${labelY}" transform="rotate(90 ${xx + 4} ${labelY})" fill="${evt.color}" font-size="11" font-weight="700">${escapeSvg(evt.label)}</text>
      `;
    }).join("");
  }).join("") : "";
  const ticks = sampleIndexes(points.length, 8).map((index) => {
    const xx = x(index);
    return `<text x="${xx}" y="${height - 18}" fill="#aab5c0" font-size="11" text-anchor="middle">${points[index].date.slice(5)}</text>`;
  }).join("");
  const legend = series.map((item) => `<span class="legend-key"><span class="legend-swatch" style="background:${item.color}"></span>${item.label}</span>`).join("");
  const cardHeight = 36 + (series.length * 24);
  const hoverRows = series.map((item, index) => {
    const yy = 50 + (index * 24);
    return `
      <text x="12" y="${yy}" fill="${item.color}" font-weight="700">${escapeSvg(item.label)}</text>
      <text data-hover-series-key="${escapeAttr(item.key)}" x="252" y="${yy}" text-anchor="end"></text>
    `;
  }).join("");
  const hoverDots = series.map((item) => `<circle data-hover-dot-key="${escapeAttr(item.key)}" cx="${margin.left}" cy="${margin.top}" r="5.5" fill="${item.color}" stroke="#0f1319" stroke-width="3"/>`).join("");

  return `
    <div class="chart-box">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Forecast chart"
        data-line-chart="true"
        data-width="${width}"
        data-height="${height}"
        data-left="${margin.left}"
        data-right="${margin.right}"
        data-top="${margin.top}"
        data-bottom="${margin.bottom}"
        data-min-y="${minY}"
        data-max-y="${maxY}"
        data-card-width="264"
        data-card-height="${cardHeight}">
        <rect x="0" y="0" width="${width}" height="${height}" fill="#0f1319"/>
        ${grid}
        ${eventLines}
        ${lines}
        <line x1="${margin.left}" x2="${width - margin.right}" y1="${height - margin.bottom}" y2="${height - margin.bottom}" stroke="#3a4654"/>
        ${ticks}
        <g class="line-chart-hover-ui chart-hover-ui" opacity="0" pointer-events="none">
          <line class="hover-crosshair" x1="${margin.left}" x2="${margin.left}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="#d8e2eb" stroke-width="1.2" stroke-dasharray="5 6" opacity="0.72"/>
          ${hoverDots}
          <g class="hover-card-group" transform="translate(${margin.left + 14} ${margin.top + 8})">
            <rect class="hover-card" width="264" height="${cardHeight}" rx="8"/>
            <text class="hover-date" x="12" y="24"></text>
            ${hoverRows}
          </g>
        </g>
        <rect class="chart-hitbox" x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}"/>
      </svg>
      <div class="chart-legend">${legend}${showEvents ? `<span class="legend-key"><span class="legend-swatch" style="background:#94a3b8"></span>Event markers</span>` : ""}</div>
    </div>
  `;
}

function metric(label, value, detail, positive) {
  return `
    <div class="metric">
      <div class="metric-label">${label}</div>
      <div class="metric-value ${positive ? "positive" : "negative"}">${value}</div>
      <div class="metric-detail">${detail}</div>
    </div>
  `;
}

function renderComposition(snapshot) {
  const rows = [
    ["Cash", snapshot.cash, "#60a5fa"],
    ["Investments", snapshot.investments, "#a78bfa"],
    ["Property value", snapshot.propertyValue, "#f59e0b"],
    ["Debt", -(snapshot.debt + snapshot.propertyDebt), "#fb7185"]
  ];
  const assetRows = rows
    .filter(([label, value]) => label !== "Debt" && value > 0)
    .map(([label, value, color]) => ({ label, value, color }));
  const total = rows.reduce((sum, [, value]) => sum + Math.abs(value), 0) || 1;
  return `
    <div class="composition-layout">
      <div class="allocation-bars">
        ${rows.map(([label, value, color]) => `
          <div class="allocation-row">
            <strong title="${escapeAttr(label)}">${escapeHtml(label)}</strong>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.abs(value) / total * 100}%; background:${color}"></div></div>
            <span class="${value < 0 ? "negative" : ""}">${money(value)}</span>
          </div>
        `).join("")}
      </div>
      <div class="composition-pie pie-panel">
        ${renderPieChart(assetRows, { size: 270 })}
      </div>
    </div>
  `;
}

function renderPieChart(rows, options = {}) {
  const positiveRows = rows.filter((row) => num(row.value) > 0);
  const total = positiveRows.reduce((sum, row) => sum + num(row.value), 0);
  if (!positiveRows.length || total <= 0) return `<div class="empty pie-empty">No positive values yet.</div>`;

  const size = options.size || 240;
  const canvasSize = Math.round(size * 1.34);
  const offset = (canvasSize - size) / 2;
  const center = size / 2;
  const radius = (size / 2) - 18;
  const insideLabelRadius = radius * 0.6;
  const outsideLabelRadius = radius + 28;
  let startAngle = -90;

  const slices = positiveRows.map((row) => {
    const share = num(row.value) / total;
    const endAngle = startAngle + (share * 360);
    const midAngle = startAngle + ((endAngle - startAngle) / 2);
    const slice = {
      ...row,
      share,
      startAngle,
      endAngle,
      midAngle
    };
    startAngle = endAngle;
    return slice;
  });

  const paths = slices.length === 1
    ? `<circle cx="${center}" cy="${center}" r="${radius}" fill="${slices[0].color}"><title>${escapeSvg(slices[0].label)} ${pct(slices[0].share)}</title></circle>`
    : slices.map((slice) => `
      <path d="${pieSlicePath(center, center, radius, slice.startAngle, slice.endAngle)}" fill="${slice.color}" stroke="#0d1319" stroke-width="2">
        <title>${escapeSvg(slice.label)} ${pct(slice.share)}</title>
      </path>
    `).join("");

  const labels = slices.map((slice) => {
    const outside = slice.share < 0.18;
    const point = polarPoint(center, center, outside ? outsideLabelRadius : insideLabelRadius, slice.midAngle);
    const lineStart = polarPoint(center, center, radius * 0.96, slice.midAngle);
    const lineEnd = polarPoint(center, center, outsideLabelRadius - 12, slice.midAngle);
    const textAnchor = outside ? (point.x >= center ? "start" : "end") : "middle";
    const x = outside ? point.x + (point.x >= center ? 4 : -4) : point.x;
    const fontSize = outside ? 10 : 11;
    const label = pieSliceLabel(slice.label);
    return `
      ${outside ? `<line x1="${lineStart.x}" y1="${lineStart.y}" x2="${lineEnd.x}" y2="${lineEnd.y}" stroke="${slice.color}" stroke-width="1.5" opacity="0.95"/>` : ""}
      <text x="${x}" y="${point.y - 3}" fill="#ffffff" font-size="${fontSize}" font-weight="800" text-anchor="${textAnchor}">
        <tspan x="${x}" dy="0">${escapeSvg(label)}</tspan>
        <tspan x="${x}" dy="${fontSize + 2}">${pct(slice.share)}</tspan>
      </text>
    `;
  }).join("");

  return `
    <div class="pie-chart-wrap">
      ${options.title ? `<div class="pie-title">${escapeHtml(options.title)}</div>` : ""}
      <svg class="pie-chart" viewBox="0 0 ${canvasSize} ${canvasSize}" role="img" aria-label="${escapeAttr(options.title || "Composition")} pie chart">
        <g transform="translate(${offset} ${offset})">
          ${paths}
          ${labels}
        </g>
      </svg>
    </div>
  `;
}

function pieSliceLabel(label) {
  const text = String(label || "");
  if (text.toLowerCase() === "property value") return "Property";
  return text.length > 14 ? `${text.slice(0, 12)}...` : text;
}

function pieSlicePath(cx, cy, radius, startAngle, endAngle) {
  const start = polarPoint(cx, cy, radius, endAngle);
  const end = polarPoint(cx, cy, radius, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? "0" : "1";
  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${radius} ${radius} 0 ${largeArc} 0 ${end.x} ${end.y}`,
    "Z"
  ].join(" ");
}

function polarPoint(cx, cy, radius, angleDegrees) {
  const angle = (angleDegrees - 90) * Math.PI / 180;
  return {
    x: cx + (radius * Math.cos(angle)),
    y: cy + (radius * Math.sin(angle))
  };
}

function renderFinancialFreedomSection(freedom) {
  const gap = freedom.fiNumber - freedom.investableNetWorth;
  return `
    <section class="band">
      <div class="section-header">
        <div>
          <h2>Financial Freedom</h2>
          <p>Investable assets, required portfolio size, and the current pace toward optional work.</p>
        </div>
      </div>
      <div class="grid cols-4">
        ${metric("Freedom Number", money(freedom.fiNumber), `${money(freedom.targetMonthlySpend)}/mo at ${pct(freedom.safeWithdrawalRate)} SWR`, true)}
        ${metric("Investable Assets", money(freedom.investableNetWorth), `${pct(freedom.progress)} of target`, freedom.progress >= 0.5)}
        ${metric("Remaining Gap", money(Math.max(0, gap)), freedom.yearsToFreedom == null ? "Set income/contribution inputs" : `${freedom.yearsToFreedom.toFixed(1)} years at current pace`, gap <= 0)}
        ${metric("Savings Rate", pct(freedom.savingsRate), `Target ${pct(freedom.targetSavingsRate)}`, freedom.savingsRate >= freedom.targetSavingsRate)}
      </div>
      <div class="planning-grid">
        <div class="progress-panel">
          ${progressRow("Investable progress", freedom.progress, `${money(freedom.investableNetWorth)} / ${money(freedom.fiNumber)}`, "#75d0c3")}
          ${progressRow("Emergency fund", freedom.emergencyProgress, `${money(freedom.cash)} / ${money(freedom.emergencyTarget)}`, "#60a5fa")}
          ${progressRow("Net worth coverage", freedom.netWorthProgress, `${money(freedom.netWorth)} against the same target`, "#d9a441")}
        </div>
        <div class="form-grid planning-controls">
          ${settingInput("Monthly spend target", "planning.targetMonthlySpend", freedom.targetMonthlySpend, "number")}
          ${settingInput("Safe withdrawal rate", "planning.safeWithdrawalRate", freedom.safeWithdrawalRate, "number")}
          ${settingInput("Monthly income", "spending.monthlyIncome", freedom.monthlyIncomeInput, "number")}
          ${settingInput("Target savings rate", "spending.targetSavingsRate", freedom.targetSavingsRate, "number")}
        </div>
      </div>
    </section>
  `;
}

function renderGoalTrackerSection(data, snapshot) {
  const goals = data.settings.goals || [];
  const rows = goals.map((goal) => goalProgress(goal, snapshot));
  const activeProgress = rows.length ? mean(rows.map((row) => clamp(row.progress, 0, 1))) : 0;
  return `
    <section class="band flush">
      <div class="section-header" style="padding: 16px 16px 4px">
        <div>
          <h2>Goal Tracker</h2>
          <p>Native dashboard goals tied to cash, investments, net worth, property equity, or manual progress.</p>
        </div>
        <div class="goal-score">
          <span>${pct(activeProgress)}</span>
          <small>average progress</small>
        </div>
      </div>
      ${goalTable(rows)}
      <div style="padding: 14px 16px">
        <form id="add-goal-form" class="inline-form compact">
          ${field("Goal", "name", "New goal")}
          ${selectField("Tracks", "category", goalCategoryOptions())}
          ${field("Manual current", "current", "0", "number")}
          ${field("Target", "target", "10000", "number")}
          <button class="primary-button" type="submit">Add goal</button>
        </form>
      </div>
    </section>
  `;
}

function renderSpendingIntelligenceSection(spending) {
  return `
    <section class="band">
      <div class="section-header">
        <div>
          <h2>Spending Intelligence</h2>
          <p>Turns recurring outflows into savings rate, runway, and category pressure signals.</p>
        </div>
      </div>
      <div class="grid cols-4">
        ${metric("Monthly Income", money(spending.monthlyIncome), spending.usesManualIncome ? "Manual planning input" : "Estimated from cash-flow rules", true)}
        ${metric("Committed Spend", money(spending.committedSpend), `${money(spending.automatedSavings)} automated savings`, spending.committedSpend <= spending.monthlyIncome)}
        ${metric("Savings Rate", pct(spending.savingsRate), `Target ${pct(spending.targetSavingsRate)}`, spending.savingsRate >= spending.targetSavingsRate)}
        ${metric("Cash Runway", spending.runwayMonths == null ? "n/a" : `${spending.runwayMonths.toFixed(1)} mo`, "Liquid cash divided by committed spend", spending.runwayMonths == null || spending.runwayMonths >= 6)}
      </div>
      <div class="spending-layout">
        <div>
          <h3>Outflow Mix</h3>
          ${spendingCategoryBars(spending.categories, spending.committedSpend)}
        </div>
        <div class="spending-panel">
          <div>
            <span class="metric-label">Free cash after plan</span>
            <strong class="${spending.freeCashAfterPlan < 0 ? "negative" : "positive"}">${money(spending.freeCashAfterPlan)}</strong>
          </div>
          <div>
            <span class="metric-label">Target monthly savings</span>
            <strong>${money(spending.targetMonthlySavings)}</strong>
          </div>
          <div>
            <span class="metric-label">Lifestyle budget gap</span>
            <strong class="${spending.discretionaryGap < 0 ? "negative" : "positive"}">${money(spending.discretionaryGap)}</strong>
          </div>
        </div>
        <div class="form-grid planning-controls">
          ${settingInput("Manual monthly income", "spending.monthlyIncome", spending.monthlyIncomeInput, "number")}
          ${settingInput("Target savings rate", "spending.targetSavingsRate", spending.targetSavingsRate, "number")}
          ${settingInput("Lifestyle budget", "spending.discretionaryBudget", spending.discretionaryBudget, "number")}
          ${settingInput("Emergency months", "planning.emergencyFundMonths", spending.emergencyFundMonths, "number")}
        </div>
      </div>
    </section>
  `;
}

function renderStockScenarioEngine(data, analytics) {
  const scenarios = data.settings.stockScenarios || [];
  const rows = scenarios.map((scenario) => stockScenarioProjection(scenario, analytics));
  return `
    ${analytics.totalValue ? scenarioSummary(rows, analytics) : `<div class="empty">Add positive-value stock holdings to run scenario projections.</div>`}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Scenario</th>
            <th class="numeric">Years</th>
            <th class="numeric">Monthly Buy</th>
            <th class="numeric">Return Tilt</th>
            <th class="numeric">Volatility</th>
            <th class="numeric">Expected Final</th>
            <th class="numeric">90% Range</th>
            <th class="numeric">Gain</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${scenarioInputCell(row.scenario, "name")}</td>
              <td class="numeric">${scenarioInputCell(row.scenario, "years", "number")}</td>
              <td class="numeric">${scenarioInputCell(row.scenario, "monthlyContribution", "number")}</td>
              <td class="numeric">${scenarioInputCell(row.scenario, "annualReturnAdjustment", "number", "0.001")}</td>
              <td class="numeric">${scenarioInputCell(row.scenario, "volatilityMultiplier", "number", "0.01")}</td>
              <td class="numeric">${money(row.expectedFinal)}</td>
              <td class="numeric">${money(row.p5)} to ${money(row.p95)}</td>
              <td class="numeric ${row.expectedGain < 0 ? "negative" : "positive"}">${money(row.expectedGain)}</td>
              <td><button class="danger-button" data-delete="scenarios:${row.scenario.id}" type="button">Delete</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
    <div style="padding: 14px 16px">
      <form id="add-scenario-form" class="inline-form compact">
        ${field("Scenario", "name", "New case")}
        ${field("Years", "years", "10", "number")}
        ${field("Monthly buy", "monthlyContribution", "0", "number")}
        ${field("Return tilt", "annualReturnAdjustment", "0", "number", "0.001")}
        ${field("Vol multiplier", "volatilityMultiplier", "1", "number", "0.01")}
        <button class="primary-button" type="submit">Add scenario</button>
      </form>
    </div>
  `;
}

function computeFinancialFreedom(data, snapshot, analytics) {
  const planning = data.settings.planning || {};
  const spending = data.settings.spending || {};
  const targetMonthlySpend = Math.max(0, num(planning.targetMonthlySpend) || estimateMonthlyCommittedSpend(data));
  const safeWithdrawalRate = clamp(num(planning.safeWithdrawalRate, 0.04), 0.01, 0.12);
  const fiNumber = targetMonthlySpend > 0 ? (targetMonthlySpend * 12) / safeWithdrawalRate : 0;
  const monthlyIncome = estimateMonthlyIncome(data);
  const monthlyIncomeInput = num(spending.monthlyIncome);
  const fixedSpend = estimateMonthlyCommittedSpend(data);
  const monthlyContribution = monthlyIncome > 0 ? Math.max(0, monthlyIncome - fixedSpend) : estimateMonthlySavingsTransfers(data.cashflow || {});
  const investableNetWorth = Math.max(0, snapshot.cash + snapshot.investments);
  const annualReturn = analytics && analytics.expectedReturn ? analytics.expectedReturn : 0.07;
  const emergencyTarget = fixedSpend * Math.max(1, num(planning.emergencyFundMonths, 6));

  return {
    fiNumber,
    targetMonthlySpend,
    safeWithdrawalRate,
    investableNetWorth,
    cash: snapshot.cash,
    netWorth: snapshot.netWorth,
    progress: fiNumber > 0 ? investableNetWorth / fiNumber : 0,
    netWorthProgress: fiNumber > 0 ? Math.max(0, snapshot.netWorth) / fiNumber : 0,
    emergencyTarget,
    emergencyProgress: emergencyTarget > 0 ? snapshot.cash / emergencyTarget : 0,
    yearsToFreedom: yearsToTarget(investableNetWorth, fiNumber, monthlyContribution, annualReturn),
    savingsRate: monthlyIncome > 0 ? monthlyContribution / monthlyIncome : 0,
    targetSavingsRate: clamp(num(spending.targetSavingsRate, 0.25), 0, 0.95),
    monthlyIncomeInput
  };
}

function computeSpendingIntelligence(data, snapshot) {
  const cf = data.cashflow || {};
  const settings = data.settings.spending || {};
  const planning = data.settings.planning || {};
  const monthlyIncomeInput = num(settings.monthlyIncome);
  const monthlyIncome = estimateMonthlyIncome(data);
  const bills = (cf.bills || []).filter((bill) => bill.enabled !== false);
  const billSpend = bills.reduce((sum, bill) => sum + Math.max(0, num(bill.amount)), 0);
  const automatedSavings = estimateMonthlySavingsTransfers(cf);
  const committedSpend = billSpend;
  const plannedOutflow = committedSpend + automatedSavings;
  const freeCashAfterPlan = monthlyIncome - plannedOutflow;
  const savingsCapacity = automatedSavings + Math.max(0, freeCashAfterPlan);
  const targetSavingsRate = clamp(num(settings.targetSavingsRate, 0.25), 0, 0.95);
  const discretionaryBudget = Math.max(0, num(settings.discretionaryBudget));
  const lifestyleSpend = bills
    .filter((bill) => spendingCategoryForBill(bill) === "Lifestyle")
    .reduce((sum, bill) => sum + Math.max(0, num(bill.amount)), 0);
  const categories = spendingCategories(bills);

  return {
    monthlyIncome,
    monthlyIncomeInput,
    usesManualIncome: monthlyIncomeInput > 0,
    committedSpend,
    automatedSavings,
    freeCashAfterPlan,
    savingsRate: monthlyIncome > 0 ? savingsCapacity / monthlyIncome : 0,
    targetSavingsRate,
    targetMonthlySavings: monthlyIncome * targetSavingsRate,
    discretionaryBudget,
    discretionaryGap: discretionaryBudget - lifestyleSpend,
    runwayMonths: committedSpend > 0 ? snapshot.cash / committedSpend : null,
    emergencyFundMonths: num(planning.emergencyFundMonths, 6),
    categories
  };
}

function estimateMonthlyIncome(data) {
  const cf = data.cashflow || {};
  const manual = num((data.settings.spending || {}).monthlyIncome);
  if (manual > 0) return manual;
  const accountBalances = cashAccountBalances(data.accounts || []);
  return (cf.recurringPay || [])
    .filter((row) => row.enabled !== false)
    .reduce((sum, row) => {
      if (row.type === "apy") {
        const balance = row.account === "savings" ? accountBalances.savings : accountBalances.checking;
        return sum + monthlyEquivalentApyIncome(balance, row);
      }
      return sum + monthlyEquivalentAmount(row, num(row.amount));
    }, 0);
}

function estimateMonthlyCommittedSpend(data) {
  const cf = data.cashflow || {};
  const bills = (cf.bills || []).filter((bill) => bill.enabled !== false);
  return bills.reduce((sum, bill) => sum + Math.max(0, num(bill.amount)), 0);
}

function estimateMonthlySavingsTransfers(cf) {
  return (cf.transfers || [])
    .filter((row) => row.enabled !== false && row.to === "savings")
    .reduce((sum, row) => sum + Math.max(0, monthlyEquivalentAmount(row, num(row.amount))), 0);
}

function monthlyEquivalentAmount(row, amount) {
  const cadence = normalizedCadence(row.cadence);
  if (cadence === "daily") return amount * 30.4375;
  if (cadence === "weekly") return amount * 52 / 12;
  const occurrences = Math.max(1, parseDayList(row.schedule).length);
  return amount * occurrences;
}

function monthlyEquivalentApyIncome(balance, row) {
  if (balance <= 0) return 0;
  const cadence = normalizedCadence(row.cadence);
  const occurrences = cadence === "daily" ? 30.4375 : cadence === "weekly" ? 52 / 12 : Math.max(1, parseDayList(row.schedule).length);
  return balance * apyPeriodRate(num(row.amount), row.cadence, row.schedule) * occurrences;
}

function yearsToTarget(current, target, monthlyContribution, annualReturn) {
  if (!target || current >= target) return 0;
  if (monthlyContribution <= 0 && annualReturn <= 0) return null;
  const monthlyRate = annualReturn > -0.99 ? ((1 + annualReturn) ** (1 / 12)) - 1 : -0.99;
  let value = Math.max(0, current);
  for (let month = 1; month <= 960; month += 1) {
    value = (value * (1 + monthlyRate)) + monthlyContribution;
    if (value >= target) return month / 12;
  }
  return null;
}

function progressRow(label, progress, detail, color) {
  const pctValue = clamp(progress, 0, 1);
  return `
    <div class="progress-row">
      <div>
        <strong>${escapeHtml(label)}</strong>
        <span>${escapeHtml(detail)}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${pctValue * 100}%; background:${color}"></div>
      </div>
      <b>${pct(progress)}</b>
    </div>
  `;
}

function goalTable(rows) {
  if (!rows.length) return `<div class="empty">No goals yet. Add one below to start tracking progress.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Goal</th><th>Tracks</th><th class="numeric">Current</th><th class="numeric">Target</th><th>Progress</th><th></th></tr>
        </thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${goalInputCell(row.goal, "name")}</td>
              <td>${goalSelectCell(row.goal, "category", goalCategoryOptions())}</td>
              <td class="numeric">${row.goal.category === "manual" ? goalInputCell(row.goal, "current", "number") : money(row.current)}</td>
              <td class="numeric">${goalInputCell(row.goal, "target", "number")}</td>
              <td>${progressRow("", row.progress, `${money(row.current)} / ${money(row.target)}`, row.progress >= 1 ? "#74d78d" : "#75d0c3")}</td>
              <td><button class="danger-button" data-delete="goals:${row.goal.id}" type="button">Delete</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function goalProgress(goal, snapshot) {
  const target = Math.max(0, num(goal.target));
  const current = Math.max(0, goalCurrentValue(goal, snapshot));
  return {
    goal,
    current,
    target,
    progress: target > 0 ? current / target : 0
  };
}

function goalCurrentValue(goal, snapshot) {
  const propertyEquity = Math.max(0, snapshot.propertyValue - snapshot.propertyDebt);
  switch (goal.category) {
    case "cash":
      return snapshot.cash;
    case "investments":
      return snapshot.investments;
    case "netWorth":
      return snapshot.netWorth;
    case "propertyEquity":
      return propertyEquity;
    default:
      return num(goal.current);
  }
}

function goalCategoryOptions() {
  return [
    ["manual", "Manual"],
    ["cash", "Liquid cash"],
    ["investments", "Investments"],
    ["netWorth", "Net worth"],
    ["propertyEquity", "Property equity"]
  ];
}

function spendingCategories(bills) {
  const grouped = {};
  for (const bill of bills) {
    const category = spendingCategoryForBill(bill);
    grouped[category] = (grouped[category] || 0) + Math.max(0, num(bill.amount));
  }
  return Object.entries(grouped)
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

function spendingCategoryForBill(bill) {
  const label = String(bill.label || "").toLowerCase();
  if (bill.amountSource === "linkedCredit" || /\b(card|credit)\b/.test(label)) return "Card payments";
  if (/\b(car|auto|loan|mortgage|debt)\b/.test(label)) return "Debt and transport";
  if (/dining|shop|travel|entertain/.test(label)) return "Lifestyle";
  if (/rent|utility|phone|internet|insurance/.test(label)) return "Household";
  return "Recurring expenses";
}

function spendingCategoryBars(categories, total) {
  if (!categories.length) return `<div class="empty">No recurring outflows enabled.</div>`;
  return `
    <div class="allocation-bars">
      ${categories.map((row) => `
        <div class="allocation-row">
          <strong title="${escapeAttr(row.label)}">${escapeHtml(row.label)}</strong>
          <div class="bar-track"><div class="bar-fill" style="width:${total ? row.value / total * 100 : 0}%"></div></div>
          <span>${money(row.value)}</span>
        </div>
      `).join("")}
    </div>
  `;
}

function scenarioSummary(rows, analytics) {
  const best = rows.slice().sort((a, b) => b.expectedFinal - a.expectedFinal)[0];
  const defensive = rows.slice().sort((a, b) => b.p5 - a.p5)[0];
  return `
    <div class="grid cols-4" style="padding: 0 16px 14px">
      ${metric("Current Stock Book", money(analytics.totalValue), `${analytics.holdings.length} modeled positions`, true)}
      ${metric("Base Drift", pct(analytics.expectedReturn), `${pct(analytics.volatility)} vol`, analytics.expectedReturn >= 0)}
      ${metric("Highest Expected", best ? money(best.expectedFinal) : money(0), best ? escapeHtml(best.scenario.name) : "No scenarios", true)}
      ${metric("Best Downside", defensive ? money(defensive.p5) : money(0), defensive ? `${escapeHtml(defensive.scenario.name)} 5th percentile` : "No scenarios", true)}
    </div>
  `;
}

function stockScenarioProjection(scenario, analytics) {
  const years = Math.max(1, Math.round(num(scenario.years, 10)));
  const monthlyContribution = num(scenario.monthlyContribution);
  const annualReturn = clamp(num(analytics.expectedReturn) + num(scenario.annualReturnAdjustment), -0.95, 1.5);
  const volatility = clamp(num(analytics.volatility) * Math.max(0.05, num(scenario.volatilityMultiplier, 1)), 0, 2.5);
  const expectedFinal = futureValueWithMonthly(analytics.totalValue, monthlyContribution, annualReturn, years);
  return {
    scenario,
    years,
    monthlyContribution,
    annualReturn,
    volatility,
    expectedFinal,
    p5: scenarioQuantileValue(analytics.totalValue, monthlyContribution, annualReturn, volatility, years, -1.6448536269514722),
    p95: scenarioQuantileValue(analytics.totalValue, monthlyContribution, annualReturn, volatility, years, 1.6448536269514722),
    expectedGain: expectedFinal - analytics.totalValue - (monthlyContribution * years * 12)
  };
}

function futureValueWithMonthly(start, monthlyContribution, annualReturn, years) {
  const months = Math.max(0, Math.round(years * 12));
  const monthlyRate = annualReturn > -0.99 ? ((1 + annualReturn) ** (1 / 12)) - 1 : -0.99;
  let value = Math.max(0, num(start));
  for (let month = 0; month < months; month += 1) {
    value = (value * (1 + monthlyRate)) + monthlyContribution;
  }
  return value;
}

function scenarioQuantileValue(start, monthlyContribution, annualReturn, volatility, years, z) {
  if (!years) return start;
  const continuousReturn = Math.log1p(Math.max(-0.99, annualReturn));
  const multiplier = Math.exp((continuousReturn - (0.5 * volatility ** 2)) * years + (z * volatility * Math.sqrt(years)));
  const annualPathReturn = clamp(multiplier ** (1 / years) - 1, -0.95, 1.5);
  return futureValueWithMonthly(start, monthlyContribution, annualPathReturn, years);
}

function accountTable(accounts, editable) {
  if (!accounts.length) return `<div class="empty">No accounts yet.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Institution</th><th>Name</th><th>Category</th><th>Subtype</th><th class="numeric">Balance</th><th>Provider</th><th>Include</th>${editable ? "<th></th>" : ""}
          </tr>
        </thead>
        <tbody>
          ${accounts.map((account) => `
            <tr>
              <td>${editable ? inputCell(account, "institution") : escapeHtml(account.institution)}</td>
              <td>${editable ? inputCell(account, "name") : escapeHtml(account.name)}</td>
              <td>${editable ? selectCell(account, "category", ["checking", "savings", "credit", "loan", "investment", "crypto", "other"]) : pill(account.category)}</td>
              <td>${editable ? inputCell(account, "subtype") : escapeHtml(account.subtype || "")}</td>
              <td class="numeric">${editable ? inputCell(account, "balance", "number") : money(accountSignedValue(account))}</td>
              <td>${pill(account.provider || "manual")}</td>
              <td>${editable ? checkboxCell(account, "includeInNetWorth") : (account.includeInNetWorth === false ? "No" : "Yes")}</td>
              ${editable ? `<td><button class="danger-button" data-delete="accounts:${account.id}" type="button">Delete</button></td>` : ""}
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function billTable(bills) {
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Enabled</th><th>Label</th><th>Amount source</th><th>Linked card</th><th class="numeric">Amount</th><th class="numeric">Day</th><th>Color</th><th>Overrides</th><th></th></tr></thead>
        <tbody>
          ${bills.map((bill) => `
            <tr>
              <td>${checkboxBillCell(bill, "enabled")}</td>
              <td>${billInputCell(bill, "label")}</td>
              <td>${billSourceSelectCell(bill)}</td>
              <td>${billAccountSelectCell(bill)}</td>
              <td class="numeric">${billInputCell(bill, "amount", "number")}</td>
              <td class="numeric">${billInputCell(bill, "day", "number")}</td>
              <td>${billInputCell(bill, "color", "color")}</td>
              <td>${billInputCell(bill, "overrides")}</td>
              <td><button class="danger-button" data-delete="bills:${bill.id}" type="button">Delete</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function recurringPayTable(rows) {
  if (!rows.length) return `<div class="empty">No recurring pay rows yet. Add income, APY interest, or other credits below.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Enabled</th><th>Label</th><th>Type</th><th>Account</th><th>Cadence</th><th class="numeric">Amount/APY</th><th>Schedule</th><th>Color</th><th>Overrides</th><th></th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${incomeCheckboxCell(row, "enabled")}</td>
              <td>${incomeInputCell(row, "label")}</td>
              <td>${incomeSelectCell(row, "type", INCOME_TYPE_OPTIONS)}</td>
              <td>${incomeSelectCell(row, "account", CASH_ACCOUNT_OPTIONS)}</td>
              <td>${incomeSelectCell(row, "cadence", CASH_CADENCE_OPTIONS)}</td>
              <td class="numeric">${incomeInputCell(row, "amount", "number", "any")}</td>
              <td>${incomeInputCell(row, "schedule")}</td>
              <td>${incomeInputCell(row, "color", "color")}</td>
              <td>${incomeInputCell(row, "overrides")}</td>
              <td><button class="danger-button" data-delete="income:${row.id}" type="button">Delete</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function transferTable(rows) {
  if (!rows.length) return `<div class="empty">No recurring transfers yet. Add one below to move cash between checking and savings.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Enabled</th><th>Label</th><th>From</th><th>To</th><th>Cadence</th><th class="numeric">Amount</th><th>Schedule</th><th>Mode</th><th>Color</th><th>Overrides</th><th></th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${transferCheckboxCell(row, "enabled")}</td>
              <td>${transferInputCell(row, "label")}</td>
              <td>${transferSelectCell(row, "from", CASH_ACCOUNT_OPTIONS)}</td>
              <td>${transferSelectCell(row, "to", CASH_ACCOUNT_OPTIONS)}</td>
              <td>${transferSelectCell(row, "cadence", CASH_CADENCE_OPTIONS)}</td>
              <td class="numeric">${transferInputCell(row, "amount", "number", "any")}</td>
              <td>${transferInputCell(row, "schedule")}</td>
              <td>${transferSelectCell(row, "amountMode", TRANSFER_MODE_OPTIONS)}</td>
              <td>${transferInputCell(row, "color", "color")}</td>
              <td>${transferInputCell(row, "overrides")}</td>
              <td><button class="danger-button" data-delete="transfers:${row.id}" type="button">Delete</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderPortfolioQuant(analytics) {
  const portfolio = analytics.quant && analytics.quant.portfolio;
  if (!portfolio) return `<div class="empty">Add positive-value holdings to see portfolio and position-level models.</div>`;
  return `
    <div class="model-metric-grid">
      ${metric("1Y Expected", money(portfolio.oneYear.expectedValue), "Monte Carlo mean", portfolio.oneYear.expectedValue >= portfolio.totalValue)}
      ${metric("1Y Downside", money(portfolio.oneYear.p5), "5th percentile", portfolio.oneYear.p5 >= portfolio.totalValue)}
      ${metric("1Y Upside", money(portfolio.oneYear.p95), "95th percentile", true)}
      ${metric("Loss Odds", pct(portfolio.oneYear.probabilityLoss), "Ends below today", portfolio.oneYear.probabilityLoss < 0.45)}
      ${metric("Diversification", pct(portfolio.diversificationBenefit), "Vol reduction estimate", true)}
    </div>
    <div class="quant-summary">
      <div>
        <span class="metric-label">Portfolio Drift</span>
        <strong>${pct(portfolio.annualDrift)}</strong>
      </div>
      <div>
        <span class="metric-label">Portfolio Volatility</span>
        <strong>${pct(portfolio.annualVolatility)}</strong>
      </div>
      <div>
        <span class="metric-label">1Y VaR / CVaR</span>
        <strong>${pct(portfolio.oneYear.var95)} / ${pct(portfolio.oneYear.cvar95)}</strong>
      </div>
      <div>
        <span class="metric-label">Simulation Paths</span>
        <strong>${(MONTE_CARLO_PATHS * 2).toLocaleString("en-US")}</strong>
      </div>
    </div>
    ${renderPositionAnalysisTable(analytics.quant.holdings)}
  `;
}

function renderPositionAnalysisTable(models) {
  if (!models.length) return "";
  const rows = models.slice().sort((a, b) => b.value - a.value);
  return `
    <div class="table-wrap quant-table">
      <table>
        <thead>
          <tr>
            <th>Position</th>
            <th>Data</th>
            <th class="numeric">Weight</th>
            <th class="numeric">Price</th>
            <th class="numeric">Drift</th>
            <th class="numeric">Vol</th>
            <th>Signals</th>
            <th class="numeric">1Y Expected</th>
            <th class="numeric">1Y MC 5 / 50 / 95</th>
            <th class="numeric">Loss Odds</th>
            <th class="numeric">VaR / CVaR</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((model) => `
            <tr>
              <td>
                <div class="security-symbol" title="${escapeAttr(model.symbol)}">${escapeHtml(model.symbol)}</div>
                <div class="table-subtext" title="${escapeAttr(model.name)}">${escapeHtml(model.name)}</div>
              </td>
              <td>
                <div>${escapeHtml(model.dataSource)}</div>
                <div class="table-subtext">${model.marketDataUpdatedAt ? formatDateTime(model.marketDataUpdatedAt) : `${model.sampleDays} price sessions`}</div>
              </td>
              <td class="numeric">${pct(model.weight)}</td>
              <td class="numeric">${money(model.currentPrice, 2)}</td>
              <td class="numeric ${model.annualDrift < 0 ? "negative" : "positive"}">${pct(model.annualDrift)}</td>
              <td class="numeric">${pct(model.annualVolatility)}</td>
              <td>${signalPills(model)}</td>
              <td class="numeric">${money(model.oneYear.expectedValue, 2)}</td>
              <td class="numeric">${money(model.oneYear.p5, 2)} / ${money(model.oneYear.p50, 2)} / ${money(model.oneYear.p95, 2)}</td>
              <td class="numeric ${model.oneYear.probabilityLoss > 0.5 ? "negative" : ""}">${pct(model.oneYear.probabilityLoss)}</td>
              <td class="numeric ${model.oneYear.var95 < 0 ? "negative" : ""}">${pct(model.oneYear.var95)} / ${pct(model.oneYear.cvar95)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function signalPills(model) {
  const indicators = model.indicators || {};
  const rsi = indicators.rsi14;
  const macd = indicators.macd;
  const momentum = indicators.momentum50;
  return `
    <div class="signal-stack">
      ${miniPill(rsi == null ? "RSI n/a" : `RSI ${rsi.toFixed(0)}`, rsi == null ? "neutral" : rsi > 70 ? "warn" : rsi < 30 ? "good" : "neutral")}
      ${miniPill(macd ? `MACD ${macd.histogram >= 0 ? "+" : ""}${macd.histogram.toFixed(2)}` : "MACD n/a", macd && macd.histogram < 0 ? "bad" : macd ? "good" : "neutral")}
      ${miniPill(indicators.trend || "Manual", ["Downtrend", "Negative"].includes(indicators.trend) ? "bad" : ["Uptrend", "Positive"].includes(indicators.trend) ? "good" : "neutral")}
      ${miniPill(momentum == null ? "50D n/a" : `50D ${pct(momentum)}`, momentum == null ? "neutral" : momentum < 0 ? "bad" : "good")}
    </div>
  `;
}

function miniPill(label, tone = "neutral") {
  return `<span class="signal-pill ${tone}">${escapeHtml(label)}</span>`;
}

function holdingTable(holdings) {
  if (!holdings.length) return `<div class="empty">No holdings yet. Add holdings manually or connect Plaid investments.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Account</th><th>Symbol</th><th>Name</th><th>Class</th><th class="numeric">Qty</th><th class="numeric">Price</th><th class="numeric">Value</th><th class="numeric">Return</th><th class="numeric">Vol</th><th>Market data</th><th></th></tr></thead>
        <tbody>
          ${holdings.map((holding) => `
            <tr>
              <td>${holdingAccountName(holding.accountId)}</td>
              <td>${holdingInputCell(holding, "symbol")}${holding.originalSymbol ? `<div class="table-subtext">Alias for ${escapeHtml(holding.originalSymbol)}</div>` : ""}</td>
              <td>${holdingInputCell(holding, "name")}${holding.aliasNote ? `<div class="table-subtext">${escapeHtml(holding.aliasNote)}</div>` : ""}</td>
              <td>${holdingInputCell(holding, "assetClass")}</td>
              <td class="numeric">${holdingInputCell(holding, "quantity", "number")}</td>
              <td class="numeric">${holdingInputCell(holding, "price", "number")}</td>
              <td class="numeric">${money(holdingValue(holding))}</td>
              <td class="numeric">${holdingInputCell(holding, "expectedReturn", "number", "0.001")}</td>
              <td class="numeric">${holdingInputCell(holding, "volatility", "number", "0.001")}</td>
              <td><div class="table-subtext">${escapeHtml(holding.marketDataSource || "Manual")}</div><div class="table-subtext">${holding.marketDataUpdatedAt ? formatDateTime(holding.marketDataUpdatedAt) : ""}</div></td>
              <td><button class="danger-button" data-delete="holdings:${holding.id}" type="button">Delete</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderModelSources() {
  return `
    <div class="source-grid">
      ${MODEL_SOURCES.map((source) => `
        <div class="source-item">
          <div>
            <strong>${escapeHtml(source.title)}</strong>
            <span>${escapeHtml(source.detail)}</span>
          </div>
          <button class="text-button" type="button" data-open-url="${escapeAttr(source.url)}">Open</button>
        </div>
      `).join("")}
    </div>
    <p class="note" style="margin: 12px 0 0">
      Forecasts are statistical scenarios, not guarantees. Public tickers use downloaded daily closes when available; private units and unsupported symbols use the editable assumptions in Holdings.
    </p>
  `;
}

function propertyTable(properties) {
  if (!properties.length) return `<div class="empty">No properties yet.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Name</th><th>Address</th><th class="numeric">Value</th><th>Source</th><th class="numeric">Mortgage</th><th class="numeric">Equity</th><th class="numeric">Appreciation</th><th>Notes</th><th>Include</th><th></th></tr></thead>
        <tbody>
          ${properties.map((property) => `
            <tr>
              <td>${propertyInputCell(property, "name")}</td>
              <td>${propertyInputCell(property, "address")}</td>
              <td class="numeric">${propertyInputCell(property, "value", "number")}</td>
              <td>${propertyInputCell(property, "valueSource")}</td>
              <td class="numeric">${propertyInputCell(property, "mortgageBalance", "number")}</td>
              <td class="numeric">${money(num(property.value) - num(property.mortgageBalance))}</td>
              <td class="numeric">${propertyInputCell(property, "appreciationRate", "number", "0.001")}</td>
              <td>${propertyInputCell(property, "notes")}</td>
              <td>${propertyCheckboxCell(property, "includeInNetWorth")}</td>
              <td><button class="danger-button" data-delete="properties:${property.id}" type="button">Delete</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function eventTable(events) {
  if (!events.length) return `<div class="empty">No upcoming events in the selected range.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Event</th><th class="numeric">Amount</th><th class="numeric">Checking</th><th class="numeric">Savings</th></tr></thead>
        <tbody>
          ${events.map(({ row, event: evt }) => `
            <tr>
              <td>${row.date}</td>
              <td>${eventChip(evt)}</td>
              <td class="numeric ${evt.amount < 0 ? "negative" : "positive"}">${money(evt.amount)}</td>
              <td class="numeric">${money(row.checking)}</td>
              <td class="numeric">${money(row.savings)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function forecastTable(rows) {
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Events</th><th>Change</th><th class="numeric">Checkings</th><th class="numeric">Savings</th><th class="numeric">Investments</th><th class="numeric">Net Worth</th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${row.date}</td>
              <td>${row.events.map(eventChip).join("")}</td>
              <td>${eventDeltaCell(row.events)}</td>
              <td class="numeric">${money(row.checking)}</td>
              <td class="numeric">${money(row.savings)}</td>
              <td class="numeric">${money(row.investments)}</td>
              <td class="numeric">${money(row.netWorth)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function eventDeltaCell(events) {
  if (!events.length) return "";
  return events.map(eventDeltaChip).join("");
}

function eventDeltaChip(evt) {
  const amount = num(evt.amount);
  const className = amount < 0 ? "negative" : "positive";
  const label = `${amount >= 0 ? "+" : ""}${money(amount)}`;
  return `<span class="event-delta ${className}">${escapeHtml(label)}</span>`;
}

function renderAllocation(analytics) {
  if (!analytics.holdings.length) return `<div class="empty">Add holdings to see stock and asset-class breakdowns.</div>`;
  const symbolRows = analytics.bySymbol.slice(0, 12);
  const classRows = analytics.byAssetClass;
  return `
    <div class="allocation-content">
      <h3 style="font-size: 14px; margin: 0 0 10px">By Symbol</h3>
      ${allocationBarRows(symbolRows, analytics.totalValue)}
      <h3 style="font-size: 14px; margin: 18px 0 10px">By Asset Class</h3>
      ${allocationBarRows(classRows, analytics.totalValue)}
      <div class="allocation-pie-grid">
        <div class="pie-panel">
          ${renderPieChart(portfolioPieRows(symbolRows), { title: "By Symbol", size: 210 })}
        </div>
        <div class="pie-panel">
          ${renderPieChart(portfolioPieRows(classRows), { title: "By Asset Class", size: 210 })}
        </div>
      </div>
    </div>
  `;
}

function portfolioPieRows(rows) {
  return rows.map((row, index) => ({
    label: displayCategoryLabel(row.label),
    value: row.value,
    color: portfolioChartColor(index)
  }));
}

function portfolioChartColor(index) {
  const colors = ["#75d0c3", "#a78bfa", "#60a5fa", "#f59e0b", "#74d78d", "#fb7185", "#d9a441", "#94a3b8"];
  return colors[index % colors.length];
}

function allocationBarRows(rows, total) {
  return `
    <div class="allocation-bars">
      ${rows.map((row) => `
        <div class="allocation-row">
          <strong title="${escapeAttr(displayCategoryLabel(row.label))}">${escapeHtml(displayCategoryLabel(row.label))}</strong>
          <div class="bar-track"><div class="bar-fill" style="width:${total ? row.value / total * 100 : 0}%"></div></div>
          <span>${money(row.value)}</span>
        </div>
      `).join("")}
    </div>
  `;
}

function renderOptimization(analytics) {
  const opt = analytics.optimization;
  if (!opt) return `<div class="empty">At least two positive-value holdings are needed for optimization.</div>`;
  return `
    <div class="grid cols-2">
      <div>
        <h3 style="font-size: 14px; margin: 0 0 8px">Max Sharpe</h3>
        ${optimizationBlock(opt.bestSharpe, analytics.holdings, analytics.totalValue)}
      </div>
      <div>
        <h3 style="font-size: 14px; margin: 0 0 8px">Minimum Variance</h3>
        ${optimizationBlock(opt.minVariance, analytics.holdings, analytics.totalValue)}
      </div>
    </div>
    <p class="note frontier-note">
      Each dot is a possible allocation across your holdings. Farther right means more volatility; higher means more expected return.
      The highlighted points are your current allocation, the sampled max-Sharpe portfolio, and the sampled minimum-variance portfolio.
    </p>
    ${renderEfficientScatter(opt.points, opt.bestSharpe, opt.minVariance, opt.current)}
  `;
}

function optimizationBlock(candidate, holdings, totalValue) {
  return `
    <div class="note">
      Return ${pct(candidate.expectedReturn)}<br/>
      Volatility ${pct(candidate.volatility)}<br/>
      Sharpe ${candidate.sharpe.toFixed(2)}
    </div>
    <div style="margin-top: 10px">
      ${holdings.map((holding, index) => `<div class="allocation-row"><strong title="${escapeAttr(holding.symbol)}">${escapeHtml(holding.symbol)}</strong><div class="bar-track"><div class="bar-fill" style="width:${candidate.weights[index] * 100}%"></div></div><span>${money(candidate.weights[index] * totalValue)}</span></div>`).join("")}
    </div>
  `;
}

function displayCategoryLabel(label) {
  const text = String(label || "");
  const normalized = text.trim().toLowerCase();
  if (normalized === "etf") return "ETF";
  if (normalized === "equity") return "Equity";
  if (normalized === "crypto") return "Crypto";
  if (normalized === "bond") return "Bond";
  if (normalized === "cash") return "Cash";
  return text;
}

function renderEfficientScatter(points, bestSharpe = null, minVariance = null, current = null) {
  const width = 760;
  const height = 280;
  if (!points.length) return "";
  const domainPoints = points.concat([bestSharpe, minVariance, current].filter(Boolean));
  const minVolRaw = Math.min(...domainPoints.map((point) => point.volatility));
  const maxVolRaw = Math.max(...domainPoints.map((point) => point.volatility), 0.01);
  const volSpan = Math.max(maxVolRaw - minVolRaw, 0.01);
  const minVol = Math.max(0, minVolRaw - (volSpan * 0.12));
  const maxVol = maxVolRaw + (volSpan * 0.12);
  const minRet = Math.min(...domainPoints.map((point) => point.expectedReturn));
  const maxRet = Math.max(...domainPoints.map((point) => point.expectedReturn));
  const retSpan = maxRet - minRet || 1;
  const minRetDomain = minRet - (retSpan * 0.12);
  const maxRetDomain = maxRet + (retSpan * 0.12);
  const ySpan = maxRetDomain - minRetDomain || 1;
  const margin = { left: 54, right: 30, top: 42, bottom: 44 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const pointX = (point) => margin.left + ((point.volatility - minVol) / (maxVol - minVol || 1)) * plotW;
  const pointY = (point) => height - margin.bottom - ((point.expectedReturn - minRetDomain) / ySpan) * plotH;
  return `
    <svg class="efficient-frontier-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Efficient frontier sample">
      <text x="14" y="22" fill="#aab5c0" font-size="11">Efficient frontier sample</text>
      <text x="${width / 2}" y="${height - 10}" fill="#aab5c0" font-size="10" text-anchor="middle">Risk / volatility</text>
      <text x="13" y="${height / 2}" fill="#aab5c0" font-size="10" transform="rotate(-90 13 ${height / 2})" text-anchor="middle">Expected return</text>
      <line x1="${margin.left}" x2="${width - margin.right}" y1="${height - margin.bottom}" y2="${height - margin.bottom}" stroke="#394957"/>
      <line x1="${margin.left}" x2="${margin.left}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="#394957"/>
      ${points.map((point) => {
        return `<circle cx="${pointX(point)}" cy="${pointY(point)}" r="3.1" fill="#2dd4bf" opacity="0.58"/>`;
      }).join("")}
      ${minVariance ? `<circle cx="${pointX(minVariance)}" cy="${pointY(minVariance)}" r="6" fill="#f59e0b" stroke="#0f1319" stroke-width="2"><title>Minimum variance</title></circle>` : ""}
      ${bestSharpe ? `<circle cx="${pointX(bestSharpe)}" cy="${pointY(bestSharpe)}" r="6" fill="#ffffff" stroke="#0f1319" stroke-width="2"><title>Max Sharpe</title></circle>` : ""}
      ${current ? `<circle cx="${pointX(current)}" cy="${pointY(current)}" r="7" fill="#60a5fa" stroke="#ffffff" stroke-width="2.2"><title>Current allocation</title></circle><text x="${Math.min(width - 44, pointX(current) + 12)}" y="${Math.max(42, pointY(current) - 9)}" fill="#dbeafe" font-size="11" font-weight="800">Current</text>` : ""}
      <circle cx="${width - 138}" cy="20" r="4" fill="#60a5fa" stroke="#ffffff" stroke-width="1.4"/><text x="${width - 128}" y="23" fill="#aab5c0" font-size="10">Current</text>
      <circle cx="${width - 82}" cy="20" r="4" fill="#ffffff"/><text x="${width - 72}" y="23" fill="#aab5c0" font-size="10">Max Sharpe</text>
      <circle cx="${width - 82}" cy="36" r="4" fill="#f59e0b"/><text x="${width - 72}" y="39" fill="#aab5c0" font-size="10">Min Var</text>
    </svg>
  `;
}

function renderPortfolioProjection(analytics) {
  if (!analytics.totalValue) return `<div class="empty">Add holdings to forecast portfolio growth.</div>`;
  const rows = portfolioProjectionCone(analytics, 10);
  const width = 1440;
  const height = 520;
  const margin = { top: 34, right: 52, bottom: 58, left: 92 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const yValues = rows.flatMap((row) => [row.p5, row.p25, row.median, row.expected, row.p75, row.p95]);
  const yDomain = paddedDomain([0, ...yValues]);
  const x = (year) => margin.left + (year / 10) * plotW;
  const y = (value) => margin.top + (1 - (value - yDomain.min) / (yDomain.max - yDomain.min)) * plotH;
  const band = (upperKey, lowerKey) => {
    const upper = rows.map((row) => `${x(row.year)},${y(row[upperKey])}`).join(" ");
    const lower = rows.slice().reverse().map((row) => `${x(row.year)},${y(row[lowerKey])}`).join(" ");
    return `${upper} ${lower}`;
  };
  const line = (key) => rows.map((row) => `${x(row.year)},${y(row[key])}`).join(" ");
  const grid = Array.from({ length: 5 }, (_, index) => {
    const ratio = index / 4;
    const yy = margin.top + ratio * plotH;
    const value = yDomain.max - ratio * (yDomain.max - yDomain.min);
    return `
      <line x1="${margin.left}" x2="${width - margin.right}" y1="${yy}" y2="${yy}" stroke="#26323d"/>
      <text x="18" y="${yy + 4}" fill="#aab5c0" font-size="12">${money(value, 0)}</text>
    `;
  }).join("");
  const ticks = rows.map((row) => {
    const xx = x(row.year);
    return `
      <line x1="${xx}" x2="${xx}" y1="${height - margin.bottom}" y2="${height - margin.bottom + 6}" stroke="#394957"/>
      <text x="${xx}" y="${height - 22}" fill="#aab5c0" font-size="12" text-anchor="middle">${row.year === 0 ? "Now" : `Y${row.year}`}</text>
    `;
  }).join("");
  const final = rows[rows.length - 1];

  return `
    <div class="chart-box portfolio-cone-chart">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Portfolio forecast with confidence cone"
        data-portfolio-cone="true"
        data-width="${width}"
        data-height="${height}"
        data-left="${margin.left}"
        data-right="${margin.right}"
        data-top="${margin.top}"
        data-bottom="${margin.bottom}"
        data-min-y="${yDomain.min}"
        data-max-y="${yDomain.max}"
        data-years="10">
        <rect x="0" y="0" width="${width}" height="${height}" fill="#0d1319"/>
        ${grid}
        <polygon points="${band("p95", "p5")}" fill="#75d0c3" opacity="0.16"/>
        <polygon points="${band("p75", "p25")}" fill="#75d0c3" opacity="0.28"/>
        <polyline points="${line("median")}" fill="none" stroke="#75d0c3" stroke-width="2.4" stroke-dasharray="7 7" opacity="0.9" stroke-linejoin="round" stroke-linecap="round"/>
        <polyline points="${line("expected")}" fill="none" stroke="#ffffff" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/>
        <line x1="${margin.left}" x2="${width - margin.right}" y1="${height - margin.bottom}" y2="${height - margin.bottom}" stroke="#394957"/>
        <line x1="${margin.left}" x2="${margin.left}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="#394957"/>
        ${ticks}
        <text x="${margin.left}" y="22" fill="#ffffff" font-size="14" font-weight="800">Expected value path</text>
        <text x="${width - margin.right}" y="22" fill="#75d0c3" font-size="14" font-weight="800" text-anchor="end">90% confidence cone</text>
        <text x="${x(10) - 8}" y="${y(final.p95) - 8}" fill="#75d0c3" font-size="12" text-anchor="end">95th ${money(final.p95, 0)}</text>
        <text x="${x(10) - 8}" y="${y(final.p5) + 18}" fill="#75d0c3" font-size="12" text-anchor="end">5th ${money(final.p5, 0)}</text>
        <g class="portfolio-cone-hover-ui chart-hover-ui" opacity="0" pointer-events="none">
          <line class="hover-crosshair" x1="${margin.left}" x2="${margin.left}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="#d8e2eb" stroke-width="1.2" stroke-dasharray="5 6" opacity="0.72"/>
          <circle class="hover-p95-dot" cx="${margin.left}" cy="${margin.top}" r="5.5" fill="#75d0c3" stroke="#0d1319" stroke-width="3"/>
          <circle class="hover-p5-dot" cx="${margin.left}" cy="${margin.top}" r="5.5" fill="#75d0c3" stroke="#0d1319" stroke-width="3"/>
          <circle class="hover-expected-dot" cx="${margin.left}" cy="${margin.top}" r="6" fill="#ffffff" stroke="#0d1319" stroke-width="3"/>
          <g class="hover-card-group" transform="translate(${margin.left + 14} ${margin.top + 8})">
            <rect class="hover-card" width="284" height="132" rx="8"/>
            <text class="hover-date" x="12" y="24"></text>
            <text x="12" y="50" fill="#ffffff" font-weight="700">Expected</text>
            <text class="hover-expected-value" x="272" y="50" text-anchor="end"></text>
            <text x="12" y="74" fill="#75d0c3" font-weight="700">90% cone</text>
            <text class="hover-interval-90-value" x="272" y="74" text-anchor="end"></text>
            <text x="12" y="98" fill="#75d0c3" font-weight="700">50% band</text>
            <text class="hover-interval-50-value" x="272" y="98" text-anchor="end"></text>
            <text x="12" y="122" fill="#aab5c0" font-weight="700">Median</text>
            <text class="hover-median-value" x="272" y="122" text-anchor="end"></text>
          </g>
        </g>
        <rect class="chart-hitbox" x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}"/>
      </svg>
      <div class="chart-legend">
        <span class="legend-key"><span class="legend-swatch" style="background:#ffffff"></span>Expected path</span>
        <span class="legend-key"><span class="legend-swatch" style="background:#75d0c3"></span>50% confidence band</span>
        <span class="legend-key"><span class="legend-swatch muted-swatch"></span>90% confidence cone</span>
        <span class="legend-key">Final year range: ${money(final.p5)} to ${money(final.p95)} around ${money(final.expected)} expected</span>
      </div>
    </div>
    <div class="cone-summary">
      <div><span class="metric-label">Expected Final</span><strong>${money(final.expected)}</strong></div>
      <div><span class="metric-label">90% Cone</span><strong>${money(final.p5)} to ${money(final.p95)}</strong></div>
      <div><span class="metric-label">50% Band</span><strong>${money(final.p25)} to ${money(final.p75)}</strong></div>
      <div><span class="metric-label">Model Basis</span><strong>${pct(analytics.expectedReturn)} return / ${pct(analytics.volatility)} vol</strong></div>
    </div>
  `;
}

function portfolioProjectionCone(analytics, years) {
  const start = analytics.totalValue;
  const annualReturn = clamp(analytics.expectedReturn, -0.95, 1.5);
  const sigma = clamp(analytics.volatility, 0, 2.5);
  const continuousReturn = Math.log1p(annualReturn);
  const quantile = (year, z) => {
    if (year === 0) return start;
    return start * Math.exp((continuousReturn - (0.5 * sigma ** 2)) * year + (z * sigma * Math.sqrt(year)));
  };
  return Array.from({ length: years + 1 }, (_, year) => ({
    year,
    expected: year === 0 ? start : start * Math.exp(continuousReturn * year),
    p5: quantile(year, -1.6448536269514722),
    p25: quantile(year, -0.6744897501960817),
    median: quantile(year, 0),
    p75: quantile(year, 0.6744897501960817),
    p95: quantile(year, 1.6448536269514722)
  }));
}

function linkedItemsTable(items) {
  if (!items.length) return `<div class="empty">No linked provider items yet.</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Provider</th><th>Institution</th><th>Item ID</th><th>Products</th><th>Linked</th></tr></thead>
        <tbody>
          ${items.map((item) => `<tr><td>${pill(item.provider)}</td><td>${escapeHtml(item.institutionName || "")}</td><td>${escapeHtml(item.itemId || "")}</td><td>${escapeHtml((item.products || []).join(", "))}</td><td>${formatDateTime(item.createdAt)}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function upcomingEvents(points, limit) {
  const today = localToday();
  const rows = [];
  for (const row of points) {
    if (row.date < today) continue;
    for (const evt of row.events) rows.push({ row, event: evt });
    if (rows.length >= limit) break;
  }
  return rows.slice(0, limit);
}

function scaleForecastRows(points, scale) {
  if (scale === "daily") return points;
  const rows = [];
  let bucket = [];
  let currentKey = "";
  for (const point of points) {
    const key = scale === "weekly" ? weekKey(point.date) : point.date.slice(0, 7);
    if (currentKey && key !== currentKey) {
      rows.push(mergeBucket(bucket));
      bucket = [];
    }
    currentKey = key;
    bucket.push(point);
  }
  if (bucket.length) rows.push(mergeBucket(bucket));
  return rows;
}

function mergeBucket(bucket) {
  const last = bucket[bucket.length - 1];
  return {
    ...last,
    date: bucket.length > 1 ? `${bucket[0].date} to ${last.date}` : last.date,
    events: bucket.flatMap((row) => row.events)
  };
}

function field(label, name, value, type = "text", step = "any") {
  return `
    <label class="field">
      <span>${label}</span>
      <input name="${name}" type="${type}" value="${escapeAttr(value)}" step="${step}" />
    </label>
  `;
}

function selectField(label, name, options) {
  const normalized = options.map((option) => Array.isArray(option) ? option : [option, titleCase(option)]);
  return `
    <label class="field">
      <span>${label}</span>
      <select name="${name}">
        ${normalized.map(([value, text]) => `<option value="${escapeAttr(value)}">${escapeHtml(text)}</option>`).join("")}
      </select>
    </label>
  `;
}

function cashInput(label, fieldName, value, type = "text", step = "any") {
  return `
    <label class="field">
      <span>${label}</span>
      <input data-cash-field="${fieldName}" type="${type}" value="${escapeAttr(value)}" step="${step}" />
    </label>
  `;
}

function settingInput(label, path, value, type = "text") {
  return `
    <label class="field">
      <span>${label}</span>
      <input data-setting-path="${path}" type="${type}" value="${escapeAttr(value)}" />
    </label>
  `;
}

function inputCell(item, fieldName, type = "text") {
  return `<input data-account-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(item[fieldName] ?? "")}" />`;
}

function selectCell(item, fieldName, options) {
  return `
    <select data-account-id="${item.id}" data-field="${fieldName}">
      ${options.map((option) => `<option value="${option}" ${item[fieldName] === option ? "selected" : ""}>${titleCase(option)}</option>`).join("")}
    </select>
  `;
}

function checkboxCell(item, fieldName) {
  return `<input data-account-id="${item.id}" data-field="${fieldName}" type="checkbox" ${item[fieldName] !== false ? "checked" : ""} />`;
}

function billInputCell(item, fieldName, type = "text") {
  return `<input data-bill-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(item[fieldName] ?? "")}" />`;
}

function billSourceSelectCell(item) {
  return `
    <select data-bill-id="${item.id}" data-field="amountSource">
      ${EXPENSE_SOURCE_OPTIONS.map(([value, text]) => `<option value="${escapeAttr(value)}" ${String(item.amountSource || "fixed") === String(value) ? "selected" : ""}>${escapeHtml(text)}</option>`).join("")}
    </select>
  `;
}

function billAccountSelectCell(item) {
  return `
    <select data-bill-id="${item.id}" data-field="linkedAccountId">
      ${creditAccountOptions(true).map(([value, text]) => `<option value="${escapeAttr(value)}" ${String(item.linkedAccountId || "") === String(value) ? "selected" : ""}>${escapeHtml(text)}</option>`).join("")}
    </select>
  `;
}

function creditAccountOptions(includeBlank = false) {
  const options = (state.data.accounts || [])
    .filter((account) => account.category === "credit")
    .map((account) => [account.id, `${account.institution} - ${account.name}`]);
  return includeBlank ? [["", "No linked card"], ...options] : options;
}

function checkboxBillCell(item, fieldName) {
  return `<input data-bill-id="${item.id}" data-field="${fieldName}" type="checkbox" ${item[fieldName] !== false ? "checked" : ""} />`;
}

function incomeInputCell(item, fieldName, type = "text", step = "any") {
  return `<input data-income-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(item[fieldName] ?? "")}" step="${step}" />`;
}

function incomeSelectCell(item, fieldName, options) {
  return `
    <select data-income-id="${item.id}" data-field="${fieldName}">
      ${options.map(([value, text]) => `<option value="${escapeAttr(value)}" ${String(item[fieldName] || "") === String(value) ? "selected" : ""}>${escapeHtml(text)}</option>`).join("")}
    </select>
  `;
}

function incomeCheckboxCell(item, fieldName) {
  return `<input data-income-id="${item.id}" data-field="${fieldName}" type="checkbox" ${item[fieldName] !== false ? "checked" : ""} />`;
}

function transferInputCell(item, fieldName, type = "text", step = "any") {
  return `<input data-transfer-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(item[fieldName] ?? "")}" step="${step}" />`;
}

function transferSelectCell(item, fieldName, options) {
  return `
    <select data-transfer-id="${item.id}" data-field="${fieldName}">
      ${options.map(([value, text]) => `<option value="${escapeAttr(value)}" ${String(item[fieldName] || "") === String(value) ? "selected" : ""}>${escapeHtml(text)}</option>`).join("")}
    </select>
  `;
}

function transferCheckboxCell(item, fieldName) {
  return `<input data-transfer-id="${item.id}" data-field="${fieldName}" type="checkbox" ${item[fieldName] !== false ? "checked" : ""} />`;
}

function holdingInputCell(item, fieldName, type = "text", step = "any") {
  const value = fieldName === "assetClass" ? displayCategoryLabel(item[fieldName]) : item[fieldName];
  return `<input data-holding-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(value ?? "")}" step="${step}" />`;
}

function propertyInputCell(item, fieldName, type = "text", step = "any") {
  return `<input data-property-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(item[fieldName] ?? "")}" step="${step}" />`;
}

function propertyCheckboxCell(item, fieldName) {
  return `<input data-property-id="${item.id}" data-field="${fieldName}" type="checkbox" ${item[fieldName] !== false ? "checked" : ""} />`;
}

function goalInputCell(item, fieldName, type = "text", step = "any") {
  return `<input data-goal-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(item[fieldName] ?? "")}" step="${step}" />`;
}

function goalSelectCell(item, fieldName, options) {
  return `
    <select data-goal-id="${item.id}" data-field="${fieldName}">
      ${options.map(([value, text]) => `<option value="${escapeAttr(value)}" ${item[fieldName] === value ? "selected" : ""}>${escapeHtml(text)}</option>`).join("")}
    </select>
  `;
}

function scenarioInputCell(item, fieldName, type = "text", step = "any") {
  return `<input data-scenario-id="${item.id}" data-field="${fieldName}" type="${type}" value="${escapeAttr(item[fieldName] ?? "")}" step="${step}" />`;
}

function eventChip(evt) {
  return `<span class="event-chip"><span class="event-dot" style="background:${evt.color}"></span>${escapeHtml(evt.label)}</span>`;
}

function pill(text) {
  return `<span class="pill">${escapeHtml(text || "")}</span>`;
}

function coerceField(fieldName, input) {
  if (input.type === "checkbox") return input.checked;
  if (["balance", "quantity", "price", "marketValue", "expectedReturn", "volatility", "value", "mortgageBalance", "appreciationRate", "amount", "day", "target", "current", "annualReturnAdjustment", "volatilityMultiplier", "monthlyContribution", "years"].includes(fieldName)) {
    return num(input.value);
  }
  if (fieldName === "assetClass") return displayCategoryLabel(input.value);
  if (fieldName === "symbol") return input.value.toUpperCase();
  return input.value;
}

function normalizeSettingValue(path, value) {
  if (path === "plaid.products" || path === "plaid.countryCodes") {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  if (path === "creditScore") return value ? Math.round(num(value)) : "";
  if (/^(planning|spending)\./.test(path)) return num(value);
  return value;
}

function setPath(root, path, value) {
  const parts = path.split(".");
  let target = root;
  for (const part of parts.slice(0, -1)) {
    target[part] = target[part] || {};
    target = target[part];
  }
  target[parts[parts.length - 1]] = value;
}

function accountSignedValue(account) {
  const balance = num(account.balance);
  return ["credit", "loan"].includes(account.category) ? -Math.abs(balance) : balance;
}

function holdingValue(holding) {
  const explicit = num(holding.marketValue);
  if (explicit > 0) return explicit;
  return num(holding.quantity) * num(holding.price);
}

function holdingAccountName(accountId) {
  const account = state.data.accounts.find((item) => item.id === accountId);
  return account ? `${escapeHtml(account.institution)} - ${escapeHtml(account.name)}` : "Unassigned";
}

function allocationRows(holdings, keyFn) {
  const grouped = groupSum(holdings, keyFn, (holding) => holding.value);
  return Object.entries(grouped)
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

function groupSum(items, keyFn, valueFn) {
  return items.reduce((acc, item) => {
    const key = keyFn(item);
    acc[key] = (acc[key] || 0) + valueFn(item);
    return acc;
  }, {});
}

function projectValue(startValue, annualReturn, years) {
  return Array.from({ length: years }, (_, index) => {
    const year = index + 1;
    return { year, value: startValue * ((1 + annualReturn) ** year) };
  });
}

function averageDailyNetChange(points) {
  if (points.length < 2) return 0;
  return (points[points.length - 1].netWorth - points[0].netWorth) / (points.length - 1);
}

function mean(values) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return 0;
  return clean.reduce((sum, value) => sum + value, 0) / clean.length;
}

function standardDeviation(values) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (clean.length < 2) return 0;
  const avg = mean(clean);
  const variance = clean.reduce((sum, value) => sum + ((value - avg) ** 2), 0) / (clean.length - 1);
  return Math.sqrt(Math.max(variance, 0));
}

function percentile(values, p) {
  const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!clean.length) return 0;
  const index = (clean.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return clean[lower];
  return clean[lower] + ((clean[upper] - clean[lower]) * (index - lower));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, num(value)));
}

function roundCents(value) {
  return Math.round(num(value) * 100) / 100;
}

function stringSeed(value) {
  let hash = 2166136261;
  const text = String(value || "portfolio");
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed) {
  let stateValue = seed >>> 0 || 1;
  return () => {
    stateValue += 0x6D2B79F5;
    let t = stateValue;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalRandom(rng) {
  const u1 = Math.max(rng(), Number.EPSILON);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function dot(a, b) {
  return a.reduce((sum, value, index) => sum + value * b[index], 0);
}

function addMonths(date, months) {
  const copy = new Date(date);
  copy.setMonth(copy.getMonth() + months);
  return copy;
}

function parseIsoDate(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function iso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localToday() {
  return iso(new Date());
}

function weekKey(value) {
  const d = parseIsoDate(value);
  const first = new Date(d.getFullYear(), 0, 1);
  const day = Math.floor((d - first) / 86400000);
  return `${d.getFullYear()}-W${Math.ceil((day + first.getDay() + 1) / 7)}`;
}

function sampleIndexes(length, count) {
  if (length <= count) return Array.from({ length }, (_, index) => index);
  return Array.from({ length: count }, (_, index) => Math.round(index * (length - 1) / (count - 1)));
}

function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function money(value, digits = 0) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: digits,
    minimumFractionDigits: digits
  }).format(num(value));
}

function pct(value) {
  return `${(num(value) * 100).toFixed(2)}%`;
}

function titleCase(value) {
  return String(value || "").replace(/[-_]/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDateTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function escapeSvg(value) {
  return escapeHtml(value);
}
