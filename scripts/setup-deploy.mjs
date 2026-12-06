#!/usr/bin/env node
/**
 * Interactive Cloudflare setup + deploy for What I Eat.
 * Usage: npm run setup [-- --deploy-only | --setup-only | --keys-only | --yes]
 */

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER_JSONC = join(ROOT, "wrangler.jsonc");
const DEV_VARS = join(ROOT, ".dev.vars");
const DEV_VARS_EXAMPLE = join(ROOT, "dev.vars.example");

const D1_NAME = "food-tracker-db";
const R2_BUCKET = "meal-photos";
const PLACEHOLDER_DB_ID = "00000000-0000-0000-0000-000000000001";

const args = process.argv.slice(2);
const FLAG_DEPLOY_ONLY = args.includes("--deploy-only");
const FLAG_SETUP_ONLY = args.includes("--setup-only");
const FLAG_KEYS_ONLY = args.includes("--keys-only");
const FLAG_YES = args.includes("--yes");

const rl = readline.createInterface({ input, output });

function log(msg = "") {
  console.log(msg);
}

function heading(msg) {
  log(`\n\x1b[1m\x1b[36m▸ ${msg}\x1b[0m`);
}

function success(msg) {
  log(`  \x1b[32m✓\x1b[0m ${msg}`);
}

function warn(msg) {
  log(`  \x1b[33m!\x1b[0m ${msg}`);
}

function fail(msg) {
  log(`\n\x1b[31m✗ ${msg}\x1b[0m`);
  process.exit(1);
}

function run(cmd, cmdArgs = [], opts = {}) {
  const result = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: opts.inherit === false ? "pipe" : "inherit",
    encoding: "utf8",
    env: { ...process.env, ...opts.env },
  });
  if (result.status !== 0 && !opts.allowFail) {
    fail(`Command failed: ${cmd} ${cmdArgs.join(" ")}`);
  }
  return result;
}

function runCapture(cmd, cmdArgs = [], allowFail = false) {
  const result = run(cmd, cmdArgs, { inherit: false, allowFail });
  const stdout = result.stdout?.trim() ?? "";
  const stderr = result.stderr?.trim() ?? "";
  return [stdout, stderr].filter(Boolean).join("\n");
}

function wrangler(...wranglerArgs) {
  return run("npx", ["wrangler", ...wranglerArgs]);
}

function wranglerCapture(...wranglerArgs) {
  return runCapture("npx", ["wrangler", ...wranglerArgs], true);
}

function generateKey() {
  return randomBytes(32).toString("base64");
}

async function prompt(question, defaultValue) {
  const suffix = defaultValue !== undefined ? ` [${defaultValue}]` : "";
  const answer = (await rl.question(`${question}${suffix}: `)).trim();
  if (!answer && defaultValue !== undefined) return defaultValue;
  return answer;
}

async function chooseMode() {
  if (FLAG_KEYS_ONLY) return "keys";
  if (FLAG_DEPLOY_ONLY) return "deploy";
  if (FLAG_SETUP_ONLY) return "setup";

  log("\n\x1b[1mWhat I Eat — Cloudflare Setup\x1b[0m\n");
  log("  1) Full setup + deploy (recommended)");
  log("  2) Setup only (resources + secrets, no deploy)");
  log("  3) Deploy only (skip resource setup)");
  log("  4) Update access keys only\n");

  const choice = FLAG_YES ? "1" : await prompt("Choose", "1");

  switch (choice) {
    case "2":
      return "setup";
    case "3":
      return "deploy";
    case "4":
      return "keys";
    default:
      return "full";
  }
}

async function promptKeyMethod(label) {
  while (true) {
    log(`\n  \x1b[1m${label}\x1b[0m`);
    log("    1) Generate random key");
    log("    2) Enter manually");
    log("");
    log("  Type 1 or 2 — pressing Enter alone will NOT auto-generate.\n");

    const choice = FLAG_YES
      ? await prompt("  Choose (1=generate, 2=manual)", "2")
      : (await rl.question("  Choose: ")).trim();

    if (choice === "1") return "generate";
    if (choice === "2") return "manual";

    warn("  Invalid choice. Please type 1 or 2.");
  }
}

async function promptAccessKey(label) {
  const method = await promptKeyMethod(label);

  if (method === "manual") {
    while (true) {
      const key = await prompt("  Paste key (min 16 chars)", undefined);
      if (key.length >= 16) return key;
      warn("  Key must be at least 16 characters. Try again.");
    }
  }

  while (true) {
    const key = generateKey();
    log(`\n  Generated ${label}:`);
    log(`  ${key}\n`);

    if (FLAG_YES) return key;

    const accept = (await rl.question("  Use this key? (y/n/regenerate): "))
      .trim()
      .toLowerCase();

    if (accept === "y" || accept === "yes") {
      return key;
    }
    if (accept === "n" || accept === "no") {
      return promptAccessKey(label);
    }
    if (accept === "r" || accept === "regenerate") {
      continue;
    }
    warn("  Type y to accept, n to go back, or r to regenerate.");
  }
}

