# pulsyflux-event-queue

A small publish/subscribe service on Cloudflare Workers. Clients create **channels** at
runtime: a channel is a name bound to one JSON Schema. Publishers send data that is
validated against that schema, and **every subscriber connected at the time** receives
it as a [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events)
stream.

Nothing is stored: no queues, no D1, KV or Durable Object storage. The only build step
generates the API layer from its OpenAPI document.
Nothing polls. One small Durable Object per channel, the channel's **hub**, passes each
publish straight on to the channel's subscribers and keeps nothing.
A dashboard at [`/`](https://messagebus.gunesis.net/) shows the limits and quotas, builds
schemas for new channels, and simulates publishers and subscribers. The API reference,
an OpenAPI 3.0.3 document shown with Swagger UI, is at
[`/docs`](https://messagebus.gunesis.net/docs/).

**The API is the product.** The dashboard only helps you understand and try it: it is
an ordinary client of the public API and never shapes how the API behaves.

## How it works

```
POST /channels {name, schema}  ──▶ check name and schema, keep the schema in this Worker copy's memory
                                   ◀── 201 {channel_id: "<name>-<schema hash>"}
                                   ──▶ for 25 s: leave a reference to this copy's schema cache with the hub

POST /publish {channel_id, data} ──▶ schema not in this copy? ask the hub, which asks the references
                                   ──▶ validate data against the schema
                                   ──▶ hub.publish() ──▶ the event goes down every subscriber's socket
                                   ◀── 200 {id, delivered: <subscribers reached>}

GET /subscribe?channel_id=…      ──▶ open a WebSocket to the channel's hub (the hub hibernates while idle)
                                   ◀── SSE stream ◀── each event the hub sends
```

- **The hub passes messages on and keeps nothing.** One Durable Object per channel,
  named by its `channel_id`; it comes to life on first use. Worker copies can't reach
  each other directly, so the hub is where a publish on one copy meets the subscribers
  held by every other copy. Each Worker run holding an SSE stream opens a WebSocket to
  the hub, which accepts it with the
  [WebSocket Hibernation API](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).
  A publish calls `publish()`, which sends the event down every socket and forgets it.
  Between publishes the hub hibernates: the sockets stay connected and no duration is
  billed. When a stream ends its socket closes and the hub forgets it; if the hub's end
  closes, the stream ends and `EventSource` reconnects. WebSockets are used only here,
  between the Worker and the hub; clients always get SSE.
- **The hub also reaches the Worker copies' schema caches**, never holding the schemas.
  A copy that lacks a schema calls `askForSchema()`. The hub asks, in order:
  - the channel's creator, which leaves a callback into its cache (`thisIsWhereIAm`) and
    keeps its run open for 25 s after answering 201 (`waitUntil`; the limit is 30 s).
    While that callback is held the hub can't hibernate;
  - every subscriber's socket, at once. Each Worker copy answers from its own memory, and
    the first schema wins (2 s at most). A subscriber's copy that lacks the schema asks
    for it when it joins, so it can answer.

- **channel_id** is `<name>-<schema hash>`: the channel name plus the first 32 hex
  characters of SHA-256 over the schema with its object keys sorted. The same name and
  schema always give the same channel.
- **A channel and its schema belong together.** Every message published to a channel
  complies with its schema. Nothing is stored, so the schema lives in the memory of the
  Worker copies that have seen it. Cloudflare runs many short-lived copies, each with its
  own memory, so the copy that serves a request may not have it. It then asks the
  channel's hub, which asks the schema references above until one answers. So a channel
  created and then published to on another copy works, and so does any channel with a
  subscriber. Only when no holder is alive (no subscriber, and more than 25 s since
  creation) does publish answer **`428 schema required`**; the publisher creates the
  channel again with `POST /channels` and publishes again. A publish never carries the
  schema: its body is `channel_id` and `data` only. A schema from another copy must
  hash to the value in `channel_id`, so it cannot be swapped.
- **Validation** runs at runtime with
  [`@cfworker/json-schema`](https://github.com/cfworker/cfworker/tree/main/packages/json-schema)
  (JSON Schema draft 2020-12). Ajv cannot be used here: it compiles schemas with
  `new Function()`, which Workers forbid.

## API

The service is served only at **`https://messagebus.gunesis.net`** (in the examples,
`base`). There is no public `*.workers.dev` URL and there are no preview URLs.

### API reference: `/docs`

The API's single definition is an **OpenAPI 3.0.3** document,
[`public/docs/openapi.json`](public/docs/openapi.json): every endpoint, request and
response body, status code, the channel name and id patterns, the SSE `Event`, and how
to sign in. [`/docs/`](https://messagebus.gunesis.net/docs/) shows it with Swagger UI,
and [`/docs/openapi.json`](https://messagebus.gunesis.net/docs/openapi.json) serves it
raw for code generators and other tools.

**API first: the Worker's API layer is generated from it.** At build time,
[hono-takibi](https://hono-takibi.dev/) turns the document into TypeScript for
[`@hono/zod-openapi`](https://hono.dev/examples/zod-openapi) (see "Code", below): a Zod
schema for every component, and for every operation a route with its request schemas
and every documented response, plus the app that serves them. What the document says
is enforced before and after the service's own code runs:

- **Requests** are validated against the operation's schemas and patterns: a body that
  isn't JSON or breaks its schema, or a missing or invalid parameter, is `400` with
  `error` saying what is wrong (the messages come from the document); a body not sent
  as `application/json` is `415`; a body over 120,000 bytes is `413`.
- **Security** is the document's `security`: the Access token is checked before
  anything reads the request.
- **Responses** must be documented: the type check (`tsc`) refuses a handler that
  answers a status or body its operation doesn't document, and at run time every answer
  is checked against the document; one that breaks it is logged and becomes a `500`.

The Worker's entry point knows only the generated app, and nothing reaches the
service's code except through it.

Both are static assets, like the dashboard, and public: reading them needs no sign-in
(see "Who may use it").
Swagger UI is a pinned copy of `swagger-ui-dist` served from this host
(`public/docs/swagger-ui/`): the page makes no outside request, and its spec
validator, which would call swagger.io, is off. *Try it out* sends real requests with
your Access cookie, so sign in first (open the dashboard at `/`); they cost what the same calls cost from any client, so they cost what the same calls cost from any client; it can't show
an open `/subscribe` stream, since it waits for the response to end.

A unit test (`OpenApiSpecTest`) keeps the document honest: it sends requests through
the generated app into the real `Container`, `AccessGate` and handlers and checks
that each answer's status is documented for that operation and its body fits the
documented schema; that the app serves exactly the documented routes; that the id
pattern accepts exactly what `ChannelIdParser` parses; that every example fits its
schema; and that the copy of Swagger UI matches the pinned package byte for byte.

### Who may use it: Cloudflare Access

The whole hostname, API and dashboard, sits behind a Cloudflare Access (Zero Trust)
application. Access decides who gets in; **that is decided in Cloudflare**, not in
this code: the reusable Access policy **"messagebus allow list"** (Zero Trust › Access ›
Policies) allows anyone who signs in with the account's Google identity provider
(Login Method = Google). As the workflow creates it, that lets in any Google account; the
operator turns it into the allow list: the permitted emails as Include rules and Google
as a Require rule (see
[Operator manual: sign-in in Cloudflare](#operator-manual-sign-in-in-cloudflare)). No
deploy is needed to change it.

Every API request must then carry Access's token, `Cf-Access-Jwt-Assertion`, which
Access adds itself to the requests it lets through. The Worker checks it again: the
RS256 signature against Access's public keys, the issuer (the team domain), the
audience (this application's AUD tag) and its expiry, and that it names an **email
address**. It keeps no list of its own.

| Status | Meaning |
|---|---|
| `401` | No valid Access token for this application |
| `403` | A valid token without an email address, e.g. a service token |
| `500 {"error": "access is not configured"}` | The Worker was deployed without its Access settings; every request is refused |

**The API reference at `/docs` is public**: anyone may read it without signing in. The
workflow keeps a second Access application on `messagebus.gunesis.net/docs` whose one
policy, "messagebus public docs", bypasses Access for everyone; being more specific
than the host's application, it takes precedence for `/docs` and everything under it.
Only the reference's static files live there. Everything else, the dashboard and every
API path, still needs a sign-in.

There is no CORS: the API is used from this host (the dashboard, `/docs`) or from
scripts, which CORS doesn't apply to. Access answers `OPTIONS` itself, like any
request without a sign-in.

A browser signs in once and Access's cookie does the rest, so the dashboard and
`EventSource` work unchanged. A script signs in with
[`cloudflared access login https://messagebus.gunesis.net`](https://developers.cloudflare.com/cloudflare-one/tutorials/cli/)
and sends the token it gets in the `cf-access-token` header.

### `POST /channels`

```json
{ "name": "orders", "schema": { "type": "object", "required": ["id"], "properties": { "id": { "type": "string" } } } }
```

| Status | Meaning |
|---|---|
| `201 {"channel_id": "orders-3f2a…"}` | The channel's id. Nothing is created or stored; creating the same channel again gives the same id |
| `400` | The body doesn't match: invalid name (1–25 chars of `a-z`, `0-9`, `-`; no leading/trailing `-`), `schema` not an object, or not JSON |
| `415` | Not sent as `Content-Type: application/json` |
| `422` | The schema can't be loaded as JSON Schema draft 2020-12 |

Two channels may share a name if their schemas differ: the id tells them apart.

### `GET /limits`

The limits the service runs under.

```json
{
  "limits": {
    "hub_requests_per_day": 100000, "max_body_bytes": 120000, "max_channel_name_length": 25,
    "schema_draft": "2020-12", "heartbeat_interval_ms": 30000
  }
}
```

### `POST /publish`

```json
{ "channel_id": "orders-3f2a…", "data": { "id": "A-1001" } }
```

| Status | Meaning |
|---|---|
| `200 {"id": "<event id>", "delivered": 2}` | Valid, and sent to the `delivered` subscribers connected now (0 if none) |
| `428` | No live Worker copy holds the schema: create the channel again with `POST /channels`, then publish again |
| `422` | `data` fails the schema (errors in `details`) |
| `400` | The body doesn't match: invalid `channel_id`, missing `data`, any other property (such as `schema`), or not JSON |
| `415` | Not sent as `Content-Type: application/json` |
| `413` | Body over 120,000 bytes |

Every request body is a JSON object sent as `Content-Type: application/json`, and
every error answer is `{"error": "…"}`.

A publisher only needs a small retry. A `428` means no subscriber is connected, so
that publish reaches no one (`delivered: 0`):

```js
const post = (path, body) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function publish(name, schema, channelId, data) {
  let res = await post("/publish", { channel_id: channelId, data });
  if (res.status === 428) {
    await post("/channels", { name, schema });
    res = await post("/publish", { channel_id: channelId, data });
  }
  return res;
}
```

### `GET /subscribe?channel_id=…`

An SSE stream of the channel's events, from the moment it is connected. Each event's
`data` is the JSON message `{"id", "channel_id", "time", "data"}`, and its SSE `id` is
the event id.

Comments on the stream: `: connected` once the stream has joined the channel's hub
(every publish after it reaches this stream); `: ping` every 30 seconds while idle, a
heartbeat that costs nothing.

A missing or invalid `channel_id` is `400`.

```js
const events = new EventSource(`${base}/subscribe?channel_id=${channelId}`);
events.onmessage = (e) => console.log(JSON.parse(e.data));
```

## Dashboard

Open [`https://messagebus.gunesis.net/`](https://messagebus.gunesis.net/). The page is
served from `public/` as Workers assets, before the Worker runs, and uses only the API
above, like any other client. It shows the API as it is; nothing in the API exists for
the dashboard's sake.

- **Limits and quotas.** Hub requests today against the daily quota; what one message
  costs with the subscribers you're running; message size and name limits; and the
  delivery settings. The request figure is an **estimate of what this browser caused**
  (a publish is 1 request, each stream opened 1 more). The account's real total is in
  the Cloudflare dashboard.
- **Channels.** The service keeps no list of channels, so the dashboard lists the ones
  this browser created or opened by link (`/#<channel_id>`), in `localStorage`.
  **+ New** opens the schema maker: start from a template, add fields (text, number,
  integer, yes/no, one-of, list, object, nested as deep as needed), mark them required
  or optional, and set lengths, ranges, formats, patterns and allowed values. The JSON
  Schema, example data and the resulting `channel_id` update as you type; **Edit as
  JSON** takes any draft 2020-12 schema.
- **Publish.** Valid and invalid example data made from the schema, a request size gauge
  against the 120,000-byte limit, and bursts of random messages. The result shows the
  service's answer: how many subscribers a message reached, or the validation errors of
  a `422`.
- **Subscribers.** Up to 8 simulated subscribers on the selected channel, each its own
  SSE stream. The live map shows each message entering the hub and leaving on the line
  of every subscriber that got it.
- **Schemas stay in your browser.** The dashboard remembers the schema of each channel
  it creates, so it can create the channel again after a `428`. For a channel opened by link, paste its schema
  once; it is checked against the channel's hash.

Idle subscribers cost nothing. The dashboard loads the limits once when it opens; it
doesn't poll. Its header links to the API reference at `/docs`.

## Behaviour and limits

- **Every subscriber gets every message** published while it is connected. It is a
  broadcast, not a work queue.
- **Nothing is kept.** A message published while nobody is subscribed reaches no one
  (`delivered: 0`), and a subscriber that is away, or reconnecting, misses what is
  published meanwhile. There is no replay.
- **Order:** each subscriber gets a channel's messages in the order the hub received
  them; the hub handles one call at a time.
- **Worker requests** (Workers Free: 100,000/day): one per create, publish and subscribe.
  After a `428`, creating the channel again and publishing again are two more.
- **Subrequests** (Workers Free: 50 per request): a publish makes 1 (the hub), or 2 when
  its copy lacks the schema; a stream makes 1 (its socket), or 2 when its copy lacks the
  schema; a create makes 2. Messages on an open socket are not subrequests, so a stream
  stays open however much arrives.
- **Durable Object requests** (Workers Free: 100,000/day):
  - one per publish, plus one when the serving copy lacks the schema;
  - one per stream (opening the socket), plus one when its copy lacks the schema. Closing
    the socket is free;
  - two per channel created;
  - after a `428` (rare: no subscriber, and no creation in the last 25 s): the failed
    publish's 1, creating the channel again 2, and the publish again 1 or 2, so 4 or 5;
  - each subscriber's answer to a schema question counts as 1/20 of a request (incoming
    WebSocket messages are billed 20:1); events and questions sent down the sockets are
    free (outgoing messages).

  So 1,000 publishes, 100 streams opened and 100 channels created a day come to about
  1,000 + 100 + 200 = 1,300 requests (≈ 1.3%), and a message costs 1 request however
  many subscribers it reaches.
- **Durable Object duration** (Workers Free: 13,000 GB-s/day, billed as 128 MB while the
  hub is awake and can't hibernate): a waiting hub hibernates and costs nothing, however
  many sockets are open and however long. A publish wakes it for well under a second; a
  created channel keeps it awake 25 s (≈ 3.2 GB-s). So 1,000 publishes and 100 channels
  created a day come to at most about 0.1 GB-s × 1,000 + 3.2 GB-s × 100 ≈ 420 GB-s,
  about 3%. Over a free limit, Durable Object calls fail rather than bill.
- **Worker CPU** (Workers Free: 10 ms per request): each event a stream writes costs its
  Worker run a little CPU (parsing the hub's message and writing it out). Should a very
  busy stream run out, it ends and `EventSource` reconnects within a second; events
  published in that gap are missed.
- **Message size:** a request body is at most 120,000 bytes: a create's schema, or a
  publish's data, with the rest of the body.
- **Only signed-in people** reach the API (see "Who may use it"). Requests Access turns
  away never reach the Worker and cost no Worker or Durable Object request.
- **Access token check** (each API request): one RS256 signature check with Web Crypto,
  about 1 ms of CPU. Measured on 2026-12-09: a warm publish averaged 1.65 ms of CPU
  (p50 1.4 ms, p99 5 ms) against 0.84 ms per request before Access; the first request
  on a new Worker copy, which also loads the keys and the schema, took 6 ms. Access's public keys are fetched once per Worker copy (1
  subrequest, to the team's `/cdn-cgi/access/certs`), and again only for a key id it
  hasn't seen, at most once every 10 s per copy; Access rotates keys every 6 weeks.
- **Cloudflare Access** is part of Zero Trust, already set up on the account. It adds no
  bill: a person uses one seat when they first sign in, and when all seats are taken
  further people are blocked from signing in, not billed. The public `/docs` uses no
  seat: its Bypass policy signs no one in. In all: 2 applications (the host and
  `/docs`), 2 reusable policies and 1 list, against account limits of 500
  applications, 500 reusable policies and 100 lists.
- **Channel creation** is free for anyone signed in: a channel costs nothing until it is
  used.
- **The API reference** (`/docs`) is static assets and public: serving it costs no
  Worker request, subrequest, CPU or Durable Object request, signed in or not. Static
  asset requests are free and unlimited. The one thing a visitor without a sign-in can
  make cost is a request under `/docs/` for a file that doesn't exist: that reaches
  the Worker, which answers `404` before any check, for 1 Worker request, no
  subrequest and no Durable Object request. It adds 9 asset files (`docs/index.html`,
  `docs/openapi.json`, Swagger UI's script, stylesheet, LICENSE and NOTICE,
  `docs/api-docs-page.js`, `docs/docs-main.js` and `docs/docs.css`): 36 in all, against
  Workers Free's 20,000 per version. The largest,
  `swagger-ui-bundle.js`, is 1.8 MB against the 25 MiB per-file limit. Only *Try it
  out* spends quota, exactly as the same call from any client would.
- **The generated API layer** runs inside the same Worker request: it adds no Worker
  request, subrequest or Durable Object request. Its CPU per request (routing, request
  validation with Zod, the response check) measured 0.02 ms for `GET /limits` and
  0.035 ms for `POST /channels` (Node 26, 2026-12-09); Zod runs without its JIT on
  Workers, which forbid `new Function`, so allow a few times that: still far under
  the 1 ms Access check and the 10 ms limit. It makes the Worker bundle 1,030 KiB
  (175 KiB gzipped) against Workers Free's 3 MiB compressed limit. A request the
  document refuses (`400`, `413`, `415`) is answered before any Durable Object
  request. Generating it happens only at build time, on GitHub's runners or your
  machine, and costs no Cloudflare quota.

## Code

All code is in `src/`: ES6 classes, one class or interface per file, no `static`, and
every dependency injected through constructors. The coding rules are in
[AGENTS.md](AGENTS.md).

```
public/docs/openapi.json ──(pnpm generate: hono-takibi)──▶ src/api/routes.ts, index.ts, handlers/index.ts

request ──▶ index.ts ──▶ src/api/index.ts ──▶ handlers/<operation>.ts ──▶ services.<operation>(env).handle(c)
            (Worker      (generated app)      (its generated route, on       (the API library: Container
             entry)                            OperationRouter's router:      and the operation's handler)
                                               security, body limit,
                                               validation, response check)
```

`src/index.ts` knows only the generated app: its `fetch` hands every request to
`src/api/index.ts`. That app mounts one router per handler file in
`src/api/handlers/`. Each handler file serves its generated route on the router the
`Container` builds for it (`OperationRouter`: the document's security, the body limit,
`@hono/zod-openapi`'s request validation, the response check) and hands the validated
request to the operation's handler class. Nothing reaches a handler any other way
(`EntryPointTest` checks). The `Hub` Durable Object is the internal link between
Worker copies, not part of the public API, so it isn't generated.

**Generated** (git-ignored, rewritten by every `pnpm generate`):

| File | Purpose |
|---|---|
| `src/api/routes.ts` | A Zod schema per component and a `createRoute` per operation: request schemas, every documented response with its schema |
| `src/api/index.ts` | The app (`OpenAPIHono`): mounts the handler files' routers |
| `src/api/handlers/index.ts` | Re-exports the handler files |

**The API layer's handler files** (`src/api/handlers/`, ours, in hono-takibi's shape;
it writes a stub for a new operation and keeps these):

| File | Serves |
|---|---|
| `channels.ts` | `createChannel` → `CreateChannelHandler` |
| `limits.ts` | `getLimits` → `LimitsHandler` |
| `publish.ts` | `publish` → `PublishHandler` |
| `subscribe.ts` | `subscribe` → `SubscribeHandler` |

**The API library** (`src/`):

| File | Class / interface | Purpose |
|---|---|---|
| `index.ts` | `PulsyfluxWorker` (default export) | Worker entry; hands every request to the generated app and re-exports `Hub` |
| `services.ts` | `services` (the one `Container`) | The Worker copy's `Container`, used only by the handler files |
| `container.ts` | `Container` | Composition root: builds the object graph and each operation's router and handler; keeps the per-copy `SchemaRegistry` and Access's keys |
| `operation-router.ts` | `OperationRouter` | The router a generated route is served on: response check, the document's security, body limit, validation errors as `400`, errors as the documented answers |
| `response-contract.ts` | `ResponseContract` | Checks an answer's status, media type and JSON body against its route |
| `security-schemes.ts` | `SecuritySchemes` (interface) | Applies an operation's security requirement |
| `access-schemes.ts` | `AccessSchemes` | The document's schemes `accessCookie` and `accessToken`: both an Access token, checked by `AccessGate`; throws for an unknown scheme |
| `api-document.ts` | `ApiDocument` (interface) | The parts of `openapi.json` read at run time (security requirements) |
| `api-env.ts` | `ApiEnv` (interface) | The routers' Hono environment: the Worker's bindings |
| `operation-context.ts` | `OperationContext` (type) | A handler's typed context for its generated route |
| `app-settings.ts` | `AppSettings` | The fixed settings and limits |
| `app-config.ts` | `AppConfig` (interface) | Fixed settings: hash length, security schemes, schema hold, Access key refetch interval, reconnect delay, limits |
| `service-limits.ts` | `ServiceLimits` (interface) | The limits `GET /limits` reports and the service applies |
| `access-gate.ts` | `AccessGate` | Checks the Access token (signature, issuer, audience, expiry) and that it has an email: 401 / 403 otherwise |
| `access-keys.ts` | `AccessKeys` | Access's public keys from the team's certs URL, kept per Worker copy; refetched for an unknown key id at most every 10 s |
| `limits-handler.ts` | `LimitsHandler` | `getLimits` |
| `create-channel-handler.ts` | `CreateChannelHandler` | `createChannel`: loads the schema, answers the channel id, then offers its schema reference for 25 s |
| `publish-handler.ts` | `PublishHandler` | `publish`: finds the schema (in memory, else from another copy, else 428), validates `data`, sends the event through the hub |
| `subscribe-handler.ts` | `SubscribeHandler` | `subscribe`: starts a `Subscription` |
| `subscription-factory.ts` | `SubscriptionFactory` | Creates a `Subscription` and its `SseStream` per subscriber |
| `subscription.ts` | `Subscription` | Behind one SSE stream: joins the hub over a socket and writes each event; pings while idle; ends if the socket closes |
| `hub.ts` | `Hub` (Durable Object, re-exported by `index.ts`) | A channel's hub: accepts subscribers' hibernatable WebSockets and sends each publish down all of them; asks the creator's callback, then the sockets, for the schema |
| `hub-client.ts` | `HubClient` | Reaches a channel's hub: publish, join over a WebSocket (passes events on, answers schema questions), leave; offers the creator's schema reference and takes in schemas from others (hash-checked) |
| `schema-holders.ts` | `SchemaHolders` | The hub's callbacks into creators' schema caches: asks in turn for the first answer; drops ones that fail |
| `schema-question.ts` | `SchemaQuestion` | One schema question sent to the hub's sockets: the first schema answered, or null when all answered without one or 2 s passed |
| `sse-stream.ts` | `SseStream` | SSE response body: events, comments, retry hint |
| `channel-id.ts` | `ChannelId` | A channel's name and schema hash; formats `<name>-<hash>` |
| `channel-id-parser.ts` | `ChannelIdParser` | Creates channel ids and splits one into name and hash |
| `schema-hasher.ts` | `SchemaHasher` | Canonical JSON and the SHA-256 schema hash |
| `schema-registry.ts` | `SchemaRegistry` | This copy's schema cache: schemas and `@cfworker/json-schema` validators keyed by hash |
| `env.ts` | `Env` (interface) | The Worker's `HUB` binding and Access settings |

### Dashboard (`public/`)

Plain JavaScript ES modules with the same rules: one class per file, no `static`,
dependencies through constructors. `index.html` and `css/dashboard.css` are the page;
`js/main.js` starts it.

| File (`public/js/`) | Class | Purpose |
|---|---|---|
| `dashboard-container.js` | `DashboardContainer` | Composition root: builds every object |
| `dashboard-app.js` | `DashboardApp` | Selected channel, subscribers and limits; connects the views |
| `api-client.js` | `ApiClient` | The service's API; after a publish's `428` creates the channel again and publishes again |
| `sse-reader.js` | `SseReader` | SSE over `fetch` (sees comments too); reconnects |
| `simulated-subscriber.js` | `SimulatedSubscriber` | One subscriber: state, events received, streams opened |
| `subscriber-factory.js` | `SubscriberFactory` | Creates a subscriber and its `SseReader` |
| `request-meter.js` | `RequestMeter` | Estimates this browser's hub requests, per UTC day and current pace |
| `channel-store.js` | `ChannelStore` | This browser's channels and their schemas, in `localStorage` |
| `schema-hasher.js` | `SchemaHasher` | The Worker's schema hash, in the browser |
| `schema-field.js` | `SchemaField` | A schema maker field; writes its JSON Schema |
| `schema-field-factory.js` | `SchemaFieldFactory` | Creates and retypes fields |
| `schema-importer.js` | `SchemaImporter` | JSON Schema → fields, for templates and hand-edited schemas |
| `schema-templates.js` | `SchemaTemplates` | Order, chat message, sensor reading, blank |
| `sample-generator.js` | `SampleGenerator` | Valid and invalid example data from a schema |
| `schema-maker-view.js` | `SchemaMakerView` | The "New channel" dialog |
| `limits-view.js` | `LimitsView` | Limits and quotas strip |
| `channels-view.js` | `ChannelsView` | Channel list |
| `publisher-view.js` | `PublisherView` | Publish panel: editor, samples, size gauge, bursts |
| `subscribers-view.js` | `SubscribersView` | Subscriber lanes |
| `bus-map-view.js` | `BusMapView` | Live map of messages through the hub |
| `event-log-view.js` | `EventLogView` | Received events |
| `json-highlighter.js` | `JsonHighlighter` | Coloured JSON as text nodes |
| `toaster.js` | `Toaster` | Short notices |
| `dom.js` | `Dom` | Builds DOM and SVG nodes; text only as text |
The API reference lives in `public/docs/`, all of it, since that path is public:
`openapi.json` (the OpenAPI 3.0.3 document), `index.html` (its page, styled by
`docs.css`), `api-docs-page.js` (`ApiDocsPage`: starts Swagger UI on
`/docs/openapi.json`, validator off), `docs-main.js` (starts the page, as `main.js`
starts the dashboard) and `swagger-ui/`, a byte-for-byte
copy of the pinned `swagger-ui-dist` (Apache 2.0, LICENSE and NOTICE included).
`.gitattributes` keeps Git from changing its line endings.

### Build tooling (`tools/`)

`pnpm generate` (`tools/generate-api.ts`) removes the three generated files and runs
hono-takibi with `hono-takibi.config.ts`, all from `node_modules`: TypeScript only, no
Java, nothing downloaded. `pnpm dev`, `build`, `test` and `deploy` run it first.
`pnpm typecheck` writes the Workers runtime types (`wrangler types`, git-ignored
`worker-configuration.d.ts`) and runs `tsc` on `src/` (`tsconfig.json`), which emits
nothing.

| File (`tools/`) | Class | Purpose |
|---|---|---|
| `generate-api.ts` | (none) | `pnpm generate`: the paths, and the run |
| `api-generator.ts` | `ApiGenerator` | Removes the files it owns, then runs hono-takibi |

Tests live in `test/`: `unit/` (one test class per class in `src/`, handlers behind
their generated routes, the dashboard's logic classes in `unit/dashboard/`, the API
reference in `unit/docs/`, the build tooling in `unit/tools/`), `e2e/` (the channel
lifecycle against a running Worker) and `support/` (`TestSuite`, `Fixtures`,
`FakeHubClient`, `FakeHubNamespace`, `FakeSocket`, `FakeAccess`, `FakeSecurity`, and
`register-imports.ts`, which lets Node load the generated code's extensionless imports).
`FakeAccess` plays Cloudflare Access: it holds a key pair, serves the public key and
signs tokens. `Hub` itself runs only in workerd, so its logic lives in `SchemaHolders`
and `SchemaQuestion`, which are unit tested; the E2E test exercises its sockets.

Other files: `AGENTS.md` (rules for changing this repository), `CLAUDE.md` (points
Claude to AGENTS.md), `wrangler.jsonc` (Worker config), `hono-takibi.config.ts`
(the generator's config), `tsconfig.json` (the type check) and
`.github/workflows/deploy.yml` (tests and deploys the Worker).

## Configuration

| Name | Kind | Set by | Purpose |
|---|---|---|---|
| `HUB` | Durable Object binding | `wrangler.jsonc` | One `Hub` per channel (SQLite-backed class; migration `v2` renamed it from `Notifier`) |
| `ACCESS_TEAM_DOMAIN` | var | deploy workflow | `https://<team>.cloudflareaccess.com`: the tokens' issuer and where their keys are |
| `ACCESS_AUD` | var | deploy workflow | The Access application's audience tag |

The two vars are not secret, and there are no secrets: the Worker reads only Access's
public keys and stores nothing. Without both vars it refuses every request. The limits
are fixed in `src/app-settings.ts`.

## Deployment

Every push to `main` (or a manual run) runs `.github/workflows/deploy.yml` as four jobs.
Each starts only if the one before it passed, so nothing deploys unless all tests pass.
A push that changes only Markdown files runs nothing.

```
build ──▶ unit-tests ──▶ e2e ──▶ deploy
```

Every job generates the API layer (`pnpm generate`) before it bundles, tests or deploys.

1. **build**: installs, generates, type-checks and bundles the Worker (`pnpm build`:
   `tsc`, then a wrangler dry run) and finds the Cloudflare account (or uses the `CLOUDFLARE_ACCOUNT_ID` repository
   variable).
2. **unit-tests**: `pnpm test`, every class in `src/` and the generated app tested
   with fakes; no network.
3. **e2e**: generates, starts the Worker with `wrangler dev`, with its local Durable Objects, then
   runs `pnpm test:e2e`. The test plays Cloudflare Access itself (`FakeAccess` serves
   its key on `127.0.0.1:8788`; `.dev.vars` points the Worker there), checks that a
   request without a token gets 401 and one without an email 403, then, signed in, it
   creates a channel `e2e-<run id>`, checks that a request breaking the document is
   refused (400, 415), that bad data is refused and that a publish with no subscriber reaches nobody, then opens two
   subscribers and checks that one publish reaches both. It uses no Cloudflare account
   and costs nothing. Any error the Worker logs fails the job.
4. **deploy**: first sets up Cloudflare Access: it creates the reusable policy
   "messagebus allow list", allowing sign-in with the account's Google identity provider
   (Login Method = Google), if it doesn't exist, and never changes it after that; it
   fails if the account has no Google identity provider, which is set up in Cloudflare
   (Zero Trust › Settings › Authentication). It then creates or
   updates the self-hosted Access application "messagebus" on `messagebus.gunesis.net`
   with that policy (Access answers `OPTIONS` itself: there is no preflight bypass, since
   the Worker has no CORS) and reads its AUD tag. The master token therefore also needs the account
   permission **Zero Trust: Edit** (API name "Zero Trust Write"), which covers the
   Access organization, identity providers, applications and policies.
   Then it deploys the Worker with `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`. The deploy also applies `wrangler.jsonc`: it attaches
   the Custom Domain `messagebus.gunesis.net` (creating its DNS record and certificate in
   the `gunesis.net` zone) and turns off the `*.workers.dev` and preview URLs. The master
   token therefore also needs Workers Routes and DNS edit access on the `gunesis.net` zone.

GitHub Actions secrets:

| Secret | Used for |
|---|---|
| `CLOUDFLARE_MASTER_TOKEN` | Deploying only; never stored in the Worker |

Add the `CLOUDFLARE_ACCOUNT_ID` repository variable only if the master token can see more
than one account.

### Operator manual: sign-in in Cloudflare

The deploy workflow stops at creating the "messagebus allow list" policy once (Login
Method = Google) and keeping the two Access applications. These steps are left to the
operator, in the Cloudflare dashboard (Zero Trust); none of them needs a deploy.

**1. Add the Google identity provider (once, before the first deploy).** The deploy
fails without one.

1. In Google Cloud Console, create an OAuth client of type **Web application** and add
   the redirect URI `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`
   (`<team>` is the Zero Trust team name; Zero Trust › Settings › Custom Pages shows the
   team domain).
2. In Zero Trust › Settings › Authentication › Login methods, choose **Add new** ›
   **Google**, paste the client ID and secret, turn on **PKCE**, save, then **Test**.

**2. Choose who may sign in: the allow list.** The policy the workflow creates lets in
**any Google account**. Google's OAuth "Testing" mode and its test-user list do **not**
narrow that: Google exempts apps that ask only for `openid`, `email` and `profile`, which
is all Access asks for, so any Google account still signs in
([Google: Manage App Audience](https://support.google.com/cloud/answer/15549945)).
The allow list therefore lives in the Access policy:

1. Zero Trust › Access › Policies › **messagebus allow list** › Edit.
2. Move *Login Methods: Google* from **Include** to **Require**.
3. Put each address that may sign in in **Include** as *Emails* (or *Emails ending
   in* for a whole domain), and save.

Include rules are OR: matching any one is enough. Require rules are AND: every one must
match. So the addresses go in Include and Google in Require: one of those addresses,
signed in through Google. Never list several emails under Require (nobody can match
them all) or leave *Login Methods: Google* in Include (it lets in any Google account).
Changing the policy doesn't affect sessions already open: see step 3.

To add or remove someone later, edit the Include emails the same way.

**3. Remove someone who is already signed in.** Taking an address out of the policy
stops new sign-ins only; an existing Access session lasts until it expires (24 h). To
end it now: Zero Trust › My Team › Users › the user › **Revoke session**, or, for
everyone, Access › Applications › messagebus › **Revoke existing tokens**.

**4. Check who signed in.** Zero Trust › Logs › Access lists each sign-in with its
email, login method and whether it was allowed.

## Local development

```sh
pnpm install
pnpm dev
```

`wrangler dev` runs the hubs as local Durable Objects. There is no Access locally, so
the Worker needs a `.dev.vars` (git-ignored) pointing it at a stand-in:

```sh
printf 'ACCESS_TEAM_DOMAIN=http://127.0.0.1:8788\nACCESS_AUD=e2e\n' > .dev.vars
```

`pnpm test:e2e` starts that stand-in and signs its own requests. The dashboard at
`http://localhost:8787/` and the API reference at `http://localhost:8787/docs/` load,
but their API calls get 401 locally: a browser can't add the token header. Try them on
`messagebus.gunesis.net`.

| Command | What it does |
|---|---|
| `pnpm generate` | Generates the API layer in `src/api/` from `public/docs/openapi.json` with hono-takibi |
| `pnpm typecheck` | Type-checks `src/` with `tsc` against the Workers runtime types; emits nothing |
| `pnpm build` | Generates, type-checks, then bundles the Worker without deploying (wrangler dry run) into `dist/` |
| `pnpm test` | Generates, then runs the unit tests (`test/unit/`); no network |
| `pnpm test:e2e` | E2E tests (`test/e2e/`) against a running Worker; needs `E2E_BASE_URL` |

The `.ts` files are type-checked, never compiled: wrangler bundles them, and Node 26
strips types natively, which is also how the tests run.
