const path = require("path");
const fs = require("fs");

function configureProfile(app) {
  const userData = process.argv.includes("--smoke")
    ? fs.mkdtempSync(path.join(app.getPath("temp"), "myfin-source-smoke-"))
    : path.join(app.getPath("appData"), "myfin-source");
  fs.mkdirSync(userData, { recursive: true });
  app.setPath("userData", userData);
  return path.join(userData, "myfin-data.json");
}

module.exports = { configureProfile };
