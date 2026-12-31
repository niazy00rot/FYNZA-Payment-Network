#!/usr/bin/env bash
# Standard FYNZA build: build, deploy, prune the build cache, report disk.
set -euo pipefail
cd /opt/transec/transec
docker build -t transec:light . 
docker tag transec:light transec:latest
docker-compose up -d --force-recreate central
docker builder prune -f >/dev/null
docker image prune -f >/dev/null
df -h / | tail -1
