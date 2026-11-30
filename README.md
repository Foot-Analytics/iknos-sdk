# Foot Analytics API: TypeScript SDK

Typed client for the Foot Analytics API v2: real-time occupancy, predictions,
wellness and capacity limits for your sites, their zones and their counters.

> **Beta.** Every v2 endpoint is in beta: shapes can still change between
> minor versions. Pin an exact version and read the changelog before you
> upgrade.

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [Authentication](#authentication)
- [Concepts](#concepts)
- [Responses](#responses)
- [Errors](#errors)
- [Rate limits](#rate-limits)
- [Endpoints](#endpoints)
- [Versioning](#versioning)
- [Contributing](#contributing)
- [License](#license)

## Install

```sh
npm install @foot-analytics/sdk@beta
```

Requirements: Node.js 18 or later (it uses the built-in `fetch`), and
TypeScript 5 or later if you use TypeScript. The package ships ES modules and
type declarations.

## Quick start

```ts
import { client, getLocalInstant } from "@foot-analytics/sdk";

client.setConfig({
  auth: () => process.env.FOOT_ANALYTICS_API_KEY,
  throwOnError: true,
});

const { data } = await getLocalInstant({ path: { localId: 42 } });

if (data.values === null) {
  console.log("No reading yet");
} else {
  console.log(data.values);
}
```

Every endpoint is a function named after its operation (`getLocalInstant`,
`listLocalZones`…) that takes `path` and `query` parameters and returns the
typed body.

## Authentication

Every request needs an **API key**, sent as a bearer token:

```
Authorization: Bearer <your API key>
```

The SDK adds the header for you from `auth`. Ask your Foot Analytics contact
for a key. A key belongs to your organization and only reaches its sites.

- Keep the key on your server. Never ship it in a browser or mobile app.
- Read it from an environment variable or a secret store, never from source
  code.
- If a key leaks, ask us to revoke it and issue a new one.

## Concepts

| Term        | What it is                                                     | Id                                       |
| ----------- | -------------------------------------------------------------- | ---------------------------------------- |
| **local**   | a site or building; everything is measured per local           | integer (`localId`)                      |
| **zone**    | an area of a local: a floor, a wing, a desk area…              | string, unique **only within its local** |
| **counter** | a point measured by an optical counter: a meeting room, a door… | string, unique **only within its local** |

Zone and counter ids repeat across locals, so their endpoints always include
the `localId`: `/realtime/locals/{localId}/zones/{zone}/instant`. To find a
local's zones and counters, call `listLocalZones`.

**Dates** are workdays in the local's own calendar, as `YYYY-MM-DD`. Both ends
of a range (`from`, `to`) are inclusive. `getLocalTimeZone` gives a local's
IANA time zone.

## Responses

Every successful response is a `200` with a JSON body of the form
`{ values, meta }`.

**Single endpoints** (one local, zone or counter): `values` is the result, or
`null` when there's no data yet.

```json
{
  "values": { "occupancy": 312, "capacity": 900, "timestamp": 1764061200 },
  "meta": { "period": [] }
}
```

```json
{ "values": null, "meta": { "period": [] } }
```

"No data" is never an error: a site with no readings yet answers `200` with
`values: null`, so a polling client never mistakes a gap for a failure.

**List endpoints**: `values` is an array of rows, each with the entity's `id`
next to its fields. An empty list is `"values": []`.

```json
{
  "values": [
    { "id": "lobby", "zone": "lobby", "type": "zone" },
    { "id": "door-1", "zone": "door-1", "type": "counter" }
  ],
  "meta": { "period": [] }
}
```

**`meta.period`** is always an array. On endpoints that take a date range, it
explains why part of the range has no data:

```json
{ "reason": "NOT_IN_PRODUCTION", "from": "2026-10-27", "to": "2026-11-01" }
```

| `reason`            | Meaning                                             |
| ------------------- | --------------------------------------------------- |
| `NOT_IN_PRODUCTION` | the local wasn't in production those days           |
| `NOT_CREATED`       | the zone or counter didn't exist yet                |
| `NOT_COMPUTED`      | the data for that tag isn't computed for those days |

Treat a `reason` you don't recognize as a gap with no explanation: new reasons
can appear in minor versions.

**Forward compatibility.** New fields can be added to any response in a minor
version. Don't fail on fields you don't know.

## Errors

Every error is an [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem
document (`application/problem+json`) with a stable `code` and a `requestId`:

```json
{
  "type": "https://api.footanalytics.com/problems/missing-in-period",
  "title": "Missing in period",
  "status": 404,
  "code": "MISSING_IN_PERIOD",
  "detail": "No production data for the requested period.",
  "requestId": "4f1c2b7e-…",
  "missing": [42]
}
```

Branch on `code`, never on `title` or `detail`: those are for humans and can
change.

With `throwOnError: true`, a failed call throws an `ApiError` carrying the
problem document. `MISSING_IN_PERIOD` throws its own `MissingInPeriodError`,
which adds `missing`:

```ts
import { ApiError, MissingInPeriodError } from "@foot-analytics/sdk";

try {
  await getLocalInstant({ path: { localId: 42 } });
} catch (err) {
  if (err instanceof MissingInPeriodError) {
    console.log("Not in production for:", err.missing);
  } else if (err instanceof ApiError && err.code === "RATE_LIMITED") {
    // wait for the Retry-After header, then retry
  } else {
    throw err;
  }
}
```

| Status | `code`               | Meaning                                                                              |
| ------ | -------------------- | ------------------------------------------------------------------------------------ |
| 400    | `INVALID_REQUEST`    | invalid parameters, or a zone or counter unknown for that local (`issues` lists them) |
| 401    | `UNAUTHENTICATED`    | the API key is missing or invalid                                                    |
| 403    | `ACCESS_DENIED`      | the key doesn't reach this local, or it doesn't exist                                |
| 403    | `MISSING_SCOPE`      | the key isn't enabled for this feature (`scope` names it)                            |
| 404    | `NOT_FOUND`          | no such endpoint                                                                     |
| 404    | `NOT_CONFIGURED`     | the local exists but this feature isn't configured for it yet                        |
| 404    | `MISSING_IN_PERIOD`  | nothing to answer in the requested period (`missing` lists the ids)                  |
| 429    | `RATE_LIMITED`       | too many requests this minute; retry after `Retry-After` seconds                     |
| 429    | `QUOTA_EXCEEDED`     | the monthly quota is used up                                                         |
| 500    | `INTERNAL_ERROR`     | an error on our side                                                                 |
| 503    | `ACCESS_UNAVAILABLE` | the service is temporarily unavailable; retry later                                  |

A local your key doesn't reach answers `403` whether it exists or not.
Include the `requestId` when you contact support about an error.

## Rate limits

Each API key has a per-minute limit and a monthly quota. Every response
carries the current state:

| Header                | Meaning                                     |
| --------------------- | ------------------------------------------- |
| `RateLimit-Limit`     | requests allowed in the current window      |
| `RateLimit-Remaining` | requests left in it                         |
| `RateLimit-Reset`     | seconds until the window resets             |
| `Retry-After`         | on a `429`, seconds to wait before retrying |

On a `429`, wait `Retry-After` seconds before you retry, and back off
further if it happens again.

## Endpoints

All endpoints are `GET`, under `https://api-pre.iknos.bi/summary-pre/api/v2`.

| Function                  | Path                                                    | Returns                                 |
| ------------------------- | ------------------------------------------------------- | --------------------------------------- |
| `getLocalInstant`         | `/realtime/locals/{localId}/instant`                    | the latest occupancy reading of a local |
| `getLocalPrediction`      | `/realtime/locals/{localId}/prediction`                 | the occupancy prediction                |
| `getLocalPredictionSince` | `/realtime/locals/{localId}/prediction-since`           | the prediction since a timestamp        |
| `getLocalWellness`        | `/realtime/locals/{localId}/wellness`                   | wellness readings                       |
| `getLocalTimeZone`        | `/realtime/locals/{localId}/time-zone`                  | the local's IANA time zone              |
| `getLocalLimits`          | `/realtime/locals/{localId}/limits`                     | capacity limits of the local            |
| `listLocalZones`          | `/realtime/locals/{localId}/zones`                      | the local's zones and counters (list)   |
| `getZoneInstant`          | `/realtime/locals/{localId}/zones/{zone}/instant`       | the latest reading of a zone            |
| `getZoneLimits`           | `/realtime/locals/{localId}/zones/{zone}/limits`        | capacity limits of a zone               |
| `getCounterInstant`       | `/realtime/locals/{localId}/counters/{counter}/instant` | the latest reading of a counter         |
| `getCounterLimits`        | `/realtime/locals/{localId}/counters/{counter}/limits`  | capacity limits of a counter            |

The full contract, with every parameter and schema, is the OpenAPI document
this package is generated from: [`openapi/v2.beta.json`](openapi/v2.beta.json).

## Versioning

- The SDK's **major** version is the API's major (`2.x` talks to `/api/v2`).
- Its **minor** and **patch** follow the API contract: a minor adds endpoints,
  fields or error codes; a patch fixes documentation or types. Neither breaks
  existing code.
- **Beta** endpoints ship on the `beta` dist-tag
  (`npm install @foot-analytics/sdk@beta`) and can change shape between
  minors. An endpoint becomes **stable** once its shape is final; from then
  on, breaking changes only come with a new major.
- A **deprecated** endpoint is marked in the types and answers with
  `Deprecation` and `Sunset` headers. It's removed only in the next major.

See [CHANGELOG.md](CHANGELOG.md) for what changed in each release.

## Contributing

The client is generated with [`@hey-api/openapi-ts`](https://heyapi.dev) from
the API's OpenAPI document. Files under `src/generated/` are overwritten on
every release: don't edit them by hand. To change an endpoint or a type, the
change has to land in the API first.

```sh
npm install
npm run generate   # regenerate src/generated/ from openapi/v2.beta.json
npm test
npm run build
```

Bug reports and questions about the SDK are welcome as GitHub issues. For
problems with your account or API key, contact your Foot Analytics
representative.

## License

[MIT](LICENSE). Copyright © 2026 Foot-Analytics.

The license covers this SDK's code. Using the API is subject to your
agreement with Foot Analytics.
