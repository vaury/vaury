#!/bin/sh
# Downloads the pinned NIST ACVP ML-DSA vectors and verifies them against SHA256SUMS.
set -eu
cd "$(dirname "$0")/../tests/vectors/acvp"
REV=c719d09ba78c58c8a2083f0967c23fafb2e088bc
for n in ML-DSA-keyGen-FIPS204 ML-DSA-sigGen-FIPS204 ML-DSA-sigVer-FIPS204; do
  curl -fsSL "https://raw.githubusercontent.com/usnistgov/ACVP-Server/$REV/gen-val/json-files/$n/internalProjection.json" -o "$n.json"
done
shasum -a 256 -c SHA256SUMS
