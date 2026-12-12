const { app, BrowserWindow, ipcMain, shell, net } = require("electron");
const fs = require("fs/promises");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const { configureProfile } = require("./profile");

const DATA_VERSION = 1;
const APP_NAME = "MyFin";
const dataPath = configureProfile(app);

let mainWindow;

function isoDate(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function id(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function defaultData() {
  const now = new Date().toISOString();
  return {
    version: DATA_VERSION,
    createdAt: now,
    updatedAt: now,
    settings: {
      creditScore: "",
      riskFreeRate: 0.045,
      planning: {
        targetMonthlySpend: 0,
        safeWithdrawalRate: 0.04,
        emergencyFundMonths: 6
      },
      spending: {
        monthlyIncome: 0,
        targetSavingsRate: 0.25,
        discretionaryBudget: 0
      },
      goals: [],
      stockScenarios: [
        {
          id: "scenario_base",
          name: "Base case",
          annualReturnAdjustment: 0,
          volatilityMultiplier: 1,
          monthlyContribution: 0,
          years: 10
        },
        {
          id: "scenario_accelerated",
          name: "Accelerated buying",
          annualReturnAdjustment: 0.01,
          volatilityMultiplier: 1,
          monthlyContribution: 0,
          years: 10
        },
        {
          id: "scenario_stress",
          name: "Stress case",
          annualReturnAdjustment: -0.05,
          volatilityMultiplier: 1.25,
          monthlyContribution: 0,
          years: 10
        }
      ],
      plaid: {
        environment: "sandbox",
        clientId: "",
        secret: "",
        products: ["transactions", "auth", "liabilities", "investments"],
        countryCodes: ["US"],
        language: "en",
        phoneNumber: ""
      }
    },
    connections: {
      linkedItems: []
    },
    accounts: [],
    holdings: [],
    properties: [],
    cashflow: {
      startDate: isoDate(),
      months: 6,
      timeScale: "daily",
      useAccountBalances: true,
      initialCheckings: 0,
      initialSavings: 0,
      includeStartDayFlows: true,
      recurringPay: [],
      transfers: [],
      bills: []
    }
  };
}

function mergeDefaults(saved) {
  const base = defaultData();
  const savedCashflow = saved.cashflow || {};
  return {
    ...base,
    ...saved,
    settings: {
      ...base.settings,
      ...(saved.settings || {}),
      planning: {
        ...base.settings.planning,
        ...((saved.settings || {}).planning || {})
      },
      spending: {
        ...base.settings.spending,
        ...((saved.settings || {}).spending || {})
      },
      goals: Array.isArray((saved.settings || {}).goals) ? (saved.settings || {}).goals : base.settings.goals,
      stockScenarios: Array.isArray((saved.settings || {}).stockScenarios) ? (saved.settings || {}).stockScenarios : base.settings.stockScenarios,
      plaid: {
        ...base.settings.plaid,
        ...((saved.settings || {}).plaid || {})
      }
    },
    connections: {
      ...base.connections,
      ...(saved.connections || {})
    },
    cashflow: {
      ...base.cashflow,
      ...savedCashflow,
      recurringPay: Array.isArray(savedCashflow.recurringPay) ? savedCashflow.recurringPay : migrateRecurringPay(savedCashflow, base.cashflow.recurringPay),
      transfers: Array.isArray(savedCashflow.transfers) ? savedCashflow.transfers : migrateRecurringTransfers(savedCashflow, base.cashflow.transfers),
      bills: Array.isArray(savedCashflow.bills) ? savedCashflow.bills : base.cashflow.bills
    },
    accounts: Array.isArray(saved.accounts) ? saved.accounts : base.accounts,
    holdings: Array.isArray(saved.holdings) ? saved.holdings : base.holdings,
    properties: Array.isArray(saved.properties) ? saved.properties : base.properties
  };
}

function migrateRecurringPay(cashflow, defaults) {
  const rows = [];
  const payAmount = finiteNumber(cashflow.pay);
  const payDays = String(cashflow.payDays || "").trim();
  if (payAmount > 0 && payDays) {
    rows.push({
      id: "pay_primary",
      label: "Paycheck",
      type: "fixed",
      account: "checking",
      cadence: payDays.includes(",") ? "semimonthly" : "monthly",
      schedule: payDays,
      amount: payAmount,
      color: "#4ade80",
      enabled: true,
      overrides: ""
    });
  }

  const weeklyAmount = finiteNumber(cashflow.weeklyExtra);
  if (weeklyAmount !== 0) {
    rows.push({
      id: "pay_weekly",
      label: "Weekly pay",
      type: "fixed",
      account: "checking",
      cadence: "weekly",
      schedule: String(finiteNumber(cashflow.weeklyExtraWeekday, 1)),
      amount: weeklyAmount,
      color: "#2dd4bf",
      enabled: true,
      overrides: ""
    });
  }

  const monthlyAmount = finiteNumber(cashflow.monthlyExtra);
  if (monthlyAmount !== 0) {
    rows.push({
      id: "pay_monthly_extra",
      label: "Monthly pay",
      type: "fixed",
      account: "checking",
      cadence: "monthly",
      schedule: String(finiteNumber(cashflow.monthlyExtraDay, 1)),
      amount: monthlyAmount,
      color: "#22c55e",
      enabled: true,
      overrides: ""
    });
  }

  const dailyAmount = finiteNumber(cashflow.dailyExtra);
  if (dailyAmount !== 0) {
    rows.push({
      id: "pay_daily_extra",
      label: "Daily pay",
      type: "fixed",
      account: "checking",
      cadence: "daily",
      schedule: "",
      amount: dailyAmount,
      color: "#34d399",
      enabled: true,
      overrides: ""
    });
  }

  const hysaApy = finiteNumber(cashflow.hysaApy);
  if (hysaApy > 0) {
    rows.push({
      id: "pay_hysa_interest",
      label: "HYSA interest",
      type: "apy",
      account: "savings",
      cadence: "monthly",
      schedule: String(finiteNumber(cashflow.hysaDay, 1)),
      amount: hysaApy,
      color: "#f8fafc",
      enabled: true,
      overrides: ""
    });
  }

  return rows.length ? rows : defaults;
}

function migrateRecurringTransfers(cashflow, defaults) {
  const hysaContribution = finiteNumber(cashflow.hysaContribution);
  if (hysaContribution > 0) {
    return [
      {
        id: "transfer_hysa_contribution",
        label: "HYSA contribution",
        from: "checking",
        to: "savings",
        cadence: "monthly",
        schedule: String(finiteNumber(cashflow.hysaDay, 1)),
        amount: hysaContribution,
        amountMode: "totalContribution",
        color: "#94a3b8",
        enabled: true
      }
    ];
  }
  return defaults;
}

function finiteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getDataPath() {
  return dataPath;
}

async function readData() {
  const file = getDataPath();
  try {
    const raw = await fs.readFile(file, "utf8");
    return mergeDefaults(JSON.parse(raw));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const data = defaultData();
    await writeData(data);
    return data;
  }
}

async function writeData(data) {
  const file = getDataPath();
  const merged = mergeDefaults(data || {});
  merged.version = DATA_VERSION;
  merged.updatedAt = new Date().toISOString();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(merged, null, 2), "utf8");
  return merged;
}

function plaidBaseUrl(environment) {
  const env = environment || "sandbox";
  if (env === "production") return "https://production.plaid.com";
  if (env === "development") return "https://development.plaid.com";
  return "https://sandbox.plaid.com";
}

async function plaidRequest(settings, endpoint, body) {
  if (!settings.clientId || !settings.secret) {
    throw new Error("Plaid client ID and secret are required in Connections.");
  }

  const response = await net.fetch(`${plaidBaseUrl(settings.environment)}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: settings.clientId,
      secret: settings.secret,
      ...body
    })
  });

  const json = await response.json();
  if (!response.ok || json.error_code) {
    throw new Error(json.error_message || json.error_code || `Plaid request failed: ${response.status}`);
  }
  return json;
}

function plaidProducts(settings, payload = {}) {
  return Array.isArray(payload.products) && payload.products.length
    ? payload.products
    : settings.products || ["transactions"];
}

function plaidLinkTokenBody(settings, products, clientUserId = "myfin-local-user") {
  const user = { client_user_id: clientUserId };
  if (settings.phoneNumber) user.phone_number = settings.phoneNumber;
  return {
    client_name: APP_NAME,
    language: settings.language || "en",
    country_codes: settings.countryCodes || ["US"],
    user,
    products,
    redirect_uri: undefined
  };
}

function normalizePlaidAccount(account, institution, now, liabilityDetails = {}) {
  const type = account.type || "";
  const subtype = account.subtype || "";
  let category = "other";
  if (type === "depository" && subtype === "checking") category = "checking";
  else if (type === "depository") category = "savings";
  else if (type === "credit") category = "credit";
  else if (type === "loan") category = "loan";
  else if (type === "investment") category = "investment";

  return {
    id: `plaid_${account.account_id}`,
    provider: "plaid",
    providerAccountId: account.account_id,
    institution,
    name: account.name || account.official_name || subtype || type || "Plaid Account",
    category,
    subtype,
    balance: Number(account.balances && account.balances.current) || 0,
    available: account.balances ? account.balances.available : null,
    currency: (account.balances && account.balances.iso_currency_code) || "USD",
    includeInNetWorth: true,
    statementBalance: liabilityAmount(liabilityDetails.last_statement_balance),
    minimumPaymentAmount: liabilityAmount(liabilityDetails.minimum_payment_amount),
    nextPaymentDueDate: liabilityDetails.next_payment_due_date || "",
    lastPaymentAmount: liabilityAmount(liabilityDetails.last_payment_amount),
    lastPaymentDate: liabilityDetails.last_payment_date || "",
    lastStatementIssueDate: liabilityDetails.last_statement_issue_date || "",
    isOverdue: Boolean(liabilityDetails.is_overdue),
    updatedAt: now
  };
}

function liabilityAmount(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function normalizeAssetClass(value) {
  const text = String(value || "").trim();
  const normalized = text.toLowerCase();
  if (normalized === "etf") return "ETF";
  if (normalized === "equity") return "Equity";
  return text || "Equity";
}

function upsertById(existing, incoming) {
  const map = new Map(existing.map((item) => [item.id, item]));
  for (const item of incoming) {
    map.set(item.id, { ...(map.get(item.id) || {}), ...item });
  }
  return Array.from(map.values());
}

async function syncPlaidData() {
  const data = await readData();
  const settings = data.settings.plaid;
  const linkedItems = (data.connections.linkedItems || []).filter((item) => item.provider === "plaid" && item.accessToken);
  const now = new Date().toISOString();
  const syncedAccounts = [];
  const syncedHoldings = [];
  const errors = [];

  for (const item of linkedItems) {
    try {
      const accountsResponse = await plaidRequest(settings, "/accounts/get", {
        access_token: item.accessToken
      });
      const institution = item.institutionName || "Plaid";
      let creditLiabilities = new Map();
      if ((item.products || []).includes("liabilities")) {
        try {
          const liabilities = await plaidRequest(settings, "/liabilities/get", {
            access_token: item.accessToken
          });
          creditLiabilities = new Map(((liabilities.liabilities || {}).credit || []).map((credit) => [credit.account_id, credit]));
        } catch (liabilityError) {
          errors.push(`Liabilities sync skipped for ${institution}: ${liabilityError.message}`);
        }
      }

      syncedAccounts.push(...(accountsResponse.accounts || []).map((account) => (
        normalizePlaidAccount(account, institution, now, creditLiabilities.get(account.account_id) || {})
      )));

      try {
        const investments = await plaidRequest(settings, "/investments/holdings/get", {
          access_token: item.accessToken
        });
        const securities = new Map((investments.securities || []).map((security) => [security.security_id, security]));
        for (const holding of investments.holdings || []) {
          const security = securities.get(holding.security_id) || {};
          const price = Number(holding.institution_price || security.close_price || 0);
          const quantity = Number(holding.quantity || 0);
          syncedHoldings.push({
            id: `plaid_holding_${holding.account_id}_${holding.security_id}`,
            provider: "plaid",
            providerHoldingId: `${item.itemId}:${holding.account_id}:${holding.security_id}`,
            accountId: `plaid_${holding.account_id}`,
            symbol: security.ticker_symbol || security.name || "UNKNOWN",
            name: security.name || security.ticker_symbol || "Unknown Security",
            assetClass: normalizeAssetClass(security.type || "Equity"),
            quantity,
            price,
            marketValue: Number(holding.institution_value || (quantity * price) || 0),
            expectedReturn: 0.07,
            volatility: 0.18,
            updatedAt: now
          });
        }
      } catch (investmentError) {
        errors.push(`Investments sync skipped for ${institution}: ${investmentError.message}`);
      }
    } catch (error) {
      errors.push(error.message);
    }
  }

  const accountIncludePreferences = new Map(
    data.accounts
      .filter((account) => account.provider === "plaid")
      .map((account) => [account.id, account.includeInNetWorth])
  );
  const syncedAccountsWithPreferences = syncedAccounts.map((account) => (
    accountIncludePreferences.has(account.id)
      ? { ...account, includeInNetWorth: accountIncludePreferences.get(account.id) }
      : account
  ));
  data.accounts = upsertById(data.accounts.filter((account) => account.provider !== "plaid"), syncedAccountsWithPreferences);
  data.holdings = upsertById(data.holdings.filter((holding) => holding.provider !== "plaid"), syncedHoldings);
  const saved = await writeData(data);
  return { data: saved, syncedAccounts: syncedAccounts.length, syncedHoldings: syncedHoldings.length, errors };
}

async function exchangePlaidPublicToken(payload) {
  const data = await readData();
  const settings = data.settings.plaid;
  const exchange = await plaidRequest(settings, "/item/public_token/exchange", {
    public_token: payload.publicToken
  });
  data.connections.linkedItems = data.connections.linkedItems || [];
  data.connections.linkedItems.push({
    id: id("plaid_item"),
    provider: "plaid",
    itemId: exchange.item_id,
    accessToken: exchange.access_token,
    institutionName: payload.institutionName || "Plaid",
    products: Array.isArray(payload.products) ? payload.products : [],
    createdAt: new Date().toISOString()
  });
  await writeData(data);
  return syncPlaidData();
}

function externalPlaidHtml(linkToken) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${APP_NAME} Plaid Link</title>
    <script src="https://cdn.plaid.com/link/v2/stable/link-initialize.js"></script>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #090b0f; color: #f4efe7; font-family: Segoe UI, system-ui, sans-serif; }
      main { width: min(520px, calc(100vw - 36px)); padding: 28px; border: 1px solid #28313c; border-radius: 10px; background: #11141a; box-shadow: 0 18px 40px rgba(0,0,0,.42); }
      h1 { margin: 0 0 8px; font-size: 22px; }
      p { color: #aab5c0; line-height: 1.5; }
      button { min-height: 38px; padding: 8px 13px; border: 1px solid rgba(45,212,191,.85); border-radius: 7px; background: #14b8a6; color: #04110f; font-weight: 700; cursor: pointer; }
      .error { color: #fb7185; }
    </style>
  </head>
  <body>
    <main>
      <h1>Connect with Plaid</h1>
      <p id="status">Plaid Link should open automatically. If it does not, use the button below.</p>
      <button id="open" type="button">Open Plaid Link</button>
    </main>
    <script>
      const token = ${JSON.stringify(linkToken)};
      const status = document.getElementById("status");
      const handler = Plaid.create({
        token,
        onSuccess: async (publicToken, metadata) => {
          status.textContent = "Saving connection back to ${APP_NAME}...";
          const response = await fetch("/success", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              publicToken,
              institutionName: metadata && metadata.institution ? metadata.institution.name : "Plaid"
            })
          });
          if (!response.ok) {
            status.className = "error";
            status.textContent = await response.text();
            return;
          }
          status.textContent = "Connected. You can close this browser tab and return to ${APP_NAME}.";
        },
        onExit: async (error) => {
          await fetch("/exit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(error || {})
          }).catch(() => {});
          if (error) {
            status.className = "error";
            status.textContent = error.display_message || error.error_message || "Plaid Link exited before completion.";
          } else {
            status.textContent = "Plaid Link closed.";
          }
        }
      });
      document.getElementById("open").addEventListener("click", () => handler.open());
      setTimeout(() => handler.open(), 350);
    </script>
  </body>
</html>`;
}

async function startExternalPlaidLink(payload = {}) {
  const data = await readData();
  const settings = data.settings.plaid;
  const products = plaidProducts(settings, payload);
  const linkToken = await plaidRequest(
    settings,
    "/link/token/create",
    plaidLinkTokenBody(settings, products, "myfin-browser-link")
  );

  return new Promise((resolve, reject) => {
    let settled = false;
    const server = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(externalPlaidHtml(linkToken.link_token));
        return;
      }

      if (req.method === "POST" && req.url === "/success") {
        let raw = "";
        req.on("data", (chunk) => {
          raw += chunk;
        });
        req.on("end", async () => {
          try {
            const body = JSON.parse(raw || "{}");
            const result = await exchangePlaidPublicToken({
              publicToken: body.publicToken,
              institutionName: body.institutionName,
              products
            });
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
            settled = true;
            clearTimeout(timeout);
            server.close();
            resolve(result);
          } catch (error) {
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
            res.end(error.message);
          }
        });
        return;
      }

      if (req.method === "POST" && req.url === "/exit") {
        res.writeHead(204);
        res.end();
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    const timeout = setTimeout(() => {
      if (!settled) {
        server.close();
        reject(new Error("Plaid browser link timed out before completion."));
      }
    }, 10 * 60 * 1000);

    server.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });

    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      shell.openExternal(`http://127.0.0.1:${address.port}/`);
    });
  });
}

