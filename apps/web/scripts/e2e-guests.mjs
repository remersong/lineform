// Browser test of guests (ADR-047), with examples/restock against a running API with DEV_AUTH=1. The owner adds supplies and a cleaner,
// and makes a link with a code. A browser that never signed in opens it, gets the code and the PIN wrong and then right, and marks
// something low; the owner sees who did. Then the link is turned off. Screenshots go to SHOTS (default ./e2e-shots).
// Usage: node scripts/e2e-guests.mjs [baseUrl]
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:8787";
const shots = process.env.SHOTS ?? path.resolve("e2e-shots");
mkdirSync(shots, { recursive: true });
const appDir = path.resolve(import.meta.dirname, "../../../examples/restock");

const files = {};
const walk = (rel) => {
  for (const name of readdirSync(path.join(appDir, rel))) {
    const r = rel ? `${rel}/${name}` : name;
    if (statSync(path.join(appDir, r)).isDirectory()) walk(r);
    else if (!name.endsWith(".d.ts")) files[r] = readFileSync(path.join(appDir, r), "utf8");
  }
};
for (const f of ["lineform.json", "index.html"]) files[f] = readFileSync(path.join(appDir, f), "utf8");
walk("src");
walk("server");

const step = (msg) => console.log(`• ${msg}`);
const browser = await chromium.launch();
const errors = [];
const person = async (who) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && errors.push(`${who} console: ${m.text()}`));
  return { page, app: page.frameLocator("iframe"), shot: (name) => page.screenshot({ path: `${shots}/${name}.png` }) };
};
const must = (ok, what) => {
  if (!ok) throw new Error(what);
};

