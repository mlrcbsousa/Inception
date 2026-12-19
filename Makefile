# WordPress on nginx (TLS only) and MariaDB, each in its own container built
# from its own Dockerfile, wired with docker compose. Settings: srcs/.env.

-include ./srcs/.env

TOOLS			= ./srcs/requirements/tools
VOLUME_PATHS	= ${VOLUME_MARIADB_PATH} ${VOLUME_WORDPRESS_PATH} ${VOLUME_CERTS_PATH}
COMPOSE			= docker compose -f srcs/docker-compose.yml --env-file srcs/.env


##---  Run  ---##
all:		certs build up  ## create .env if missing, certificates, build images, start

srcs/.env:
			@cp srcs/.env.example $@
			@for key in MARIADB_ROOT_PASS MARIADB_USER_PASS WORDPRESS_ADMIN_PASS WORDPRESS_USER_PASS; do \
				sed -i "s/^$$key=$$/$$key=$$(openssl rand -hex 12)/" $@; done
			@echo "created $@ with random passwords"

env:		srcs/.env  ## srcs/.env from the example, with random passwords

build:		init  ## build the three images
			${COMPOSE} build

init:		srcs/.env
			mkdir -p ${VOLUME_PATHS}

up:			init  ## start the stack in the background
			${COMPOSE} up -d

down:		## stop and remove the containers (data stays)
			${COMPOSE} down

ps:			## container status
			${COMPOSE} ps


##---  Tools  ---##
certs:		init  ## local CA and server certificate for DOMAIN (once)
			cp ${TOOLS}/certs.sh ${VOLUME_CERTS_PATH}
			chmod +x ${VOLUME_CERTS_PATH}/certs.sh
			cd ${VOLUME_CERTS_PATH} && ./certs.sh ${DOMAIN} ${DOMAIN_IP} ${LOGIN}

hosts:		## map a DOMAIN that is not *.localhost to nginx in /etc/hosts (sudo)
			${TOOLS}/hosts.sh create ${DOMAIN}

test:		## check the running stack: TLS, ports, users, database, restart, persistence
			./tests/stack.sh


##---  Debug  ---##
logs:		## follow the logs of all services
			${COMPOSE} logs --tail=200 -f

mariadb:	## shell in a service container (also: wordpress, nginx)
			${COMPOSE} exec -it mariadb sh

wordpress:
			${COMPOSE} exec -it wordpress sh

nginx:
			${COMPOSE} exec -it nginx sh


##---  Docs  ---##
web:		## the stack explorer (web/dist)
			cd web && npm ci && npm run build

docs:		web  ## docs site in site/ (explorer at /demo/)
			cd website && npm ci && npm run build
			rm -rf site && cp -r website/out site

docs-serve:	web  ## live-reload docs at http://localhost:3000
			cd website && npm ci && npm run dev

e2e:		docs  ## Playwright on the built site (SITE_URL=... for the live one)
			cd web && npx playwright test


##---  Clean  ---##
# Only this project's containers, images, volumes and network, never
# everything on the machine.
clean:		## remove this stack's containers, images, volumes and network
			-${COMPOSE} down --rmi all --volumes --remove-orphans

fclean:		clean  ## also delete the data folders (sudo, they belong to container users)
			-[ -n "${VOLUMES_ROOT}" ] && sudo rm -rf ${VOLUME_PATHS}
			-${TOOLS}/hosts.sh delete ${DOMAIN}
			rm -rf site

re:			fclean all

help:		## list targets
			@grep -E '^[a-z0-9_-]+:.*##' Makefile | sed 's/:.*##/\t/' | expand -t 14


.PHONY: all env build init up down ps certs hosts test logs mariadb wordpress nginx \
		web docs docs-serve e2e clean fclean re help