function baseMarketSymbol(symbol) {
  return String(symbol || "").trim().toUpperCase().replace(/\s+/g, "");
}

function yahooSymbolCandidates(symbol) {
  const raw = baseMarketSymbol(symbol);
  const compact = raw.replace(/[^A-Z0-9.-]/g, "");
  if (!compact) return [];

  const candidates = new Set();

  if (/^(BTC|ETH|SOL|DOGE|ADA|XRP|LTC|BCH)$/.test(compact)) {
    candidates.add(`${compact}-USD`);
  } else if (/^[A-Z]{2,6}-USD$/.test(compact)) {
    candidates.add(compact);
  } else {
    candidates.add(compact);
    candidates.add(compact.replace(/\./g, "-"));
  }

  return Array.from(candidates);
}

function stooqSymbolCandidates(symbol) {
  const raw = baseMarketSymbol(symbol);
  const compact = raw.replace(/[^A-Z0-9.-]/g, "");
  if (!compact) return [];
  const lower = compact.toLowerCase();
  const candidates = new Set();
  candidates.add(`${lower}.us`);
  candidates.add(lower);
  candidates.add(`${lower.replace(/\./g, "-")}.us`);
  if (/^[A-Z]{2,6}-USD$/.test(compact)) candidates.add(lower.replace(/-usd$/, "usd"));
  return Array.from(candidates);
}

