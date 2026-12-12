# MyFin

MyFin is a Windows desktop planner for net worth, cash flow, and investments.
It supports manual accounts and properties, optional Plaid connections, recurring
income and expenses, savings transfers, goals, and stock portfolio analysis.

## Run locally

With Node.js and npm installed:

```powershell
npm ci
npm start
```

The app starts with no accounts, balances, scheduled payments, or connections.
Set up manual data in **Assets/Liabilities** and **Cash Flow**. To use Plaid,
enter your own credentials in **Connections**; manual tracking does not require
credentials. Credit scores and property estimates are entered manually.

This edition uses a separate profile under `%APPDATA%\myfin-source\` and does
not import other MyFin profiles. Credentials and financial records entered in
the app are kept in a local JSON file outside the repository; that file is not
encrypted. Do not commit or share it, screenshots of a populated profile, or
notebook outputs containing real data.

## Tests and builds

- `npm run smoke` checks the source and verifies blank defaults.
- `npm run smoke:electron` launches the app with a temporary empty profile.
- `npm run dist` builds a Windows portable executable.
- `npm run build:latest` builds a portable executable and creates a separate
  **MyFin (Source)** desktop shortcut.

The standalone [cash-flow notebook](examples/cash-flow.ipynb) uses invented
data and requires Python, Jupyter, and Matplotlib.
