// The stack as data: the parts on the diagram, the repo files behind each
// part, and step-by-step scenarios (a request, a first start, a crash).
// Every step points at the line in the real file that makes it happen;
// build.mjs and the Playwright tests fail if a line is no longer there.
import files from "./files.gen.json";

export type NodeId = "browser" | "host" | "nginx" | "wordpress" | "mariadb" | "certs" | "web" | "db";
export type Ref = { file: string; find: string };
export type Step = { at: NodeId; from?: NodeId; text: string; ref?: Ref; result?: "ok" | "refused" };
export type Scenario = { id: string; title: string; kind: "request" | "lifecycle"; summary: string; steps: Step[] };

export const FILES = files as Record<string, string>;

export const NODES: Record<NodeId, { label: string; sub: string; files: string[] }> = {
  browser: { label: "browser", sub: "your machine", files: [] },
  host: { label: "host :443", sub: "only published port", files: ["srcs/docker-compose.yml", "srcs/.env.example"] },
  nginx: { label: "nginx", sub: "TLS, static files", files: ["nginx/Dockerfile", "nginx/run.sh", "nginx/default.conf"] },
  wordpress: { label: "wordpress", sub: "php-fpm :9000", files: ["wordpress/Dockerfile", "wordpress/run.sh", "wordpress/www.conf"] },
  mariadb: { label: "mariadb", sub: "SQL :3306", files: ["mariadb/Dockerfile", "mariadb/run.sh", "mariadb/tmpl.sql"] },
  certs: { label: "certs", sub: "read-only", files: ["tools/certs.sh"] },
  web: { label: "web", sub: "WordPress files", files: ["srcs/docker-compose.yml"] },
  db: { label: "db", sub: "tables", files: ["srcs/docker-compose.yml"] },
};

const r = (file: string, find: string): Ref => ({ file, find });