function parseStooqCsv(csv) {
  const lines = String(csv || "").trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2 || /no data/i.test(csv) || /<!doctype html/i.test(csv)) return [];
  return lines.slice(1).map((line) => {
    const [date, open, high, low, close, volume] = line.split(",");
    return {
      date,
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: Number(volume)
    };
  }).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(row.close) && row.close > 0);
}

function parseYahooChart(json) {
  const result = json && json.chart && Array.isArray(json.chart.result) ? json.chart.result[0] : null;
  if (!result || !Array.isArray(result.timestamp)) return [];
  const quote = result.indicators && result.indicators.quote && result.indicators.quote[0] ? result.indicators.quote[0] : {};
  const adjClose = result.indicators && result.indicators.adjclose && result.indicators.adjclose[0] ? result.indicators.adjclose[0].adjclose : [];
  return result.timestamp.map((timestamp, index) => {
    const close = Number((adjClose && adjClose[index]) || (quote.close && quote.close[index]));
    return {
      date: new Date(timestamp * 1000).toISOString().slice(0, 10),
      open: Number(quote.open && quote.open[index]),
      high: Number(quote.high && quote.high[index]),
      low: Number(quote.low && quote.low[index]),
      close,
      volume: Number(quote.volume && quote.volume[index])
    };
  }).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(row.close) && row.close > 0);
}

