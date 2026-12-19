#!/bin/bash
# Checks a running stack (`make` first) the way a reviewer would:
# containers, ports, TLS, WordPress users, the database, restart on failure
# and data that survives `make down && make up`. Prints one line per check
# and exits 1 if any failed.
#
#   tests/stack.sh              all checks
#   tests/stack.sh --no-restart skip the restart and persistence checks

set -u
cd "$(dirname "$0")/.." || exit 1
set -a; . srcs/.env; set +a

COMPOSE="docker compose -f srcs/docker-compose.yml --env-file srcs/.env"
CA="${VOLUME_CERTS_PATH}/${LOGIN}_CA.crt"
URL="https://${DOMAIN}"
pass=0 fail=0
ok() { pass=$((pass + 1)); echo "ok    $*"; }
ko() { fail=$((fail + 1)); printf '\033[31mFAIL  %s\033[0m\n' "$*"; }
check() { local what=$1; shift; if "$@" >/dev/null 2>&1; then ok "$what"; else ko "$what"; fi; }

# HTTPS through the real name, verified against the local CA (no -k).
get() { curl -sS --max-time 10 --cacert "$CA" --resolve "${DOMAIN}:${NGINX_PORT}:127.0.0.1" "$@"; }
wp() { docker exec wordpress wp --allow-root "$@"; }
sql() { docker exec mariadb mysql -N -u "$MARIADB_USER_NAME" -p"$MARIADB_USER_PASS" "$@"; }

wait_ready() { # WordPress answers with its title over HTTPS
	for _ in $(seq 1 90); do
		get "$URL/" 2>/dev/null | grep -q "<title>.*${WORDPRESS_TITLE}" && return 0
		sleep 2
	done
	return 1
}

if wait_ready; then ok "WordPress answers on $URL"; else ko "WordPress answers on $URL (waited 3 min)"; $COMPOSE ps; $COMPOSE logs --tail=40; exit 1; fi

# --- containers --------------------------------------------------------------
running=$($COMPOSE ps --status running --format '{{.Service}}' | sort | tr '\n' ' ')
[ "$running" = "mariadb nginx wordpress " ] && ok "three services running: $running" || ko "three services running (got: $running)"
for s in mariadb wordpress nginx; do
	img=$(docker inspect -f '{{.Config.Image}}' "$s" 2>/dev/null)
	[ "$img" = "$s" ] && ok "$s runs its own image, built from requirements/$s" || ko "$s image is '$img'"
	pid1=$(docker inspect -f '{{.Path}}' "$s" 2>/dev/null)
	[ "$pid1" = "/run.sh" ] && ok "$s entrypoint is /run.sh (exec's the daemon in the foreground)" || ko "$s entrypoint is '$pid1'"
done
check "no Dockerfile pulls a ready-made service image or uses :latest" \
	bash -c '! grep -hE "^FROM" srcs/requirements/*/Dockerfile | grep -vE "^FROM alpine:[0-9]+\.[0-9]+$"'
check "no entrypoint keeps a container alive with tail -f, sleep infinity or while true" \
	bash -c '! grep -nE "tail -f|sleep infinity|while true" srcs/requirements/*/tools/*.sh'
check "no password in any Dockerfile" bash -c '! grep -niE "pass(word)?[ =:]+[^$ ]" srcs/requirements/*/Dockerfile'
check "no host network or links in compose" bash -c '! grep -nE "network_mode: *host|^ *links:" srcs/docker-compose.yml'

# --- ports and TLS -----------------------------------------------------------
ports=$(docker ps --format '{{.Names}} {{.Ports}}' | grep -E '^(mariadb|wordpress|nginx) ' | grep -- '->' | sort)
if [ "$(echo "$ports" | wc -l)" = 1 ] && echo "$ports" | grep -q "^nginx .*:${NGINX_PORT}->${NGINX_PORT}/tcp"; then
	ok "only nginx publishes a port, ${NGINX_PORT}"