function ensureWrangler() {
  heading("Checking Wrangler");
  runCapture("npx", ["wrangler", "--version"]);
  success("Wrangler available");
}

function ensureLoggedIn() {
  heading("Cloudflare authentication");
  const who = wranglerCapture("whoami");
  if (!who.includes("You are logged in")) {
    warn("Not logged in. Opening browser for wrangler login...");
    wrangler("login");
    const retry = wranglerCapture("whoami");
    if (!retry.includes("You are logged in")) {
      fail("Login failed. Run: npx wrangler login");
    }
  }
  success(who.split("\n")[0] || "Logged in");
}

function readWranglerJsonc() {
  return readFileSync(WRANGLER_JSONC, "utf8");
}

function getDatabaseIdFromConfig() {
  const content = readWranglerJsonc();
  const match = content.match(/"database_id"\s*:\s*"([^"]+)"/);
  return match?.[1] ?? null;
}

function updateDatabaseIdInConfig(databaseId) {
  let content = readWranglerJsonc();
  content = content.replace(
    /"database_id"\s*:\s*"[^"]+"/,
    `"database_id": "${databaseId}"`,
  );
  writeFileSync(WRANGLER_JSONC, content);
  success(`Updated wrangler.jsonc database_id → ${databaseId}`);
}

function findRemoteDatabaseId() {
  try {
    const json = wranglerCapture("d1", "list", "--json");
    if (!json.startsWith("[")) return null;
    const databases = JSON.parse(json);
    const found = databases.find((db) => db.name === D1_NAME);
    return found?.uuid ?? null;
  } catch {
    return null;
  }
}

function parseDatabaseId(text) {
  const match =
    text.match(/database_id\s*=\s*"?([a-f0-9-]+)"?/i) ||
    text.match(/"uuid"\s*:\s*"([a-f0-9-]+)"/i);
  return match?.[1] ?? null;
}

function ensureD1() {
  heading(`D1 database (${D1_NAME})`);

  let databaseId = getDatabaseIdFromConfig();
  const isPlaceholder = !databaseId || databaseId === PLACEHOLDER_DB_ID;
  const remoteId = findRemoteDatabaseId();

  if (remoteId) {
    success(`Found remote database: ${remoteId}`);
    if (isPlaceholder || databaseId !== remoteId) {
      updateDatabaseIdInConfig(remoteId);
    }
    return remoteId;
  }

  if (!isPlaceholder) {
    success(`Using database_id from config: ${databaseId}`);
    return databaseId;
  }

  warn("Creating D1 database...");
  const created = wranglerCapture("d1", "create", D1_NAME);
  databaseId = parseDatabaseId(created) ?? findRemoteDatabaseId();

  if (!databaseId) {
    fail(
      "Could not determine database_id. Run: wrangler d1 create food-tracker-db",
    );
  }

  updateDatabaseIdInConfig(databaseId);
  success(`Created D1 database: ${databaseId}`);
  return databaseId;
}

function r2BucketExists() {
  try {
    const json = wranglerCapture("r2", "bucket", "list");
    if (!json.startsWith("[")) return false;
    const buckets = JSON.parse(json);
    return buckets.some(
      (b) => b.name === R2_BUCKET || b.bucket_name === R2_BUCKET,
    );
  } catch {
    return false;
  }
}

function ensureR2() {
  heading(`R2 bucket (${R2_BUCKET})`);
  if (r2BucketExists()) {
    success("Bucket already exists");
    return;
  }

  warn("Creating R2 bucket...");
  wrangler("r2", "bucket", "create", R2_BUCKET);

  if (r2BucketExists()) {
    success("Bucket created");
  } else {
    warn("Could not confirm bucket — it may already exist. Continuing.");
  }
}

function applyMigrations() {
  heading("Applying D1 migrations (remote)");
  wrangler("d1", "migrations", "apply", D1_NAME, "--remote");
  success("Migrations applied");
}

function putSecret(name, value) {
  const result = spawnSync("npx", ["wrangler", "secret", "put", name], {
    cwd: ROOT,
    input: value,
    encoding: "utf8",
    stdio: ["pipe", "inherit", "inherit"],
  });
  if (result.status !== 0) {
    fail(`Failed to set secret: ${name}`);
  }
}

