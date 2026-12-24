#!/usr/bin/env bash
# Makes the Linux installation files (.deb and .AppImage).
set -e
command -v node >/dev/null || { echo "Node.js is not installed. Get version 22 from https://nodejs.org"; exit 1; }
exec node "$(dirname "$(readlink -f "$0")")/create-installer.mjs" "$@"
