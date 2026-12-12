const { spawnSync } = require("child_process");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const files = ["main.js", "profile.js", "preload.js", "renderer/app.js", "scripts/check-plaid-electron.js", "scripts/build-latest.js"];
let failed = false;

for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", path.join(root, file)], {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    failed = true;
    console.error(result.stderr || result.stdout);
  } else {
    console.log(`ok ${file}`);
  }
}

for (const file of ["package.json", "renderer/index.html", "renderer/styles.css"]) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) {
    failed = true;
    console.error(`missing ${file}`);
  } else {
    console.log(`ok ${file}`);
  }
}

if (!failed) {
  const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
  const renderer = fs.readFileSync(path.join(root, "renderer/app.js"), "utf8");
  const context = vm.createContext({
    document: { addEventListener() {} },
    require(name) {
      if (name === "electron") return { app: { whenReady: () => new Promise(() => {}), on() {} } };
      if (name === "./profile") return { configureProfile: () => "" };
      return require(name);
    }
  });
  vm.runInContext(main, context);
  vm.runInContext(renderer, context);
  const result = vm.runInContext(`JSON.stringify({
    data: defaultData(),
    legacy: normalizeAppData(mergeDefaults({ cashflow: {} })),
    forecast: generateForecast(defaultData())
  })`, context);
  const { data, legacy, forecast } = JSON.parse(result);
  for (const profile of [data, legacy]) {
    for (const rows of [
      profile.accounts, profile.holdings, profile.properties, profile.settings.goals,
      profile.connections.linkedItems, profile.cashflow.bills, profile.cashflow.recurringPay,
      profile.cashflow.transfers
    ]) assert.deepEqual(rows, []);
    for (const field of ["clientId", "secret", "phoneNumber"]) assert.equal(profile.settings.plaid[field], "");
    assert.equal(profile.settings.creditScore, "");
    assert.equal(profile.cashflow.initialCheckings, 0);
    assert.equal(profile.cashflow.initialSavings, 0);
  }
  assert.ok(forecast.length > 0);
  assert.ok(forecast.every((point) => point.checking === 0 && point.savings === 0 && point.events.length === 0));
  const notebook = JSON.parse(fs.readFileSync(path.join(root, "examples/cash-flow.ipynb"), "utf8"));
  for (const cell of notebook.cells.filter((cell) => cell.cell_type === "code")) {
    assert.deepEqual(cell.outputs, []);
    assert.equal(cell.execution_count, null);
  }
  console.log("ok empty app defaults and output-free synthetic notebook");
}

process.exit(failed ? 1 : 0);