export const SCENARIOS: Scenario[] = [
  {
    id: "page", kind: "request", title: "Open the site",
    summary: "https://msousa.localhost/ goes through all three containers and back.",
    steps: [
      { at: "browser", text: "The browser resolves msousa.localhost. Every *.localhost name points at this machine, so no /etc/hosts entry is needed.", ref: r("srcs/.env.example", "DOMAIN=${LOGIN}.localhost") },
      { at: "host", from: "browser", text: "It connects to port 443 on the host. Compose publishes that one port, and only on nginx.", ref: r("srcs/docker-compose.yml", "- ${NGINX_PORT}:${NGINX_PORT}") },
      { at: "nginx", from: "host", text: "nginx only speaks TLS 1.2 and 1.3 on this port.", ref: r("nginx/default.conf", "ssl_protocols TLSv1.2 TLSv1.3;") },
      { at: "certs", from: "nginx", text: "It presents the server certificate from the certs volume, mounted read-only. certs.sh signed it with a local CA that the browser has to trust.", ref: r("nginx/default.conf", "ssl_certificate $CERTIFICATE_PATH;") },
      { at: "nginx", from: "certs", text: "The path / is not a file, so try_files falls back to /index.php.", ref: r("nginx/default.conf", "try_files $uri $uri/ /index.php?$args;") },
      { at: "wordpress", from: "nginx", text: "A .php path goes over FastCGI to the wordpress container on port 9000, by its service name on the inception network.", ref: r("nginx/default.conf", "fastcgi_pass wordpress:$WORDPRESS_PORT;") },
      { at: "web", from: "wordpress", text: "php-fpm runs index.php from the web volume, the same folder nginx reads static files from.", ref: r("srcs/docker-compose.yml", "- web:${VOLUME_WORDPRESS_MOUNT_PATH:?}") },
      { at: "mariadb", from: "wordpress", text: "WordPress queries the database at mariadb:3306, as the user that init.sql created for it.", ref: r("mariadb/tmpl.sql", "GRANT ALL PRIVILEGES ON $WORDPRESS_DB_NAME.*") },
      { at: "db", from: "mariadb", text: "The tables live in the db volume, a folder on the host, so they outlive the container.", ref: r("srcs/docker-compose.yml", "- db:${VOLUME_MARIADB_MOUNT_PATH:?}") },
      { at: "wordpress", from: "mariadb", text: "Rows come back and PHP renders the page.", ref: r("wordpress/www.conf", "listen = $WORDPRESS_PORT") },
      { at: "nginx", from: "wordpress", text: "php-fpm hands the HTML back to nginx over the same FastCGI connection.", ref: r("nginx/default.conf", "include fastcgi_params;") },
      { at: "browser", from: "nginx", text: "nginx encrypts the response and sends it to the browser.", result: "ok" },
    ],
  },
  {
    id: "static", kind: "request", title: "Load a stylesheet",
    summary: "Static files never reach PHP: nginx reads them from the shared web volume.",
    steps: [
      { at: "host", from: "browser", text: "GET /wp-includes/css/dashicons.min.css over HTTPS on port 443.", ref: r("srcs/docker-compose.yml", "- ${NGINX_PORT}:${NGINX_PORT}") },
      { at: "nginx", from: "host", text: "The name ends in .css, so this location matches and adds a long cache header.", ref: r("nginx/default.conf", "location ~* \\.(js|css|png|jpg|jpeg|gif|ico)$ {") },
      { at: "web", from: "nginx", text: "nginx reads the file from the web volume. The wordpress container shares that volume but does no work here.", ref: r("nginx/default.conf", "root $VOLUME_WORDPRESS_MOUNT_PATH;") },
      { at: "browser", from: "nginx", text: "The file goes straight back to the browser.", result: "ok" },
    ],
  },
  {
    id: "http", kind: "request", title: "Try plain http://",
    summary: "Port 80 is not published, so there is nothing to answer.",
    steps: [
      { at: "host", from: "browser", text: "http:// means port 80. The host has nothing listening there: compose publishes only port 443.", ref: r("srcs/docker-compose.yml", "- ${NGINX_PORT}:${NGINX_PORT}"), result: "refused" },
    ],
  },
  {
    id: "tls11", kind: "request", title: "Connect with TLS 1.1",
    summary: "An old client offers TLS 1.1 and the handshake fails.",
    steps: [
      { at: "host", from: "browser", text: "The client reaches port 443.", ref: r("srcs/docker-compose.yml", "- ${NGINX_PORT}:${NGINX_PORT}") },
      { at: "nginx", from: "host", text: "It offers TLS 1.1 at most. nginx allows only 1.2 and 1.3, so the handshake fails before any HTTP is sent.", ref: r("nginx/default.conf", "ssl_protocols TLSv1.2 TLSv1.3;"), result: "refused" },
    ],
  },
  {
    id: "db-direct", kind: "request", title: "Reach the database directly",
    summary: "MariaDB has no published port: only containers on the network can talk to it.",
    steps: [
      { at: "host", from: "browser", text: "A client on the host tries 127.0.0.1:3306. The mariadb service publishes no port, so the connection is refused.", ref: r("srcs/docker-compose.yml", "container_name: mariadb"), result: "refused" },
    ],
  },
  {
    id: "first-start", kind: "lifecycle", title: "First start",
    summary: "make on empty folders: certificates, a new database, a WordPress install, then nginx.",
    steps: [
      { at: "certs", text: "make certs creates a local CA, then a server certificate for the domain signed by it.", ref: r("tools/certs.sh", "create_certificate_authority\n") },
      { at: "mariadb", text: "The data folder is empty, so run.sh creates the system tables.", ref: r("mariadb/run.sh", "mysql_install_db --user=mysql") },
      { at: "mariadb", text: "envsubst fills init.sql from the environment: the WordPress user and the root password.", ref: r("mariadb/run.sh", "cat tmpl.sql | envsubst > ${SETUP}") },
      { at: "mariadb", text: "init.sql also deletes the anonymous users and the test database that mysql_install_db leaves. An anonymous local user would shadow the WordPress user on local logins.", ref: r("mariadb/tmpl.sql", "DELETE FROM mysql.user WHERE user='';") },
      { at: "db", from: "mariadb", text: "mysqld runs in the foreground as PID 1's child and applies init.sql on every start.", ref: r("mariadb/run.sh", "exec mysqld --user=mysql") },
      { at: "wordpress", from: "mariadb", text: "Compose starts wordpress only once mariadb's healthcheck (mysqladmin ping) passes.", ref: r("srcs/docker-compose.yml", "condition: service_healthy") },
      { at: "wordpress", text: "No wp-config.php yet: wp-cli writes one with the database settings.", ref: r("wordpress/run.sh", "wp config create --allow-root") },
      { at: "mariadb", from: "wordpress", text: "wp-cli installs WordPress and creates the administrator.", ref: r("wordpress/run.sh", "wp core install --allow-root") },
      { at: "wordpress", from: "mariadb", text: "And a second user with the author role.", ref: r("wordpress/run.sh", "--role=author") },
      { at: "wordpress", text: "php-fpm takes over the process in the foreground.", ref: r("wordpress/run.sh", "exec php-fpm7 --nodaemonize") },
      { at: "nginx", from: "wordpress", text: "nginx starts after wordpress and writes its config from the template.", ref: r("nginx/run.sh", "envsubst '$NGINX_PORT $DOMAIN") },
      { at: "nginx", text: "Then it runs in the foreground: daemon off.", ref: r("nginx/run.sh", "exec nginx -g 'daemon off;'"), result: "ok" },
    ],
  },
  {
    id: "restart", kind: "lifecycle", title: "make down, make up",
    summary: "New containers, same folders: every setup step is skipped and the data is still there.",
    steps: [
      { at: "mariadb", text: "The system tables already exist in the db folder, so there is no install.", ref: r("mariadb/run.sh", "if [ ! -d \"/var/lib/mysql/mysql\" ]; then") },
      { at: "mariadb", text: "init.sql runs again. It is safe to repeat: the user is created only if missing.", ref: r("mariadb/tmpl.sql", "CREATE USER IF NOT EXISTS") },
      { at: "wordpress", from: "mariadb", text: "wp-config.php is in the web folder already.", ref: r("wordpress/run.sh", "echo \"Wordpress config already created\"") },
      { at: "wordpress", text: "And WordPress is installed, so the posts and users are the ones from before.", ref: r("wordpress/run.sh", "echo \"Wordpress core already installed\"") },
      { at: "nginx", from: "wordpress", text: "nginx writes its config again in the new container and starts.", ref: r("nginx/run.sh", "exec nginx -g 'daemon off;'"), result: "ok" },
    ],
  },
  {
    id: "crash", kind: "lifecycle", title: "nginx crashes",
    summary: "Kill the nginx process: Docker restarts the container by itself.",
    steps: [
      { at: "nginx", text: "The nginx master process is killed. It was the init process's only child, so the container exits with an error.", ref: r("srcs/docker-compose.yml", "init: true") },
      { at: "host", from: "nginx", text: "The restart policy is on-failure, so Docker starts the same container again.", ref: r("srcs/docker-compose.yml", "restart: on-failure") },
      { at: "nginx", from: "host", text: "run.sh finds the config from the first run and goes straight to nginx.", ref: r("nginx/run.sh", "echo \"Nginx config already created\""), result: "ok" },
    ],
  },
];

/** 1-based line of a ref in its file, or 0 when the text is gone. */
export function lineOf(ref: Ref): number {
  const text = FILES[ref.file];
  if (text === undefined) return 0;
  const i = text.indexOf(ref.find);
  return i < 0 ? 0 : text.slice(0, i).split("\n").length;
}

/** Every ref that no longer matches its file, as "file: text". */
export function brokenRefs(): string[] {
  return SCENARIOS.flatMap((s) => s.steps).filter((st) => st.ref && !lineOf(st.ref)).map((st) => `${st.ref!.file}: ${st.ref!.find}`);
}
