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
  creation) does publish answer **`428 schema required`**; the publisher resends with
  `"schema"` added. A schema from another copy or from the publisher must hash to the
  value in `channel_id`, so it cannot be swapped.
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

**The Worker's API layer is generated from it.** At build time, Swagger Codegen
(SmartBear's official generator) turns the document into `src/generated/` (see "Code",
below): the routing, the security check, body and parameter reading, one interface per
tag, one type per schema, and a gate that lets through only the statuses the document
lists for each operation. The Worker's entry point knows only that generated code, and
nothing reaches a handler except through it. The document is OpenAPI 3.0.3 because
Swagger Codegen's 3.1 support is partial.

Both are static assets, like the dashboard, behind the same Cloudflare Access sign-in.
Swagger UI is a pinned copy of `swagger-ui-dist` served from this host
(`public/docs/swagger-ui/`): the page makes no outside request, and its spec
validator, which would call swagger.io, is off. *Try it out* sends real requests with
your Access cookie, so they cost what the same calls cost from any client; it can't show
an open `/subscribe` stream, since it waits for the response to end.

A unit test (`OpenApiSpecTest`) keeps the document honest: it sends requests through
the generated gateway into the real `Container`, `AccessGate` and handlers and checks
that each answer's status is documented for that operation and its body fits the
documented schema; that the gateway serves exactly the documented routes; that the
name and id patterns accept
exactly what `ChannelIdParser` accepts; that every example fits its schema; and that
the copy of Swagger UI matches the pinned package byte for byte.

### Who may use it: Cloudflare Access

The whole hostname, API and dashboard, sits behind a Cloudflare Access (Zero Trust)
application. Access decides who gets in; **the allow list is in Cloudflare**, not in
this code: the Zero Trust list **"messagebus allow list"** (Zero Trust › Reusable
components › Lists) holds the email addresses that may sign in, with a one-time PIN or
as a Cloudflare account member. Add or remove people there; no deploy is needed.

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

CORS preflights (`OPTIONS`) pass without a token: Access lets them through
(`options_preflight_bypass`) and the Worker answers them with the CORS headers only.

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
| `422` | Invalid name (1–25 chars of `a-z`, `0-9`, `-`; no leading/trailing `-`) or unusable schema |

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
| `428` | No live Worker copy holds the schema: resend with `"schema": { … }` added |
| `409` | The schema sent doesn't match `channel_id` |
| `422` | Invalid `channel_id`, missing `data`, or `data` fails the schema (errors in `details`) |
| `413` | Body over 120,000 bytes |

A publisher only needs a small retry:

```js
async function publish(channelId, schema, data) {
  const send = (body) => fetch(`${base}/publish`, { method: "POST", body: JSON.stringify(body) });
  let res = await send({ channel_id: channelId, data });
  if (res.status === 428) res = await send({ channel_id: channelId, data, schema });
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
  it creates, so it can answer a `428`. For a channel opened by link, paste its schema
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
  A `428` resend is a second one.
- **Subrequests** (Workers Free: 50 per request): a publish makes 1 (the hub), or 2 when
  its copy lacks the schema; a stream makes 1 (its socket), or 2 when its copy lacks the
  schema; a create makes 2. Messages on an open socket are not subrequests, so a stream
  stays open however much arrives.
- **Durable Object requests** (Workers Free: 100,000/day):
  - one per publish, plus one when the serving copy lacks the schema;
  - one per stream (opening the socket), plus one when its copy lacks the schema. Closing
    the socket is free;
  - two per channel created;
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
- **Message size:** a request body is at most 120,000 bytes, schema included.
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
  further people are blocked from signing in, not billed. The application, policy and
  list are 1 of each against account limits of 500 applications, 500 reusable policies
  and 100 lists.
- **Channel creation** is free for anyone signed in: a channel costs nothing until it is
  used.
- **The API reference** (`/docs`) is static assets: serving it costs no Worker request,
  subrequest, CPU or Durable Object request. It adds 9 asset files (`docs/index.html`,
  `docs/openapi.json`, Swagger UI's script, stylesheet, LICENSE and NOTICE,
  `js/api-docs-page.js`, `js/docs-main.js` and `css/docs.css`): 36 in all, against
  Workers Free's 20,000 per version. The largest,
  `swagger-ui-bundle.js`, is 1.8 MB against the 25 MiB per-file limit. Only *Try it
  out* spends quota, exactly as the same call from any client would.
- **The generated API layer** runs inside the same Worker request: it adds no Worker
  request, subrequest or Durable Object request, and its CPU (one route lookup, one
  status check) is negligible next to the 1 ms Access check. Generating it happens only
  at build time, on GitHub's runners or your machine, and costs no Cloudflare quota.

## Code

All code is in `src/`: ES6 classes, one class or interface per file, no `static`, and
every dependency injected through constructors. The coding rules are in
[AGENTS.md](AGENTS.md).

```
public/docs/openapi.json ──(pnpm generate: Swagger Codegen + codegen/templates/)──▶ src/generated/

