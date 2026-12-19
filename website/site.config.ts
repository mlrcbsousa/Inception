// Per-repo settings. Everything else in website/ is the shared docs template
// (templates/docs-fumadocs in the pipeline repo); keep repo-specific values here.
export const site = {
  name: "container stack",
  repo: "mlrcbsousa/Inception",
  branch: "main",
  // label shown as ~/<path> in the header, lowercase like the design system
  path: "container-stack",
  description: "WordPress in three containers built from Alpine: nginx with TLS 1.2/1.3 on the only published port, php-fpm and MariaDB, wired with docker compose. One make command, a stack test in CI, and a browser explorer of the request path.",
  // GitHub Pages project path; overridden by DOCS_BASE_PATH (empty for a custom domain)
  basePath: process.env.DOCS_BASE_PATH ?? "/Inception",
  // the explorer lives at <basePath>/demo/ (web/dist copied in by scripts/sync.mjs)
  demo: true,
  portfolio: "https://manuel.software/projects/inception",
  // public URL of the site (for absolute link-preview URLs); no trailing slash
  url: process.env.SITE_URL ?? "https://mlrcbsousa.github.io/Inception",
  // 1200×630 link-preview card, rendered by web/scripts/og.mjs into docs/assets/
  ogImage: "assets/og.jpg",
  ogAlt: "WordPress in three containers: a request drawn through nginx, wordpress and mariadb",
};
