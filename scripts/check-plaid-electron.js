const { app, net } = require("electron");
const fs = require("fs");
const { configureProfile } = require("../profile");
const dataPath = configureProfile(app);

function plaidBaseUrl(environment) {
  if (environment === "production") return "https://production.plaid.com";
  if (environment === "development") return "https://development.plaid.com";
  return "https://sandbox.plaid.com";
}

app.whenReady().then(async () => {
  try {
    const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));
    const plaid = data.settings?.plaid || {};
    if (!plaid.clientId || !plaid.secret) throw new Error("Configure Plaid in MyFin first.");
    const user = { client_user_id: "myfin-electron-api-check" };
    if (plaid.phoneNumber) user.phone_number = plaid.phoneNumber;
    const response = await net.fetch(`${plaidBaseUrl(plaid.environment)}/link/token/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: plaid.clientId,
        secret: plaid.secret,
        client_name: "MyFin",
        language: plaid.language || "en",
        country_codes: plaid.countryCodes || ["US"],
        products: plaid.products || ["transactions"],
        user
      })
    });
    const json = await response.json();
    console.log(JSON.stringify({
      ok: response.ok && Boolean(json.link_token),
      httpStatus: response.status,
      environment: plaid.environment,
      hasLinkToken: Boolean(json.link_token),
      expiration: json.expiration || null,
      requestId: json.request_id || null,
      errorType: json.error_type || null,
      errorCode: json.error_code || null,
      errorMessage: json.error_message || null
    }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({
      ok: false,
      networkError: error.message,
      cause: error.cause && error.cause.message ? error.cause.message : null,
      code: error.cause && error.cause.code ? error.cause.code : null
    }, null, 2));
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