async function fetchYahooHistory(symbol) {
  const candidates = yahooSymbolCandidates(symbol);
  for (const candidate of candidates) {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(candidate)}?range=5y&interval=1d&includePrePost=false`;
    try {
      const response = await net.fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 MyFinDesktop/0.1" }
      });
      if (!response.ok) continue;
      const history = parseYahooChart(await response.json()).slice(-1250);
      if (history.length) {
        return {
          symbol: baseMarketSymbol(symbol),
          providerSymbol: candidate,
          source: "Yahoo Finance daily close",
          history,
          updatedAt: new Date().toISOString()
        };
      }
    } catch (_error) {
      // Try the next candidate or fallback provider.
    }
  }
  return null;
}

async function fetchStooqHistory(symbol) {
  const candidates = stooqSymbolCandidates(symbol);
  for (const candidate of candidates) {
    const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(candidate)}&i=d`;
    try {
      const response = await net.fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 MyFinDesktop/0.1" }
      });
      if (!response.ok) continue;
      const history = parseStooqCsv(await response.text()).slice(-1250);
      if (history.length) {
        return {
          symbol: baseMarketSymbol(symbol),
          providerSymbol: candidate,
          source: "Stooq daily close",
          history,
          updatedAt: new Date().toISOString()
        };
      }
    } catch (_error) {
      // Try the next candidate.
    }
  }
  return null;
}