else ko "published ports: $ports"; fi
check "port 80 is closed" bash -c '! curl -s --max-time 3 http://127.0.0.1:80/'
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${NGINX_PORT}/")
[ "$code" = 400 ] && ok "plain HTTP on ${NGINX_PORT} gets 400, never the site" || ko "plain HTTP on ${NGINX_PORT} answered $code"
check "certificate for ${DOMAIN} verifies against the local CA" get -o /dev/null "$URL/"
tls() { echo | openssl s_client -connect "127.0.0.1:${NGINX_PORT}" -servername "$DOMAIN" "$1" 2>/dev/null | grep -q "^New, TLS"; }
check "TLS 1.2 accepted" tls -tls1_2
check "TLS 1.3 accepted" tls -tls1_3
check "TLS 1.1 refused" bash -c "! (echo | openssl s_client -connect 127.0.0.1:${NGINX_PORT} -tls1_1 2>/dev/null | grep -q '^New, TLS')"
get "$URL/wp-login.php" | grep -q 'user_login' && ok "PHP pages are served through php-fpm (wp-login.php)" || ko "wp-login.php"

# --- WordPress ---------------------------------------------------------------
users=$(wp user list --field=user_login 2>/dev/null | sort | tr '\n' ' ')
[ "$(wp user list --role=administrator --field=user_login 2>/dev/null)" = "$WORDPRESS_ADMIN_NAME" ] \
	&& ok "administrator is $WORDPRESS_ADMIN_NAME" || ko "administrator (users: $users)"
echo "$WORDPRESS_ADMIN_NAME" | grep -qiE 'admin' && ko "administrator name contains 'admin'" || ok "administrator name does not contain 'admin'"
[ "$(wp user list --role=author --field=user_login 2>/dev/null)" = "$WORDPRESS_USER_NAME" ] \
	&& ok "second user $WORDPRESS_USER_NAME is an author" || ko "author user (users: $users)"
check "wp-config.php points at the mariadb container" bash -c "docker exec wordpress grep -q \"'DB_HOST', '${MARIADB_HOST}'\" wp-config.php"

# --- MariaDB -----------------------------------------------------------------
sql -e 'SHOW TABLES' "$WORDPRESS_DB_NAME" 2>/dev/null | grep -q wp_users && ok "database ${WORDPRESS_DB_NAME} has the WordPress tables" || ko "database ${WORDPRESS_DB_NAME} tables"
[ "$(docker exec mariadb mysql -N -u root -p"$MARIADB_ROOT_PASS" -e "SELECT COUNT(*) FROM mysql.user WHERE user=''" 2>/dev/null)" = 0 ] \
	&& ok "no anonymous database users" || ko "anonymous database users exist"
check "no test database" bash -c "! docker exec mariadb mysql -u root -p'$MARIADB_ROOT_PASS' -e 'USE test'"
check "root cannot log in without the password" bash -c "! docker exec mariadb mysql -u root -e 'SELECT 1'"
check "root can log in with the password" docker exec mariadb mysql -u root -p"$MARIADB_ROOT_PASS" -e 'SELECT 1'
check "port 3306 is not reachable from the host" bash -c '! (exec 3<>/dev/tcp/127.0.0.1/3306) 2>/dev/null'

# --- volumes, restart, persistence -------------------------------------------
for v in "$VOLUME_MARIADB:$VOLUME_MARIADB_PATH" "$VOLUME_WORDPRESS:$VOLUME_WORDPRESS_PATH"; do
	name=${v%%:*} path=${v#*:}
	dev=$(docker volume inspect -f '{{index .Options "device"}}' "$name" 2>/dev/null)
	[ "$dev" = "$path" ] && ok "volume $name is stored in $path on the host" || ko "volume $name device '$dev'"
done
check "the WordPress files are in the host folder" sudo test -f "$VOLUME_WORDPRESS_PATH/wp-config.php"

if [ "${1:-}" != "--no-restart" ]; then
	before=$(docker inspect -f '{{.RestartCount}}' nginx)
	docker exec nginx sh -c 'kill -9 $(pgrep -o nginx)' >/dev/null 2>&1
	for _ in $(seq 1 30); do [ "$(docker inspect -f '{{.RestartCount}}' nginx)" -gt "$before" ] && break; sleep 1; done
	if [ "$(docker inspect -f '{{.RestartCount}}' nginx)" -gt "$before" ] && wait_ready; then
		ok "nginx restarts by itself after its process is killed"
	else ko "nginx did not restart after a crash"; fi

	stamp="persist-$(date +%s)"
	wp post create --post_title="$stamp" --post_status=publish >/dev/null 2>&1
	$COMPOSE down >/dev/null 2>&1 && $COMPOSE up -d >/dev/null 2>&1
	if wait_ready && get "$URL/" | grep -q "$stamp"; then
		ok "a new post survives make down && make up"
	else ko "post $stamp was lost after down/up"; fi
fi

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
