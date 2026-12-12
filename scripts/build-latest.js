const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const buildDir = path.join(root, ".latest-build");
const releaseDir = path.join(root, "release");
const releaseExe = path.join(releaseDir, "MyFin.exe");
const desktopShortcut = path.join(process.env.USERPROFILE || "", "Desktop", "MyFin (Source).lnk");
const isWin = process.platform === "win32";

function removeDir(dir) {
  if (!fs.existsSync(dir)) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`removed ${path.relative(root, dir)}`);
  } catch (error) {
    throw new Error(`Could not remove ${dir}. Close MyFin if it is running, then retry. ${error.message}`);
  }
}

function findPortableExe(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findPortableExe(fullPath);
      if (found) return found;
    } else if (/^MyFin .*\.exe$/i.test(entry.name)) {
      return fullPath;
    }
  }
  return null;
}

function createDesktopShortcut() {
  if (!isWin || !process.env.USERPROFILE) return;
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    "$shell = New-Object -ComObject WScript.Shell",
    `$shortcut = $shell.CreateShortcut(${JSON.stringify(desktopShortcut)})`,
    `$shortcut.TargetPath = ${JSON.stringify(releaseExe)}`,
    `$shortcut.WorkingDirectory = ${JSON.stringify(releaseDir)}`,
    `$shortcut.IconLocation = ${JSON.stringify(`${releaseExe},0`)}`,
    "$shortcut.Save()"
  ].join("; ");

  const result = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "Could not create Desktop shortcut.");
  }
  console.log(`shortcut ${desktopShortcut}`);
}

function main() {
  const builder = path.join(root, "node_modules", "electron-builder", "cli.js");
  if (!fs.existsSync(builder)) {
    throw new Error("electron-builder is not installed. Run npm install first.");
  }

  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && (entry.name === ".latest-build" || entry.name.startsWith("dist"))) {
      removeDir(path.join(root, entry.name));
    }
  }

  removeDir(releaseDir);

  const env = {
    ...process.env,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, "--use-system-ca"].filter(Boolean).join(" "),
    CSC_IDENTITY_AUTO_DISCOVERY: "false"
  };

  const buildArgs = ["--win", "portable", "--config.directories.output=.latest-build"];
  execFileSync(process.execPath, [builder, ...buildArgs], {
    cwd: root,
    stdio: "inherit",
    env
  });

  const builtExe = findPortableExe(buildDir);
  if (!builtExe) throw new Error("Build completed, but no portable MyFin executable was found.");

  fs.mkdirSync(releaseDir, { recursive: true });
  fs.copyFileSync(builtExe, releaseExe);
  console.log(`latest ${releaseExe}`);

  removeDir(buildDir);
  createDesktopShortcut();
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