async function configureSecrets() {
  heading("Access keys");

  const ownerKey = await promptAccessKey("Owner access key");
  const dietitianKey = await promptAccessKey("Dietitian access key");

  if (ownerKey === dietitianKey) {
    fail("Owner and dietitian keys must be different");
  }

  // Optional keys: an AI agent (scoped, audited) and the phone health automation.
  const optional = {};
  for (const [name, label] of [
    ["AGENT_ACCESS_KEY", "Agent access key (AI agent: logs, reads, can't delete or change goals)"],
    ["HEALTH_INGEST_KEY", "Health ingest key (write-only, for the iPhone Shortcut)"],
  ]) {
    const want = FLAG_YES
      ? false
      : (await prompt(`Set ${label}? (y/n)`, "n")).toLowerCase().startsWith("y");
    if (want) optional[name] = await promptAccessKey(label);
  }
  const all = [ownerKey, dietitianKey, ...Object.values(optional)];
  if (new Set(all).size !== all.length) fail("Every key must be different");

  heading("Storing secrets on Cloudflare");
  putSecret("OWNER_ACCESS_KEY", ownerKey);
  success("OWNER_ACCESS_KEY set");
  putSecret("DIETITIAN_ACCESS_KEY", dietitianKey);
  success("DIETITIAN_ACCESS_KEY set");
  for (const [name, value] of Object.entries(optional)) {
    putSecret(name, value);
    success(`${name} set`);
  }

  const writeLocal = FLAG_YES
    ? (await prompt("Write keys to .dev.vars for local dev? (y/n)", "n"))
        .toLowerCase()
        .startsWith("y")
    : (await prompt("Write keys to .dev.vars for local dev? (y/n)", "y"))
        .toLowerCase()
        .startsWith("y");

  if (writeLocal) {
    writeFileSync(
      DEV_VARS,
      `OWNER_ACCESS_KEY=${ownerKey}\nDIETITIAN_ACCESS_KEY=${dietitianKey}\n` +
        Object.entries(optional).map(([k, v]) => `${k}=${v}\n`).join(""),
    );
    success("Wrote .dev.vars (gitignored)");

    if (!existsSync(DEV_VARS_EXAMPLE)) {
      writeFileSync(
        DEV_VARS_EXAMPLE,
        "OWNER_ACCESS_KEY=\nDIETITIAN_ACCESS_KEY=\n",
      );
    }
  }

  return { ownerKey, dietitianKey };
}

function deployApp() {
  heading("Building and deploying");
  run("npm", ["run", "deploy"]);

  const deployments = wranglerCapture("deployments", "list");
  const urlMatch = deployments.match(/https:\/\/[a-z0-9-]+\.workers\.dev/i);
  return urlMatch?.[0] ?? "https://what-i-eat.<your-subdomain>.workers.dev";
}

function printSummary({ ownerKey, dietitianKey, url, mode }) {
  log("\n\x1b[1m\x1b[32m════════════════════════════════════════\x1b[0m");
  log(
    mode === "keys"
      ? "\x1b[1m\x1b[32m  Access keys updated\x1b[0m"
      : "\x1b[1m\x1b[32m  Setup complete\x1b[0m",
  );
  log("\x1b[1m\x1b[32m════════════════════════════════════════\x1b[0m\n");

  if (mode !== "setup" && mode !== "keys" && url) {
    log(`  \x1b[1mLive URL:\x1b[0m  ${url}`);
  }

  if (ownerKey) {
    log(`\n  \x1b[1mOwner key\x1b[0m (you — full access):`);
    log(`  ${ownerKey}`);
    log(`\n  \x1b[1mDietitian key\x1b[0m (share with dietitian):`);
    log(`  ${dietitianKey}`);
    if (url && url.includes("workers.dev")) {
      const dietitianLink = `${url}/?key=${encodeURIComponent(dietitianKey)}`;
      log(`\n  \x1b[1mDietitian one-click link:\x1b[0m`);
      log(`  ${dietitianLink}`);
    } else if (mode === "keys") {
      log(`\n  \x1b[1mDietitian one-click link:\x1b[0m`);
      log(`  https://<your-app>.workers.dev/?key=${encodeURIComponent(dietitianKey)}`);
    }
    log(
      "\n  \x1b[33mSave these keys now — they cannot be read back from Cloudflare.\x1b[0m",
    );
    if (mode === "keys") {
      log(
        "\n  \x1b[33mKeys take effect immediately — no redeploy needed.\x1b[0m",
      );
    }
  }

  log("\n  Next steps:");
  if (mode === "keys" || mode === "full" || mode === "setup") {
    log("  • Open the app and enter your new owner key");
    log("  • Share the new dietitian key with your dietitian");
  }
  if (mode === "full" || mode === "deploy") {
    log("  • Redeploy after code changes: npm run deploy");
  }
  log("  • Change keys anytime: npm run setup:keys");
  log("  • Full guide: docs/DEPLOYMENT.md\n");
}

async function main() {
  process.chdir(ROOT);

  const mode = await chooseMode();
  let ownerKey = null;
  let dietitianKey = null;
  let url = null;

  try {
    ensureWrangler();
    ensureLoggedIn();

    if (mode !== "deploy") {
      if (mode === "keys") {
        ({ ownerKey, dietitianKey } = await configureSecrets());
      } else {
        ensureD1();
        ensureR2();
        applyMigrations();
        ({ ownerKey, dietitianKey } = await configureSecrets());
      }
    }

    if (mode === "full" || mode === "deploy") {
      url = deployApp();
      success("Deployed");
    }

    printSummary({ ownerKey, dietitianKey, url, mode });
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
