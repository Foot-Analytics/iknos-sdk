# Changelog

## 2.0.0 (beta)

First release of the TypeScript SDK for the Foot Analytics API v2.

- Typed client generated from the OpenAPI document (`openapi/v2.beta.json`).
- Endpoints: `getLocalInstant`, `getLocalPrediction`, `getLocalPredictionSince`,
  `getLocalWellness`, `getLocalTimeZone`, `getLocalLimits`, `listLocalZones`,
  `getZoneInstant`, `getZoneLimits`, `getCounterInstant`, `getCounterLimits`.
- `ApiError` and `MissingInPeriodError` carry the RFC 9457 problem document.
