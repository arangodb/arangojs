# Connections and authentication (arangojs 10.x)

All options below are fields of `ConfigOptions` in
`node_modules/arangojs/configuration.d.ts`. Per-request options such as
`timeout`, `maxRetries` and `retryOnConflict` can also be set there as
connection defaults.

## Basic connection

```ts
import { Database } from "arangojs";

const db = new Database({
  url: "http://127.0.0.1:8529", // default
  databaseName: "shop", // default "_system"
  auth: { username: "root", password: process.env.ARANGODB_PASSWORD ?? "" },
});

// The constructor sends nothing. Check the connection explicitly:
const info = await db.version();
console.log(`Connected to ArangoDB ${info.version}`);
```

`db.database("other")` returns a `Database` for another database that shares
the same connection and credentials. `db.close()` closes idle connections;
call it when a script is done.

## Authentication

| You have | Use |
| --- | --- |
| Username and password | `auth: { username, password }`, or `db.useBasicAuth(username, password)` later |
| An existing JWT | `auth: { token }`, or `db.useBearerAuth(token)` |
| Username and password, but want a JWT | `await db.login(username, password)` |
| An ArangoDB access token (arangojs 10.2.0+) | `db.useAccessToken(token)` |

```ts
import { Database } from "arangojs";

const db = new Database({ url: "http://127.0.0.1:8529" });

// Requests a JWT from /_open/auth and switches this instance to it.
const jwt = await db.login("root", process.env.ARANGODB_PASSWORD ?? "");

// login() does not renew the token. Before it expires, call
// db.renewAuthToken() or login() again.
```

Never hard-code credentials. Read them from environment variables or a
secret store.

## TLS

An `https://` URL works with no extra options when the server certificate is
signed by a public CA.

For a private CA or a self-signed certificate in Node.js, either set the
environment variable when starting the process:

```sh
NODE_EXTRA_CA_CERTS=./ca.pem node app.js
```

or pass the CA in `agentOptions`. This needs the optional peer dependency
`undici` (`npm install undici`). TLS options go inside `connect`; Undici
ignores them at the top level:

```ts
import { readFileSync } from "node:fs";
import { Database } from "arangojs";

const db = new Database({
  url: "https://db.example.internal:8529",
  auth: { username: "root", password: process.env.ARANGODB_PASSWORD ?? "" },
  agentOptions: {
    connect: { ca: [readFileSync("./ca.pem")] },
  },
});
```

`connect: { rejectUnauthorized: false }` turns off certificate checks. Use it
only against a throwaway test server. In browsers, the browser must trust the
certificate; `agentOptions` has no effect there.

## HTTP/2

HTTP/2 also goes through Undici:

```ts
import { Database } from "arangojs";

const db = new Database({
  url: "https://db.example.internal:8529",
  agentOptions: { allowH2: true },
});
```

## Clusters

List every coordinator and pick a strategy:

```ts
import { Database } from "arangojs";

const db = new Database({
  url: [
    "http://coordinator1:8529",
    "http://coordinator2:8529",
    "http://coordinator3:8529",
  ],
  loadBalancingStrategy: "ROUND_ROBIN", // or "NONE" (default), "ONE_RANDOM"
});

// Optional: add coordinators the cluster knows about.
await db.acquireHostList();
```

`poolSize` (default 3, or 3 × the number of URLs with `ROUND_ROBIN`) limits
parallel requests. Cursor batches always go to the coordinator that created
the cursor; arangojs handles this.

## Timeouts and retries

| Option | Meaning | Default |
| --- | --- | --- |
| `timeout` | Abort a request after this many milliseconds | none |
| `maxRetries` | Retries when the connection cannot be opened; `false` disables | `0` (once per known server) |
| `retryOnConflict` | Retries on a write-write conflict (1200) | `0` |

arangojs does not retry requests whose outcome is unknown, because the write
might have happened. Do not wrap writes in your own retry loop without
checking whether they are safe to repeat.

## Unix sockets

Needs `undici`. Supported URL forms include `unix:///tmp/arangodb.sock` and
`http+unix:///tmp/arangodb.sock` (`https+unix://` for TLS).

## Browsers

Import from `arangojs` with a bundler. The server must allow the page's
origin (CORS, `--http.trusted-origin`). Do not ship credentials in browser
code that end users can read; use a token with limited rights.

## Look up more

`node_modules/arangojs/configuration.d.ts` (`ConfigOptions`) and
`node_modules/arangojs/connection.d.ts` (`CommonRequestOptions`).