async function fetchMarketHistory(payload = {}) {
  const symbol = typeof payload === "string" ? payload : (payload.marketSymbol || payload.symbol);
  const candidates = yahooSymbolCandidates(symbol);
  if (!candidates.length) {
    throw new Error(`No public market-data symbol could be derived for ${symbol || "this holding"}.`);
  }

  const yahoo = await fetchYahooHistory(symbol);
  if (yahoo) return yahoo;

  const stooq = await fetchStooqHistory(symbol);
  if (stooq) return stooq;

  throw new Error(`No daily market history was found for ${baseMarketSymbol(symbol)}.`);
}

function createWindow() {
  const smokeMode = process.argv.includes("--smoke");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1180,
    minHeight: 760,
    title: APP_NAME,
    backgroundColor: "#090b0f",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.webContents.on("console-message", (_event, _level, message) => {
    if (smokeMode) console.log(`[renderer] ${message}`);
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    if (smokeMode) {
      console.error(`electron-smoke-failed ${errorCode}: ${errorDescription}`);
      app.exit(1);
    }
  });

  if (smokeMode) {
    mainWindow.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        console.log("electron-smoke-ok");
        app.quit();
      }, 1500);
    });
  }

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
}

app.whenReady().then(() => {
  ipcMain.handle("data:load", () => readData());
  ipcMain.handle("data:save", (_event, data) => writeData(data));
  ipcMain.handle("data:resetDemo", () => writeData(defaultData()));
  ipcMain.handle("system:dataPath", () => getDataPath());
  ipcMain.handle("system:openExternal", (_event, url) => shell.openExternal(url));
  ipcMain.handle("plaid:createLinkToken", async (_event, payload = {}) => {
    const data = await readData();
    const settings = data.settings.plaid;
    const products = plaidProducts(settings, payload);
    return plaidRequest(settings, "/link/token/create", {
      ...plaidLinkTokenBody(settings, products)
    });
  });
  ipcMain.handle("plaid:exchangePublicToken", async (_event, payload) => {
    return exchangePlaidPublicToken(payload);
  });
  ipcMain.handle("plaid:startExternalLink", (_event, payload) => startExternalPlaidLink(payload));
  ipcMain.handle("plaid:sync", () => syncPlaidData());
  ipcMain.handle("market:history", (_event, payload) => fetchMarketHistory(payload));

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
