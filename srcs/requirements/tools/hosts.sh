#!/bin/bash
# Point $DOMAIN (and www.$DOMAIN) at the nginx container in /etc/hosts, or
# remove those lines. Only needed for a DOMAIN that is not *.localhost.
# Usage: hosts.sh create|delete DOMAIN
set -eu

ACTION=${1:-}
DOMAIN=${2:?usage: hosts.sh create|delete DOMAIN}
MARK="# inception"

hosts_delete() {
    sudo sed -i "/ ${MARK}\$/d" /etc/hosts
}

hosts_create() {
    local ip
    ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' nginx)
    hosts_delete
    echo "${ip} ${DOMAIN} www.${DOMAIN} ${MARK}" | sudo tee -a /etc/hosts >/dev/null
}

case "$ACTION" in
    create) hosts_create; echo "hosts: ${DOMAIN} -> nginx" ;;
    delete) hosts_delete; echo "hosts: ${DOMAIN} removed" ;;
    *) echo "usage: hosts.sh create|delete DOMAIN" >&2; exit 2 ;;
esac
