---
name: arangojs-usage
description: >-
  Write JavaScript or TypeScript application code that uses arangojs, the
  official ArangoDB driver (npm package arangojs, version 10.x), in Node.js or
  the browser, against ArangoDB 3.12 or 4.0. Use when code must connect to
  ArangoDB (single server, cluster, TLS, HTTP/2), authenticate with a password
  or token, create or open databases and collections, read or write documents
  and edges, import data, run AQL queries with the aql template tag, iterate
  cursors, create named graphs and run traversals, use stream transactions, or
  handle ArangoDB errors. Not for maintaining the arangojs repository, and not
  for Foxx services or arangosh scripts.
license: Apache-2.0
compatibility: >-
  Projects using arangojs 10.x (npm) on Node.js 20 or later or in a browser,
  with ArangoDB 3.12 or 4.0. Not for arangojs 9.x or older.
metadata:
  package: arangojs
  library_version: "main"
  server: ArangoDB 3.12 and 4.0
---

# arangojs usage

This skill covers arangojs 10.x. When this guide and your memory disagree,
the installed `.d.ts` files decide (see [Verify the API](#verify-the-api)).

## Check the installed version first

Before writing code, compare two versions:

- **Installed:** the `version` field of `node_modules/arangojs/package.json`.
  If arangojs is not installed yet, install the version the user names
  (`npm install arangojs@<version>`) or the latest (`npm install arangojs`).
- **This copy of the skill:** `metadata.library_version` above. A release
  number means this copy came from that npm release. `main` means it was
  copied from the GitHub repository (for example with `npx skills add`) and
  describes the latest 10.x.

Then:

| Situation | What to do |
| --- | --- |
| This file is inside `node_modules/arangojs/skills/` | It matches the installed version. Use it as is. |
| `node_modules/arangojs/skills/arangojs-usage/SKILL.md` exists, but this is another copy | Read the copy in `node_modules` instead. It matches the installed version. |
| Installed 10.x is older than this copy | Use this skill, but skip any API listed in [references/server-versions.md](references/server-versions.md#apis-added-during-10x) as newer than the installed version. Check any API you are unsure of in the installed `.d.ts` files. |
| Installed 9.x or older | Stop using this skill. Its APIs and module names do not apply. Work from the installed `.d.ts` files and `node_modules/arangojs/MIGRATING.md`, and tell the user that upgrading to 10.x would let you use this guide. |

Node.js 20 or later is required. The package works with ES modules and
CommonJS and in browsers.

## Imports

```ts
import { Database, aql } from "arangojs"; // the main entry exports only these
import { literal, join } from "arangojs/aql";
import { CollectionType } from "arangojs/collections";
import { isArangoError, isNetworkError } from "arangojs/errors";
import type { Document } from "arangojs/documents";
```

CommonJS: `const { Database, aql } = require("arangojs");`. Module names are
plural in 10.x (`arangojs/collections`, `arangojs/databases`,
`arangojs/errors`). The singular 9.x names (`arangojs/collection`) do not
exist.

## Quick start

Runs on a fresh server: the query needs no collection. Top-level `await`
needs an ES module (`"type": "module"` or a `.mjs` file).

```ts
import { Database, aql } from "arangojs";

const db = new Database({
  url: process.env.ARANGODB_URL ?? "http://127.0.0.1:8529",
  databaseName: "_system",
  auth: {
    username: process.env.ARANGODB_USER ?? "root",
    password: process.env.ARANGODB_PASSWORD ?? "",
  },
});

const n = 3;
const cursor = await db.query<{ n: number; square: number }>(aql`
  FOR i IN 1..${n}
  RETURN { n: i, square: i * i }
`);
for await (const row of cursor) {
  console.log(row);
}
db.close();
```

## Rules that prevent most mistakes

1. `new Database(config)` makes no request, so it cannot fail on a wrong URL
   or password. The first real call does. Create one `Database` per
   process and reuse it: it holds the connection pool. Use
   `db.database(name)` for another database on the same connection
   (`db.useDatabase` does not exist).
2. Handles are not existence checks. `db.collection(name)`,
   `db.database(name)` and `db.graph(name)` only build a handle. Call
   `await handle.exists()` to check, and `db.createCollection(name)`,
   `db.createEdgeCollection(name)`, `db.createDatabase(name)` or
   `db.createGraph(name, edgeDefinitions)` to create. Creating something that
   exists throws `ArangoError` with `errorNum` 1207 (duplicate name).
3. Write AQL with the `aql` template tag. Interpolated values become bind
   parameters, and an interpolated collection handle becomes a collection
   bind parameter. Never build AQL by string concatenation. For trusted
   fragments only, use `literal` and `join` from `arangojs/aql`. Never put
   `${value}` inside quotes in the query: AQL does not replace bind
   parameters inside strings, so `"${value}-x"` stores the parameter's name.
   Write `CONCAT(${value}, "-x")`, or build the string in JavaScript and
   interpolate it whole.
4. `db.query()` returns a `Cursor` that can be consumed once: `for await`,
   `await cursor.all()`, `await cursor.next()`, `map` or `forEach`. Do not
   call `all()` on very large results; iterate instead. In a cluster,
   arangojs keeps fetching batches from the coordinator that created the
   cursor.
5. `col.save(data)` returns `{ _id, _key, _rev }`, not the document. Pass
   `{ returnNew: true }` and read `result.new` to get the stored document.
   `col.update` merges, `col.replace` replaces the whole document.
6. `col.document(key)` throws `ArangoError` 1202 when the document is
   missing. Use `col.document(key, { graceful: true })` to get `null`
   instead, or `col.documentExists(key)` for a boolean.
7. `saveAll`, `updateAll`, `replaceAll` and `removeAll` do not throw for a
   single failed document. Each result item is either metadata or
   `{ error: true, errorNum, errorMessage }`, in input order. Check every
   item.
8. Check errors with `isArangoError(err)` and `err.errorNum`, never by
   message text: 1202 document not found, 1203 collection or view not found,
   1207 duplicate name, 1210 unique constraint violated (duplicate `_key`),
   1200 write conflict, 1228 database not found. `err.code` is the HTTP
   status. Connection problems are `NetworkError` (`isNetworkError(err)`),
   with the cause in `err.cause`.
9. Type documents with generics: `db.collection<User>("users")`,
   ``db.query<User>(aql`...`)``. System fields are `_key`, `_id`, `_rev`, and
   `_from`/`_to` on edges. Leave `_key` out to let the server generate it.
10. Authentication: `auth: { username, password }` for basic auth;
    `auth: { token }` or `db.useBearerAuth(token)` for an existing JWT;
    `await db.login(username, password)` fetches a JWT and switches the
    instance to it (it does not renew it); `db.useAccessToken(token)` (10.2.0+)
    for an ArangoDB access token. Read credentials from the environment.
11. A private CA needs `NODE_EXTRA_CA_CERTS=ca.pem`, or `agentOptions` with
    the TLS options inside `connect` (`{ connect: { ca } }`) plus
    `npm install undici`. HTTP/2 is `agentOptions: { allowH2: true }`, also
    with Undici. `agentOptions` does nothing in browsers. Do not set
    `rejectUnauthorized: false` outside throwaway tests.
12. Clusters: put every coordinator in `url: [...]` and set
    `loadBalancingStrategy: "ROUND_ROBIN"`. Set `numberOfShards`,
    `replicationFactor`, `writeConcern` and `shardKeys` in `createCollection`.
13. Stream transactions: prefer
    `db.withTransactionAsync(collections, async (stepAsync) => ...)` (10.6.0 and
    later). With `trx.step()`, wrap exactly one arangojs call per step; a
    second `await` inside a `step` callback runs outside the transaction.
    `db.executeTransaction` (JavaScript transactions) is removed in
    ArangoDB 4.0.
14. Methods marked `@deprecated` in the `.d.ts` files, including all Foxx
    service methods, `route`, `executeTransaction` and AQL user function
    methods, fail on ArangoDB 4.0. Do not use them in new code.
15. For the cheapest or shortest route by an edge attribute (cost, distance,
    time), use AQL `SHORTEST_PATH` with `OPTIONS { weightAttribute: "km" }`.
    Do not list every path and sort by total, or load all edges into
    JavaScript. Example in
    [references/graphs-and-transactions.md](references/graphs-and-transactions.md).

## Common tasks

The rules cover most programs. Open a reference only when the task needs
more, and only the matching row. For example, TLS setup needs only
`connection.md`.

The `references/` folder is next to this `SKILL.md`. In an installed package
its full path is `node_modules/arangojs/skills/arangojs-usage/references/`,
not `node_modules/arangojs/references/`.

| Task | Read |
| --- | --- |
| Connection options, auth (basic, JWT, access tokens), TLS with a private CA, HTTP/2, clusters, timeouts, retries, Unix sockets, browsers | [references/connection.md](references/connection.md) |
| Databases, collections, sharding, document CRUD, bulk writes, import, edges, indexes, error handling | [references/data.md](references/data.md) |
| AQL with the `aql` tag, bind parameters, query options, cursors and batches, explain | [references/aql-and-cursors.md](references/aql-and-cursors.md) |
| Named graphs, traversals, shortest and cheapest (weighted) paths, stream transactions | [references/graphs-and-transactions.md](references/graphs-and-transactions.md) |
| ArangoDB 3.12 vs 4.0, APIs added in later 10.x releases, upgrading from 9.x | [references/server-versions.md](references/server-versions.md) |
| A complete program: create collections, import JSON, build a graph, traverse, print JSON | [references/example-program.md](references/example-program.md) |

## Verify the API

The installed package is the source of truth. The files in this table (not
the `references/` files above) are directly under `node_modules/arangojs/`:

| File | Contents |
| --- | --- |
| `configuration.d.ts` | `ConfigOptions` for `new Database(...)` |
| `databases.d.ts` | `Database` methods |
| `collections.d.ts` | `DocumentCollection`, `EdgeCollection`, `CreateCollectionOptions` |
| `documents.d.ts` | document option and result types |
| `queries.d.ts`, `cursors.d.ts`, `aql.d.ts` | `QueryOptions`, `Cursor`, `aql` |
| `graphs.d.ts`, `transactions.d.ts`, `errors.d.ts` | graphs, transactions, error classes |
| `CHANGELOG.md` | what changed in each version |

```sh
grep -n "createEdgeCollection" node_modules/arangojs/databases.d.ts
grep -n "@deprecated" node_modules/arangojs/databases.d.ts
```

If code does not type-check, read the exact signature in the `.d.ts` file
before trying another name. Do not use names from older major versions, such
as `db.useDatabase`, `arangojs/database` or `collection.byExample`.

Before running anything destructive (dropping or truncating collections or
databases, overwriting documents), check what exists and ask the user.
