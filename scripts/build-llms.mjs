// Builds public/llms-full.txt (every agent doc in one file) from
// public/llms.txt and the pages it links to under public/llms/.
// Runs before every build; also `npm run llms`.
import { readFileSync, writeFileSync } from "node:fs";

const index = readFileSync("public/llms.txt", "utf8");
const pages = [...index.matchAll(/\]\((\/llms\/[a-z0-9-]+\.md)\)/g)].map((m) => m[1]);
const seen = new Set();
const parts = [index.trim()];
for (const page of pages) {
  if (seen.has(page)) continue;
  seen.add(page);
  const body = readFileSync(`public${page}`, "utf8").trim();
  parts.push(`<!-- ${page} -->\n\n${body}`);
}
writeFileSync("public/llms-full.txt", `${parts.join("\n\n---\n\n")}\n`);
console.log(`llms-full.txt: ${seen.size} pages`);
