# pulsyflux-event-queue

A small publish/subscribe service on Cloudflare Workers, built on
[Cloudflare Queues](https://developers.cloudflare.com/queues/) alone. Clients create
**channels** at runtime. Each channel is one queue bound to one JSON Schema. Publishers
send data that is validated against that schema, and subscribers receive it as a
[Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events) stream.

Nothing is stored except queue messages: no Durable Objects, D1 or KV, and no build step.

## How it works

```
POST /channels {name, schema}  ──▶ create queue "ch-<channel_id>" + HTTP pull consumer
                                   ◀── 201 {channel_id: "<name>-<schema hash>"}

POST /publish {channel_id, data} ──▶ validate data against the schema ──▶ send to the channel's queue

GET /subscribe?channel_id=…      ◀── SSE stream ◀── pull + ack from the channel's queue
```

- **channel_id** is `<name>-<schema hash>`: the channel name plus the first 32 hex
  characters of SHA-256 over the schema with its object keys sorted. The channel's queue
  is named `ch-<channel_id>`, so the queue itself records the channel and its schema hash.
- **The schema lives in memory.** A queue can hold only messages, so the schema is kept in
  the Worker's memory when the channel is created and when it is first published with.
  Cloudflare runs many short-lived copies of a Worker, each with its own memory, so a
  copy may not have it. Then publish answers **`428 schema required`**, and the
  publisher resends the same request with `"schema"` added. The schema must hash to the
  value in `channel_id`, so it cannot be swapped.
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
| `201 {"channel_id": "orders-3f2a…"}` | Channel and its queue created |
| `409` | Name already in use |
| `422` | Invalid name (1–25 chars of `a-z`, `0-9`, `-`; no leading/trailing `-`) or unusable schema |
| `507` | The account holds `MAX_QUEUES` queues; no more channels can be created |

### `POST /publish`

```json
{ "channel_id": "orders-3f2a…", "data": { "id": "A-1001" } }
```

| Status | Meaning |
|---|---|
| `202 {"queued": true, "id": "<event id>"}` | Valid and queued |
| `428` | This Worker copy doesn't have the schema: resend with `"schema": { … }` added |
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

```js
const events = new EventSource(`${base}/subscribe?channel_id=${channelId}`);
events.onmessage = (e) => console.log(JSON.parse(e.data));
```

## Behaviour and limits

- **Each message goes to one subscriber of the channel**: whoever pulls it first. A queue
  is a work queue, not a broadcast.
- **Nothing is lost when a client drops.** A pulled message is acknowledged only after it
  was written to the stream; otherwise it returns to the queue after 30 seconds.
- **Streams end periodically and reconnect.** Every pull and ack is a subrequest
  (Workers Free: 50 per request). After `MAX_SUBREQUESTS` the stream closes and
  `EventSource` reconnects within a second. On Workers Paid (10,000 per request), raise it.
- **Queue operations** (Workers Free: 10,000/day; Paid: 1M/month included): each message
  costs a write, a read and a delete. **A pull costs a read even when the queue is empty**,
  and an idle subscriber pulls every 2 seconds, which is about 43,000 operations a day.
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
| `app-config.ts` | `AppConfig` (interface) | Fixed settings: API base, queue prefix, hash and name lengths, body limit, CORS, subscription tuning |
| `router.ts` | `Router` | Routes to the handlers; CORS; unexpected errors → 500 |
| `create-channel-handler.ts` | `CreateChannelHandler` | `POST /channels`: checks name, schema and queue limit; creates the queue and pull consumer |
| `publish-handler.ts` | `PublishHandler` | `POST /publish`: ensures the schema (428 flow), validates `data`, sends the event |
| `subscribe-handler.ts` | `SubscribeHandler` | `GET /subscribe`: finds the channel's queue and starts a `Subscription` |
| `subscription-factory.ts` | `SubscriptionFactory` | Creates a `Subscription` and its `SseStream` per subscriber |
| `subscription.ts` | `Subscription` | The pull → write → ack loop behind one SSE stream, within the subrequest budget |
| `subscription-settings.ts` | `SubscriptionSettings` (interface) | Batch size, visibility timeout, idle wait, reconnect delay, subrequest budget |
| `sse-stream.ts` | `SseStream` | SSE response body: events, comments, retry hint |
| `channel-id.ts` | `ChannelId` | A channel's name and schema hash; formats `<name>-<hash>` and its queue name |
| `channel-id-parser.ts` | `ChannelIdParser` | Creates and parses channel ids, recognises channel queues, checks names |
| `channel-directory.ts` | `ChannelDirectory` | Channel id → queue id cache; name-in-use checks |
| `schema-hasher.ts` | `SchemaHasher` | Canonical JSON and the SHA-256 schema hash |
| `schema-registry.ts` | `SchemaRegistry` | In-memory `@cfworker/json-schema` validators keyed by hash |
| `json-body-reader.ts` | `JsonBodyReader` | Reads a JSON-object body within the size limit |
| `queue-client.ts` | `QueueClient` | Queues REST API: list, create, add pull consumer, delete, send, pull, ack |
| `queue-api-error.ts` | `QueueApiError` | A failed Queues API call, with its HTTP status |
| `queue-info.ts` | `QueueInfo` (interface) | A queue as the API lists it |
| `pulled-message.ts` | `PulledMessage` (interface) | A pulled message and its lease id |
| `env.ts` | `Env` (interface) | The Worker's vars and secrets |

Tests live in `test/`: `unit/` (one test class per class in `src/`), `e2e/` (the
channel lifecycle against real queues) and `support/` (`TestSuite`, `FakeQueueClient`,
`Fixtures`).

Other files: `AGENTS.md` (rules for changing this repository), `CLAUDE.md` (points
Claude to AGENTS.md), `wrangler.jsonc` (Worker config and limits) and
`.github/workflows/deploy.yml` (deploys the Worker and sets its token).

## Configuration

| Name | Kind | Set by | Purpose |
|---|---|---|---|
| `ACCOUNT_ID` | var | workflow (`--var`) | Account for Queues API calls |
| `QUEUES_API_TOKEN` | secret | workflow | Queues Read + Write: create queues and consumers, send, pull, ack |
| `MAX_QUEUES` | var | `wrangler.jsonc` | Queue count at which channel creation stops |
| `MAX_SUBREQUESTS` | var | `wrangler.jsonc` | Pulls + acks per stream before it reconnects |

## Deployment

Every push to `main` (or a manual run) runs `.github/workflows/deploy.yml` as four jobs.
Each starts only if the one before it passed, so nothing deploys unless all tests pass.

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

Validation runs locally, but channels, publishing and subscribing call the real Queues
API. To use them against your account, pass the account and a token:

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
