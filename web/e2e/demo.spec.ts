import { expect, test } from "@playwright/test";

type Probe = { scenarios: { id: string; steps: number; result?: string }[]; brokenRefs(): string[]; go(id: string, i: number): void; files: string[] };
const probe = (page: import("@playwright/test").Page) => page.evaluate(() => (globalThis as unknown as { stack: Probe }).stack);

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/fonts\.(googleapis|gstatic)/.test(m.text())) errors.push(m.text()); });
  (page as unknown as { errors: string[] }).errors = errors;
  await page.goto("demo/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
});
test.afterEach(async ({ page }) => { expect((page as unknown as { errors: string[] }).errors).toEqual([]); });

test("every scenario step points at a line that exists in the repo", async ({ page }) => {
  expect(await page.evaluate(() => (globalThis as unknown as { stack: Probe }).stack.brokenRefs())).toEqual([]);
  const files = await page.evaluate(() => (globalThis as unknown as { stack: Probe }).stack.files);
  expect(files).toEqual(expect.arrayContaining(["srcs/docker-compose.yml", "nginx/default.conf", "wordpress/run.sh", "mariadb/tmpl.sql"]));
});

test("requests end as the stack says: page and stylesheet answered, http, TLS 1.1 and 3306 refused", async ({ page }) => {
  const s = await probe(page);
  const result = Object.fromEntries(s.scenarios.map((x) => [x.id, x.result]));
  expect(result).toMatchObject({ page: "ok", static: "ok", http: "refused", tls11: "refused", "db-direct": "refused", "first-start": "ok", restart: "ok", crash: "ok" });
});

test("stepping through a page request highlights the config line @mobile", async ({ page }) => {
  await page.getByRole("button", { name: "Open the site" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-step", "1");
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-step", "6");
  await expect(page.locator("body")).toHaveAttribute("data-file", "nginx/default.conf");
  await expect(page.locator("#code .hl")).toContainText("fastcgi_pass wordpress:$WORDPRESS_PORT;");
  await expect(page.locator('#map g.node[data-node="wordpress"]')).toHaveClass(/on/);
  await expect(page.locator('#map g.node[data-node="mariadb"]')).not.toHaveClass(/\bon\b/);
  expect(page.url()).toContain("#page/6");
});

test("a refused request is marked refused", async ({ page }) => {
  await page.getByRole("button", { name: "Connect with TLS 1.1" }).click();
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-result", "refused");
  await expect(page.locator("#code .hl")).toContainText("ssl_protocols TLSv1.2 TLSv1.3;");
  await expect(page.locator('#map g.node[data-node="nginx"]')).toHaveClass(/refused/);
});

test("a shared link opens the same step", async ({ page }) => {
  await page.goto("demo/#first-start/3");
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-scenario", "first-start");
  await expect(page.locator("body")).toHaveAttribute("data-step", "3");
  await expect(page.locator("#code .hl")).toContainText("envsubst");
});

test("the highlighted line is scrolled into view @mobile", async ({ page }) => {
  await page.goto("demo/#first-start/7");
  await page.reload();
  await expect(page.locator("#code .hl")).toBeVisible();
  const [hl, code] = await Promise.all([page.locator("#code .hl").boundingBox(), page.locator("#code").boundingBox()]);
  expect(hl!.y).toBeGreaterThanOrEqual(code!.y);
  expect(hl!.y + hl!.height).toBeLessThanOrEqual(code!.y + code!.height);
});

test("tapping a container shows its files @mobile", async ({ page }) => {
  await page.locator('#map g.node[data-node="mariadb"]').click();
  await expect(page.locator("#tabs button")).toHaveText(["Dockerfile", "run.sh", "tmpl.sql"]);
  await page.getByRole("tab", { name: "tmpl.sql" }).click();
  await expect(page.locator("#code")).toContainText("CREATE USER IF NOT EXISTS");
});

test("play runs to the last step", async ({ page }) => {
  await page.clock.install();
  await page.getByRole("button", { name: "nginx crashes" }).click();
  await page.getByRole("button", { name: "Play" }).click();
  await page.clock.runFor(6000);
  await expect(page.locator("body")).toHaveAttribute("data-step", "3");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});

test("version stamp", async ({ request }) => {
  const v = await (await request.get("demo/version.json")).json();
  expect(v.sha).toMatch(/^[0-9a-f]{7,40}$/);
  if (process.env.EXPECT_SHA) expect(v.sha).toBe(process.env.EXPECT_SHA);
});
