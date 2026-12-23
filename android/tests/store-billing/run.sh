#!/usr/bin/env bash
# Checks the Google Play purchase flow without a device: needs only a JDK and Python.
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
python stubs.py "$out/src"
javac -encoding UTF-8 -d "$out/classes" $(find "$out/src" -name '*.java') \
  ../../app/src/playStore/java/com/tarik/dadoplayer/StoreBilling.java StoreBillingTest.java
java -cp "$out/classes" com.tarik.dadoplayer.StoreBillingTest
