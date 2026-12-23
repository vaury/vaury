# NIST ACVP ML-DSA vectors

The ACVP test (`tests/acvp.test.ts`) uses the official NIST ACVP-Server vectors. They are not redistributed here. Fetch them with:

```sh
sh scripts/fetch-acvp-vectors.sh
```

- Source: https://github.com/usnistgov/ACVP-Server, commit `c719d09ba78c58c8a2083f0967c23fafb2e088bc`.
- Path: `gen-val/json-files/<name>/internalProjection.json`, for `ML-DSA-keyGen-FIPS204`, `ML-DSA-sigGen-FIPS204` and `ML-DSA-sigVer-FIPS204`.
- Integrity: the script checks the downloads against `SHA256SUMS`.

The vectors are treated as data only.