request ──▶ index.ts ──▶ ApiEntry ──▶ ApiGateway ──▶ Container (ApiImplementation)
            (Worker      (generated)  (generated:    ──▶ ChannelsApi: CreateChannelHandler
             entry)                    route, auth,  ──▶ MessagesApi: MessagesEndpoints
                                       body, status) ──▶ ServiceApi:  LimitsHandler
```

`src/index.ts` knows only the generated code: once per Worker copy it creates
`const api = new ApiEntry<Env>()`, and its `fetch` calls `api.handle(req, env, ctx)`.
The generated `ApiEntry` creates the API library's `Container` (the composition root)
and the generated `ApiGateway`, which does everything the document defines and calls
the `Container` for the rest: Access's check, reading bodies, CORS, and the class that
implements each tag. Nothing reaches a handler any other way (`EntryPointTest`
checks). The `Hub` Durable Object is the internal link between Worker copies, not part
of the public API, so it isn't generated.

**Generated** (`src/generated/`, git-ignored, from `codegen/templates/`):

| File | Class / interface | Purpose |
|---|---|---|
| `api-entry.ts` | `ApiEntry` | The one object an entry point creates: builds the `Container` and the `ApiGateway` |
| `api-gateway.ts` | `ApiGateway` | Every request: CORS preflight, the operation for the route (else 404 after the Access check), security, JSON body, query parameters, the call, documented statuses only (others → logged 500), errors → 500 |
| `api-implementation.ts` | `ApiImplementation` (interface) | What the API library provides: `cors`, `authorize`, `readBody`, and one factory per tag |
| `api-call.ts` | `ApiCall` (interface) | The request and its `ExecutionContext`, passed to every operation |
| `channels-api.ts`, `messages-api.ts`, `service-api.ts` | `ChannelsApi`, `MessagesApi`, `ServiceApi` | One interface per tag, one method per operation |
| `model/*.ts` | one type per schema | `PublishRequest`, `Event`, `ApiError`, … (the generator's camelCase file names) |

**Hand-written** (`src/`):

| File | Class / interface | Purpose |
|---|---|---|
| `index.ts` | `PulsyfluxWorker` (default export) | Worker entry; holds the generated `ApiEntry` and re-exports `Hub` |
| `container.ts` | `Container` | Composition root and the generated `ApiImplementation`: builds the object graph; keeps the per-copy `SchemaRegistry` and `AccessKeys` |
| `app-settings.ts` | `AppSettings` | The fixed settings and limits |
| `app-config.ts` | `AppConfig` (interface) | Fixed settings: hash length, CORS, schema hold, Access key refetch interval, reconnect delay, limits |
| `service-limits.ts` | `ServiceLimits` (interface) | The limits `GET /limits` reports and the service applies |
| `access-gate.ts` | `AccessGate` | Checks the Access token (signature, issuer, audience, expiry) and that it has an email: 401 / 403 otherwise |
| `access-keys.ts` | `AccessKeys` | Access's public keys from the team's certs URL, kept per Worker copy; refetched for an unknown key id at most every 10 s |
| `limits-handler.ts` | `LimitsHandler` | `GET /limits`; implements `ServiceApi` |
| `create-channel-handler.ts` | `CreateChannelHandler` | `POST /channels`: checks name and schema, answers the channel id, then offers its schema reference for 25 s; implements `ChannelsApi` |
| `messages-endpoints.ts` | `MessagesEndpoints` | Implements `MessagesApi`: publish and subscribe, each served by its handler |
| `publish-handler.ts` | `PublishHandler` | `POST /publish`: ensures the schema (from another copy, else 428), validates `data`, sends the event through the hub |
| `subscribe-handler.ts` | `SubscribeHandler` | `GET /subscribe`: starts a `Subscription` |
| `subscription-factory.ts` | `SubscriptionFactory` | Creates a `Subscription` and its `SseStream` per subscriber |
| `subscription.ts` | `Subscription` | Behind one SSE stream: joins the hub over a socket and writes each event; pings while idle; ends if the socket closes |
| `hub.ts` | `Hub` (Durable Object, re-exported by `index.ts`) | A channel's hub: accepts subscribers' hibernatable WebSockets and sends each publish down all of them; asks the creator's callback, then the sockets, for the schema |
| `hub-client.ts` | `HubClient` | Reaches a channel's hub: publish, join over a WebSocket (passes events on, answers schema questions), leave; offers the creator's schema reference and takes in schemas from others (hash-checked) |
| `schema-holders.ts` | `SchemaHolders` | The hub's callbacks into creators' schema caches: asks in turn for the first answer; drops ones that fail |
| `schema-question.ts` | `SchemaQuestion` | One schema question sent to the hub's sockets: the first schema answered, or null when all answered without one or 2 s passed |
| `sse-stream.ts` | `SseStream` | SSE response body: events, comments, retry hint |
| `channel-id.ts` | `ChannelId` | A channel's name and schema hash; formats `<name>-<hash>` |
| `channel-id-parser.ts` | `ChannelIdParser` | Creates and parses channel ids, checks names |
| `schema-hasher.ts` | `SchemaHasher` | Canonical JSON and the SHA-256 schema hash |
| `schema-registry.ts` | `SchemaRegistry` | This copy's schema cache: schemas and `@cfworker/json-schema` validators keyed by hash |
| `json-body-reader.ts` | `JsonBodyReader` | Reads a JSON-object body within the size limit |
| `env.ts` | `Env` (interface) | The Worker's `HUB` binding and Access settings |

### Dashboard (`public/`)

Plain JavaScript ES modules with the same rules: one class per file, no `static`,
dependencies through constructors. `index.html` and `css/dashboard.css` are the page;
`js/main.js` starts it.

| File (`public/js/`) | Class | Purpose |
|---|---|---|
| `dashboard-container.js` | `DashboardContainer` | Composition root: builds every object |
| `dashboard-app.js` | `DashboardApp` | Selected channel, subscribers and limits; connects the views |
| `api-client.js` | `ApiClient` | The service's API; resends a publish with the schema after `428` |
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
| `api-docs-page.js` | `ApiDocsPage` | The API reference at `/docs`: starts Swagger UI on `/docs/openapi.json`, validator off |
| `docs-main.js` | (none) | Starts the API reference page, as `main.js` starts the dashboard |

The API reference lives in `public/docs/`: `openapi.json` (the OpenAPI 3.0.3 document),
`index.html` (its page, styled by `css/docs.css`) and `swagger-ui/`, a byte-for-byte
copy of the pinned `swagger-ui-dist` (Apache 2.0, LICENSE and NOTICE included).
`.gitattributes` keeps Git from changing its line endings.

### Build tooling (`tools/`, `codegen/`)

`pnpm generate` (`tools/generate-api.ts`) runs Swagger Codegen's CLI
(`io.swagger.codegen.v3:swagger-codegen-cli` 3.0.86) with its `typescript-angular`
generator, which lays out the files, and our Handlebars templates in
`codegen/templates/`, which decide what goes in them. It writes to
`node_modules/.cache/swagger-codegen/out` and copies only the files above into
`src/generated/`. `pnpm dev`, `build`, `test` and `deploy` run it first.

| File (`tools/`) | Class / interface | Purpose |
|---|---|---|
| `generate-api.ts` | (none) | `pnpm generate`: the pinned versions and checksums, and the run |
| `api-codegen.ts` | `ApiCodegen` | Runs Swagger Codegen into staging and copies the generated files we keep |
| `codegen-jar.ts` | `CodegenJar` | The CLI jar from Maven Central, pinned by version and SHA-256, cached and re-checked |
| `java-runtime.ts` | `JavaRuntime` | A Java 11+: `JAVA_HOME`, the PATH, or the pinned portable JRE |
| `downloader.ts` | `Downloader` | Downloads a tool and keeps it only if it hashes to the pinned SHA-256 |
| `codegen-settings.ts`, `portable-java.ts` | interfaces | Settings for the above |

Tests live in `test/`: `unit/` (one test class per class in `src/`, the generated
`ApiGateway` and the contracts the `Container` must meet, the dashboard's logic classes
in `unit/dashboard/`, the API reference in `unit/docs/`, the build tooling in
`unit/tools/`), `e2e/` (the channel lifecycle against a running Worker) and
`support/` (`TestSuite`, `FakeApi`, `FakeHubClient`, `FakeHubNamespace`,
`FakeSocket`, `FakeAccess`, `Fixtures`). `FakeAccess` plays Cloudflare Access: it holds
a key pair, serves the public key and signs tokens. `Hub` itself runs only in workerd, so its logic lives in
`SchemaHolders` and `SchemaQuestion`, which are unit tested; the E2E test exercises its
sockets.

Other files: `AGENTS.md` (rules for changing this repository), `CLAUDE.md` (points
Claude to AGENTS.md), `wrangler.jsonc` (Worker config) and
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

Every job installs Java 21 (Temurin, `actions/setup-java`) and generates the API layer
(`pnpm generate`, which downloads the pinned Swagger Codegen jar, about 18 MB, from Maven
Central and checks its SHA-256) before it bundles, tests or deploys.

1. **build**: installs, generates and bundles the Worker (`pnpm build`, a wrangler dry
   run) and finds the Cloudflare account (or uses the `CLOUDFLARE_ACCOUNT_ID` repository
   variable).
2. **unit-tests**: `pnpm test`, every class in `src/` and the generated gateway tested
   with fakes; no network once generated.
3. **e2e**: generates, starts the Worker with `wrangler dev`, with its local Durable Objects, then
   runs `pnpm test:e2e`. The test plays Cloudflare Access itself (`FakeAccess` serves
   its key on `127.0.0.1:8788`; `.dev.vars` points the Worker there), checks that a
   request without a token gets 401 and one without an email 403, then, signed in, it
   creates a channel `e2e-<run id>`, checks that bad data is refused and that a publish with no subscriber reaches nobody, then opens two
   subscribers and checks that one publish reaches both. It uses no Cloudflare account
   and costs nothing. Any error the Worker logs fails the job.
4. **deploy**: first sets up Cloudflare Access: it creates the Zero Trust list
   "messagebus allow list" (empty) and the reusable policy of the same name allowing its
   emails, if they don't exist, and never changes them after that; it then creates or
   updates the self-hosted Access application "messagebus" on `messagebus.gunesis.net`
   with that policy and reads its AUD tag. The master token therefore also needs the account
   permission **Zero Trust: Edit** (API name "Zero Trust Write"), which covers the
   Access organization, applications, policies and lists. A new list
   is empty, so nobody gets in until emails are added to it.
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

## Local development

```sh
pnpm install
pnpm dev
```

Generating the API layer needs **Java 11 or newer**. `pnpm generate` uses `JAVA_HOME`,
then `java` on the PATH. On Windows x64 without one, it downloads a pinned portable
Temurin 21 JRE (about 49 MB, SHA-256 checked) into `node_modules/.cache/temurin-21/`
once and uses that; nothing is installed system-wide. Elsewhere, install Java 11+.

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
| `pnpm generate` | Generates `src/generated/` from `public/docs/openapi.json` with Swagger Codegen |
| `pnpm build` | Generates, then bundles the Worker without deploying (wrangler dry run) into `dist/` |
| `pnpm test` | Generates, then runs the unit tests (`test/unit/`); no network once the tools are cached |
| `pnpm test:e2e` | E2E tests (`test/e2e/`) against a running Worker; needs `E2E_BASE_URL` |

The `.ts` files are not compiled with TypeScript: wrangler bundles them, and Node 26
strips types natively, which is also how the tests run. Generation writes TypeScript;
it compiles nothing.