const owner = await person("owner");
let visitor;
try {
  const { page } = owner;
  await page.goto(`${base}/signin`);
  await page.getByLabel("Email").fill(`e2e-guests-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("textbox").and(page.locator(":not([type=email])")).fill("Sam");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("link", { name: "Apps", exact: true }).waitFor();
  const call = (method, url, body) =>
    page.evaluate(
      async ([method, url, body]) => {
        const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
        return { ok: res.ok, json: await res.json().catch(() => null) };
      },
      [method, url, body],
    );
  const app = (await call("POST", "/v1/apps", { name: "Restock", icon: "🧴", color: "#0b6e4f" })).json;
  const deployed = await call("POST", `/v1/apps/${app.id}/deployments`, { files, message: "first version" });
  must(deployed.ok, `deploy failed: ${JSON.stringify(deployed.json)}`);
  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByRole("button", { name: "Use this version" }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Try version 1 as a guest/ }).waitFor();
  await page.getByRole("button", { name: "Use this version" }).click();
  await page.getByRole("heading", { name: "Live", exact: true }).waitFor();
  step("Restock is live");

  await page.goto(`${base}/apps/${app.id}`);
  for (const [name, room] of [["Dish soap", "Kitchen"], ["Coffee", "Kitchen"], ["Toilet paper", "Bathroom"]]) {
    await owner.app.getByRole("button", { name: "Add an item" }).click();
    await owner.app.getByLabel("What is it?").fill(name);
    await owner.app.getByLabel("Which room?").fill(room);
    await owner.app.getByRole("button", { name: "Add", exact: true }).click();
    await owner.app.getByText(name, { exact: true }).waitFor();
    await owner.app.getByLabel("What is it?").waitFor({ state: "detached" });
  }
  await owner.app.getByRole("button", { name: "Cleaners" }).click();
  await owner.app.getByPlaceholder("Name").fill("Ana");
  await owner.app.getByRole("button", { name: "Add", exact: true }).click();
  const pin = (await owner.app.getByText(/^\d{6}$/).textContent()).trim();
  await owner.shot("guests-1-owner-cleaners");
  step("the owner added supplies and a cleaner with a PIN");

  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByLabel("Who it's for").fill("Cleaners");
  await page.getByLabel("Code (optional)").fill("BEACH 24");
  await page.getByRole("button", { name: "Create guest link" }).click();
  await page.getByRole("button", { name: "Copy link" }).click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  must(/\/g\/[\w-]+$/.test(url), `not a guest link: ${url}`);
  await page.getByRole("heading", { name: "Guest links" }).scrollIntoViewIfNeeded();
  await owner.shot("guests-2-links");
  step("the owner made a link with a code");

  visitor = await person("guest");
  const asked = [];
  visitor.page.on("request", (r) => r.url().includes("/v1/") && asked.push(new URL(r.url()).pathname));
  await visitor.page.goto(url.replace(new URL(url).origin, base));
  await visitor.page.getByLabel("Code").fill("nope");
  await visitor.page.getByRole("button", { name: "Continue" }).click();
  await visitor.page.getByRole("alert").waitFor();
  await visitor.shot("guests-3-code");
  await visitor.page.getByLabel("Code").fill("beach 24");
  await visitor.page.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByLabel("PIN").fill(pin === "111111" ? "222222" : "111111");
  await visitor.app.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByRole("alert").waitFor();
  await visitor.shot("guests-4-pin");
  must(!asked.some((p) => p.startsWith("/v1/data")), `asked for data before getting in: ${asked}`);
  await visitor.app.getByLabel("PIN").fill(pin);
  await visitor.app.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByText("Hi, Ana").waitFor();
  must((await visitor.app.getByRole("button", { name: /Cleaners|Add an item|Delete/ }).count()) === 0, "a guest sees the owner's buttons");
  step("a wrong code and a wrong PIN are refused; the right ones let Ana in");

  await page.goto(`${base}/apps/${app.id}`);
  await owner.app.getByText("All stocked").waitFor();
  await visitor.app.getByRole("button", { name: "Coffee, running low" }).click();
  await owner.app.getByText("Ana said it’s low").waitFor({ timeout: 15_000 });
  await visitor.shot("guests-5-cleaner");
  await owner.shot("guests-6-owner-sees");
  step("Ana marked coffee low, and the owner saw it live, with the name");

  await visitor.page.reload();
  await visitor.app.getByText("Hi, Ana").waitFor();
  step("coming back doesn't ask again");

  await visitor.page.getByRole("button", { name: "Menu" }).click();
  await visitor.shot("guests-7-menu");
  await visitor.page.getByRole("button", { name: "I'm done on this device" }).click();
  await visitor.page.getByLabel("Code").waitFor();
  step("done on this device: the next person starts from the code");
  await visitor.page.getByLabel("Code").fill("BEACH24");
  await visitor.page.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByLabel("PIN").fill(pin);
  await visitor.app.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByText("Hi, Ana").waitFor();

  // Taken off the list in the app: out on the phone they're using, and the PIN is gone.
  await page.goto(`${base}/apps/${app.id}`);
  await owner.app.getByRole("button", { name: "Cleaners" }).click();
  await owner.app.getByRole("button", { name: "Remove Ana" }).click();
  await owner.app.getByText(pin).waitFor({ state: "detached" });
  await visitor.app.getByRole("button", { name: "Dish soap, running low" }).click();
  await visitor.page.getByLabel("Code").fill("beach24");
  await visitor.page.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByLabel("PIN").fill(pin);
  await visitor.app.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByRole("alert").waitFor();
  step("a cleaner taken off the list is out at the next tap, and the PIN stops working");
  await owner.app.getByPlaceholder("Name").fill("Bo");
  await owner.app.getByRole("button", { name: "Add", exact: true }).click();
  await visitor.app.getByLabel("PIN").fill((await owner.app.getByText(/^\d{6}$/).textContent()).trim());
  await visitor.app.getByRole("button", { name: "Continue" }).click();
  await visitor.app.getByText("Hi, Bo").waitFor();

  page.on("dialog", (d) => d.accept());
  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByText(/^Guests \(1\)$/).click(); // Ana has gone
  await page.getByRole("button", { name: "Remove Bo" }).waitFor();
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("button", { name: "Turn off" }).waitFor({ state: "detached" });
  await visitor.app.getByRole("button", { name: "Dish soap, running low" }).click();
  await visitor.page.getByText("This link isn't working").waitFor({ timeout: 15_000 });
  await visitor.shot("guests-8-off");
  step("turned off: Bo is out at the next tap");

  must(!errors.length, `errors:\n${errors.join("\n")}`);
  console.log("ok");
} catch (e) {
  await owner.shot("guests-failed-owner").catch(() => {});
  await visitor?.shot("guests-failed-guest").catch(() => {});
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
