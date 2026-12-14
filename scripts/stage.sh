#!/bin/sh
# Copies only the files the TV app needs into $1 (no .git, tests, docs or tooling).
set -e
OUT="$1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
rm -rf "$OUT"
mkdir -p "$OUT"
cd "$ROOT"
cp index.html "$OUT/"
cp -R css js assets sample "$OUT/"
cp LICENSE "$OUT/"
