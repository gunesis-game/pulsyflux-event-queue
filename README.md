# pulsyflux-event-queue

A small publish/subscribe service on Cloudflare Workers, built on
[Cloudflare Queues](https://developers.cloudflare.com/queues/) alone. Clients create
**channels** at runtime. Each channel is one queue bound to one JSON Schema. Publishers
send data that is validated against that schema, and subscribers receive it as a
[Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events) stream.

Nothing is stored except queue messages: no D1, KV or Durable Object storage, and no build
step. Nothing polls: one small Durable Object per channel, the **Notifier**, acts as a
doorbell that wakes subscribers when something is published.
A dashboard at [`/`](https://messagebus.gunesis.net/) shows the limits and quotas, builds
schemas for new channels, and simulates publishers and subscribers.

**The API is the product.** The dashboard only helps you understand and try it: it is
an ordinary client of the public API and never shapes how the API behaves.

## How it works

```
POST /channels {name, schema}  ──▶ create queue "ch-<channel_id>" + HTTP pull consumer
                                   ──▶ wait until the queue accepts pulls
                                   ◀── 201 {channel_id: "<name>-<schema hash>"}
                                   ──▶ for 25 s: leave a reference to this copy's schema cache with the Notifier

POST /publish {channel_id, data} ──▶ schema not in this copy? ask the Notifier, which asks the references
                                   ──▶ validate data against the schema ──▶ send to the channel's queue
                                   ──▶ ring the channel's Notifier ──▶ sends "ring" down every subscriber's socket

GET /subscribe?channel_id=…      ──▶ open a WebSocket to the channel's Notifier, then wait (the Notifier hibernates)
                                   ◀── SSE stream ◀── on each ring: pull + ack from the channel's queue
```

- **The Notifier is a doorbell, not storage.** One Durable Object per channel, named by
  its `channel_id`. Each Worker run holding an SSE stream opens a WebSocket to it, which
  the Notifier accepts with the
  [WebSocket Hibernation API](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).
  A publish calls `notify()`, which sends `ring` down every socket; each subscriber
  then pulls once. Between publishes the Notifier hibernates: the sockets stay connected
  and no duration is billed. Messages stay in the queue. When a stream ends its socket
  closes and the Notifier forgets it; if the Notifier's end closes, the stream ends and
  `EventSource` reconnects. WebSockets are used only here, between the Worker and the
  Notifier; clients always get SSE.
- **The Notifier also reaches the Worker copies' schema caches**, never holding the
  schemas. A copy that lacks a schema calls `askForSchema()`. The Notifier asks, in order:
  - the channel's creator, which leaves a callback into its cache (`thisIsWhereIAm`) and
    keeps its run open for 25 s after answering 201 (`waitUntil`; the limit is 30 s).
    While that callback is held the Notifier can't hibernate;
  - every subscriber's socket, at once. Each Worker copy answers from its own memory, and
    the first schema wins (2 s at most).

- **channel_id** is `<name>-<schema hash>`: the channel name plus the first 32 hex
  characters of SHA-256 over the schema with its object keys sorted. The channel's queue
  is named `ch-<channel_id>`, so the queue itself records the channel and its schema hash.
- **A channel's queue and its schema belong together.** Every message in a queue complies
  with that queue's schema. A queue can hold only messages, so the schema lives in the
  memory of the Worker copies that have seen it. Cloudflare runs many short-lived copies,
  each with its own memory, so the copy that serves a request may not have it. It then
  asks the channel's Notifier, which asks the schema references above until one answers.
  So a channel created and then published to on another copy works, and so does any
  channel whose subscribers' copies hold the schema. Only when no holder is alive (no such subscriber, and more
  than 25 s since creation) does publish answer **`428 schema required`**; the publisher
  resends with `"schema"` added. A schema from another copy or from the publisher must
  hash to the value in `channel_id`, so it cannot be swapped.
- **Validation** runs at runtime with
  [`@cfworker/json-schema`](https://github.com/cfworker/cfworker/tree/main/packages/json-schema)
  (JSON Schema draft 2020-12). Ajv cannot be used here: it compiles schemas with
  `new Function()`, which Workers forbid.
- **Queues are created and read through the Queues REST API**, since runtime-created
  queues have no Worker bindings. Pulling needs an API token
  ([Pull consumers → Consumer authentication](https://developers.cloudflare.com/queues/configuration/pull-consumers/#2-consumer-authentication)).

## API

The service is served only at **`https://messagebus.gunesis.net`** (in the examples,
`base`). There is no public `*.workers.dev` URL and there are no preview URLs.

### `POST /channels`

```json
{ "name": "orders", "schema": { "type": "object", "required": ["id"], "properties": { "id": { "type": "string" } } } }
```

| Status | Meaning |
|---|---|
| `201 {"channel_id": "orders-3f2a…"}` | Channel and its queue created, and the queue accepts pulls |
| `409` | Name already in use |
| `422` | Invalid name (1–25 chars of `a-z`, `0-9`, `-`; no leading/trailing `-`) or unusable schema |
| `503` | The new queue didn't accept pulls in time; it was deleted, so retry the same request (`Retry-After: 5`) |
| `507` | The account holds `MAX_QUEUES` queues; no more channels can be created |

A new pull consumer takes a moment to go live; until then a pull fails with a 405. So
the Worker answers `201` only once a test pull works: up to 10 tries, 500 ms apart.
Each try is one Queue read. This is the only place the Worker waits and retries, and
it happens once per channel.

### `GET /channels`

Every channel in the account, read from its queue names. Schemas are not included: the
Worker keeps them in memory only.

```json
{ "channels": [{ "channel_id": "orders-3f2a…", "name": "orders", "schema_hash": "3f2a…" }] }
```

### `GET /limits`

How many queues the account holds, and the limits this deploy runs under.

```json
{
  "queues": { "used": 3, "channels": 2, "max": 10000 },
  "limits": {
    "max_queues": 10000, "queue_operations_per_day": 10000, "subrequests_per_stream": 45,
    "max_body_bytes": 120000, "max_message_bytes": 128000, "max_channel_name_length": 25,
    "max_queue_name_length": 63, "message_retention_hours": 24, "schema_draft": "2020-12",
    "heartbeat_interval_ms": 30000, "pull_batch_size": 10, "visibility_timeout_ms": 30000
  }
}
```

Both list the account's queues through the REST API (one call per 500 queues). That is
not a Queue operation, so it doesn't count against the daily quota.

### `POST /publish`

```json
{ "channel_id": "orders-3f2a…", "data": { "id": "A-1001" } }
```

| Status | Meaning |
|---|---|
| `202 {"queued": true, "id": "<event id>"}` | Valid and queued |
| `428` | No live Worker copy holds the schema: resend with `"schema": { … }` added |
| `409` | The schema sent doesn't match `channel_id` |
| `422` | Invalid `channel_id`, missing `data`, or `data` fails the schema (errors in `details`) |
| `404` | No such channel |
| `413` | Body over 120,000 bytes (queue messages are capped at 128 KB) |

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

An SSE stream of the channel's events. Each event's `data` is the JSON message
`{"id", "channel_id", "time", "data"}`, and its SSE `id` is the event id.

Comments on the stream: `: connected`; `: ping` every 30 seconds while idle (a
heartbeat, no Queue operation); `: empty` when a ring's pull found nothing because
another subscriber took the message.

```js
const events = new EventSource(`${base}/subscribe?channel_id=${channelId}`);
events.onmessage = (e) => console.log(JSON.parse(e.data));
```

## Dashboard

Open [`https://messagebus.gunesis.net/`](https://messagebus.gunesis.net/). The page is
served from `public/` as Workers assets, before the Worker runs, and uses only the API
above, like any other client. It shows the API as it is; nothing in the API exists for
the dashboard's sake.

- **Limits and quotas.** Queues in the account against `MAX_QUEUES`; Queue operations
  today against the daily quota; what one message costs with the subscribers you're running;
  the stream budget, message size and name limits; and the delivery settings.
  The operations figure is an **estimate of what this browser caused** (a publish is 1
  write, a delivered event a read and a delete, an empty pull a read). The account's
  real total is in the Cloudflare dashboard.
- **Channels.** Lists every channel. **+ New** opens the schema maker: start from a
  template, add fields (text, number, integer, yes/no, one-of, list, object, nested
  as deep as needed), mark them required or optional, and set lengths, ranges, formats,
  patterns and allowed values. The JSON Schema, example data and the resulting
  `channel_id` update as you type; **Edit as JSON** takes any draft 2020-12 schema.
- **Publish.** Valid and invalid example data made from the schema, a request size gauge
  against the 120,000-byte limit, and bursts of random messages. The result shows the
  service's answer, including the validation errors of a `422`.
- **Subscribers.** Up to 8 simulated subscribers on the selected channel, each its own
  SSE stream with its subrequest budget and reconnects. The live map shows each message
  entering the queue and leaving on the line of the one subscriber that got it.
- **Schemas stay in your browser.** The dashboard remembers in `localStorage` the schema
  of each channel it creates, so it can answer a `428`. For a channel created elsewhere,
  paste its schema once; it is checked against the channel's hash.

Idle subscribers cost no Queue operations: they wait for the Notifier. Each publish
wakes every subscriber and each pulls once, so a message costs 1 write, 1 pull per
subscriber and 1 ack. The dashboard loads the limits when it opens and after you create
a channel; it doesn't poll.

## Behaviour and limits

- **Each message goes to one subscriber of the channel**: whoever pulls it first. A queue
  is a work queue, not a broadcast.
- **Nothing is lost when a client drops.** A pulled message is acknowledged only after it
  was written to the stream; otherwise it returns to the queue after 30 seconds.
- **Busy streams end periodically and reconnect.** Every pull, ack and Notifier call is a
  subrequest (Workers Free: 50 per request). A stream counts 3 for its queue lookup,
  opening its Notifier socket and a possible schema lookup, then 2 per delivered batch. After
  `MAX_SUBREQUESTS` it closes and `EventSource` reconnects within a second. An idle
  stream uses none and stays open. On Workers Paid (10,000 per request), raise it.
- **Queue operations** (Workers Free: 10,000/day; Paid: 1M/month included): each message
  costs a write, a read and a delete. Every subscriber is woken and pulls, and **a pull
  costs a read even when it finds nothing**, so with N subscribers a message costs about
  N + 2 operations. Waiting costs nothing.
- **Creating a channel** costs one Queue read per readiness check, usually one or two,
  and 2 Durable Object requests (leaving and removing the schema reference). Holding the
  reference for 25 s uses no Worker CPU; it keeps the Notifier from hibernating for 25 s,
  ≈ 3.2 GB-s at 128 MB.
- **Durable Object requests** (Workers Free: 100,000/day):
  - one per publish (the ring), plus one when the serving copy lacks the schema;
  - one per stream (opening the socket), plus one when its copy lacks the schema. Closing
    the socket is free;
  - two per channel created;
  - each subscriber's answer to a schema question counts as 1/20 of a request (incoming
    WebSocket messages are billed 20:1); `ring` and the questions themselves are free
    (outgoing messages).
- **Durable Object duration** (Workers Free: 13,000 GB-s/day, billed as 128 MB while the
  Notifier is awake and can't hibernate): a waiting Notifier hibernates and costs
  nothing, however many sockets are open and however long. A publish wakes it for well
  under a second; a created channel keeps it awake 25 s (≈ 3.2 GB-s). So 1,000 publishes
  and 100 channels created a day come to roughly 0.1 GB-s × 1,000 + 3.2 GB-s × 100 ≈
  420 GB-s, about 3%. Before the sockets, one channel subscribed all day used ≈ 11,000.
  Over a free limit, Durable Object calls fail rather than bill.
- **A missed ring delays delivery until the next one.** A message whose subscriber
  dropped before acking returns to the queue after 30 seconds and is delivered on the
  next publish or when a subscriber (re)connects, not on its own.
- **Queue count:** channel creation refuses at `MAX_QUEUES` (default 10,000, the
  per-account limit, shared with any other queues in the account).
- **Free-plan retention:** unread messages expire after 24 hours.
- **Channel creation is public**; anyone with the URL can create channels until
  `MAX_QUEUES` is reached.

## Code

All code is in `src/`: ES6 classes, one class or interface per file, no `static`, and
every dependency injected through constructors. The coding rules are in
[AGENTS.md](AGENTS.md).

`src/index.ts` creates the composition root once per Worker copy:
`const container = new Container(config)`. The Worker entry,
`PulsyfluxWorker extends WorkerEntrypoint`, calls `container.router(env).handle(req, ctx)`.

| File | Class / interface | Purpose |
|---|---|---|
| `index.ts` | `PulsyfluxWorker` (default export) | Worker entry; holds the `Container` and all settings (`AppConfig`) |
| `container.ts` | `Container` | Composition root: builds the object graph; keeps per-copy state (`SchemaRegistry`, `ChannelDirectory`) |
| `app-config.ts` | `AppConfig` (interface) | Fixed settings: API base, queue prefix, hash, name and size limits, CORS, subscription tuning |
| `router.ts` | `Router` | Routes to the handlers; CORS; unexpected errors → 500 |
| `list-channels-handler.ts` | `ListChannelsHandler` | `GET /channels`: the account's channels, from queue names |
| `limits-handler.ts` | `LimitsHandler` | `GET /limits`: queue usage and the deploy's limits |
| `service-limits.ts` | `ServiceLimits` (interface) | The limits `GET /limits` reports |
| `create-channel-handler.ts` | `CreateChannelHandler` | `POST /channels`: checks name, schema and queue limit; creates the queue and pull consumer and waits until it accepts pulls; then offers its schema reference for 25 s |
| `publish-handler.ts` | `PublishHandler` | `POST /publish`: ensures the schema (from another copy, else 428), validates `data`, sends the event, rings the Notifier |
| `subscribe-handler.ts` | `SubscribeHandler` | `GET /subscribe`: finds the channel's queue and starts a `Subscription` |
| `subscription-factory.ts` | `SubscriptionFactory` | Creates a `Subscription` and its `SseStream` per subscriber |
| `subscription.ts` | `Subscription` | Behind one SSE stream: listens to the Notifier over a socket, and on each ring pulls → writes → acks, within the subrequest budget; ends if the socket closes |
| `subscription-settings.ts` | `SubscriptionSettings` (interface) | Batch size, visibility timeout, heartbeat, reconnect delay, subrequest budget |
| `doorbell.ts` | `Doorbell` | Wakes a waiting `Subscription`; keeps a ring that comes while it's busy |
| `notifier.ts` | `Notifier` (Durable Object, re-exported by `index.ts`) | A channel's doorbell: accepts subscribers' hibernatable WebSockets and rings them on publish; asks the creator's callback, then the sockets, for the schema |
| `schema-question.ts` | `SchemaQuestion` | One schema question sent to the Notifier's sockets: the first schema answered, or null when all answered without one or 2 s passed |
| `listener-list.ts` | `ListenerList` | The Notifier's callbacks into creators' schema caches: asks in turn for the first answer; drops ones that fail |
| `channel-notifier.ts` | `ChannelNotifier` | Reaches a channel's Notifier: listen over a WebSocket (answers rings and schema questions), leave, ring; offers the creator's schema reference and takes in schemas from others (hash-checked) |
| `sse-stream.ts` | `SseStream` | SSE response body: events, comments, retry hint |
| `channel-id.ts` | `ChannelId` | A channel's name and schema hash; formats `<name>-<hash>` and its queue name |
| `channel-id-parser.ts` | `ChannelIdParser` | Creates and parses channel ids, recognises channel queues, checks names |
| `channel-directory.ts` | `ChannelDirectory` | Channel id → queue id cache; name-in-use checks |
| `schema-hasher.ts` | `SchemaHasher` | Canonical JSON and the SHA-256 schema hash |
| `schema-registry.ts` | `SchemaRegistry` | This copy's schema cache: schemas and `@cfworker/json-schema` validators keyed by hash |
| `json-body-reader.ts` | `JsonBodyReader` | Reads a JSON-object body within the size limit |
| `queue-client.ts` | `QueueClient` | Queues REST API: list, create, add pull consumer, check it is live, delete, send, pull, ack |
| `queue-api-error.ts` | `QueueApiError` | A failed Queues API call, with its HTTP status |
| `queue-info.ts` | `QueueInfo` (interface) | A queue as the API lists it |
| `pulled-message.ts` | `PulledMessage` (interface) | A pulled message and its lease id |
| `env.ts` | `Env` (interface) | The Worker's `NOTIFIER` binding, vars and secrets |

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
| `simulated-subscriber.js` | `SimulatedSubscriber` | One subscriber: state, events received, subrequest budget |
| `subscriber-factory.js` | `SubscriberFactory` | Creates a subscriber and its `SseReader` |
| `ops-meter.js` | `OpsMeter` | Estimates this browser's Queue operations, per UTC day and current pace |
| `schema-store.js` | `SchemaStore` | Channel schemas in `localStorage` |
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
| `bus-map-view.js` | `BusMapView` | Live map of messages through the queue |
| `event-log-view.js` | `EventLogView` | Received events |
| `json-highlighter.js` | `JsonHighlighter` | Coloured JSON as text nodes |
| `toaster.js` | `Toaster` | Short notices |
| `dom.js` | `Dom` | Builds DOM and SVG nodes; text only as text |

Tests live in `test/`: `unit/` (one test class per class in `src/`, and the
dashboard's logic classes in `unit/dashboard/`), `e2e/` (the
channel lifecycle against real queues) and `support/` (`TestSuite`, `FakeQueueClient`,
`FakeChannelNotifier`, `FakeNotifierNamespace`, `FakeSocket`, `Fixtures`). `Notifier`
itself runs only in workerd, so its logic lives in `ListenerList` and `SchemaQuestion`,
which are unit tested; the E2E test exercises its sockets.

Other files: `AGENTS.md` (rules for changing this repository), `CLAUDE.md` (points
Claude to AGENTS.md), `wrangler.jsonc` (Worker config and limits) and
`.github/workflows/deploy.yml` (deploys the Worker and sets its token).

## Configuration

| Name | Kind | Set by | Purpose |
|---|---|---|---|
| `ACCOUNT_ID` | var | workflow (`--var`) | Account for Queues API calls |
| `QUEUES_API_TOKEN` | secret | workflow | Queues Read + Write: create queues and consumers, send, pull, ack |
| `MAX_QUEUES` | var | `wrangler.jsonc` | Queue count at which channel creation stops |
| `NOTIFIER` | Durable Object binding | `wrangler.jsonc` | One `Notifier` per channel (SQLite-backed class, migration `v1`) |
| `MAX_SUBREQUESTS` | var | `wrangler.jsonc` | Pulls, acks and Notifier calls per stream before it reconnects |
| `QUEUE_OPERATIONS_PER_DAY` | var | `wrangler.jsonc` | Daily Queue operation quota, shown by `GET /limits` and the dashboard |

## Deployment

Every push to `main` (or a manual run) runs `.github/workflows/deploy.yml` as four jobs.
Each starts only if the one before it passed, so nothing deploys unless all tests pass.
A push that changes only Markdown files runs nothing.

```
build ──▶ unit-tests ──▶ e2e ──▶ deploy
```

1. **build**: installs, bundles the Worker (`pnpm build`, a wrangler dry run) and finds
   the Cloudflare account (or uses the `CLOUDFLARE_ACCOUNT_ID` repository variable).
2. **unit-tests**: `pnpm test`, every class in `src/` tested with fakes; no network.
3. **e2e**: starts the Worker with `wrangler dev` against the real Queues API, then runs
   `pnpm test:e2e`. It creates a throwaway channel `e2e-<run id>`, checks that a duplicate
   name and bad data are refused, publishes an event, receives it over SSE, and deletes
   the channel's queue. A handful of Queue operations per run.
4. **deploy**: deploys the Worker with `ACCOUNT_ID` and stores `CLOUDFLARE_QUEUES_TOKEN` as
   its `QUEUES_API_TOKEN` secret. The deploy also applies `wrangler.jsonc`: it attaches
   the Custom Domain `messagebus.gunesis.net` (creating its DNS record and certificate in
   the `gunesis.net` zone) and turns off the `*.workers.dev` and preview URLs. The master
   token therefore also needs Workers Routes and DNS edit access on the `gunesis.net` zone.

GitHub Actions secrets:

| Secret | Used for |
|---|---|
| `CLOUDFLARE_MASTER_TOKEN` | Deploying only; never stored in the Worker |
| `CLOUDFLARE_QUEUES_TOKEN` | Account token `pulsyflux-event-queue (Queues pull)`, with Queues Read and Queues Write on this account only. To rotate it: Cloudflare dashboard → Manage Account → Account API Tokens → Roll, then update this secret and re-run the workflow. |

Add the `CLOUDFLARE_ACCOUNT_ID` repository variable only if the master token can see more
than one account.

## Local development

```sh
pnpm install
pnpm dev
```

Then open `http://localhost:8787/` for the dashboard. Validation runs locally, but
channels, publishing and subscribing call the real Queues API. To use them against your account, pass the account and a token:

```sh
pnpm wrangler dev --var ACCOUNT_ID:<account id> --var QUEUES_API_TOKEN:<token>
```

| Command | What it does |
|---|---|
| `pnpm build` | Bundles the Worker without deploying (wrangler dry run) into `dist/` |
| `pnpm test` | Unit tests (`test/unit/`); no network |
| `pnpm test:e2e` | E2E tests (`test/e2e/`) against a running Worker; needs `E2E_BASE_URL`, `ACCOUNT_ID` and `QUEUES_API_TOKEN`, and creates and deletes a real queue |

The `.ts` files are not compiled with TypeScript: wrangler bundles them, and Node 26
strips types natively, which is also how the tests run.
