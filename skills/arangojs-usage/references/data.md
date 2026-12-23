# Databases, collections and documents (arangojs 10.x)

## Databases

```ts
import { Database } from "arangojs";

const system = new Database({
  auth: { username: "root", password: process.env.ARANGODB_PASSWORD ?? "" },
});

// db.database() only builds a handle on the same connection.
const shop = system.database("shop");
if (!(await shop.exists())) {
  // Creating databases needs access to _system.
  await system.createDatabase("shop");
}
console.log(await system.listDatabases());
```

## Collections

```ts
import { CollectionType } from "arangojs/collections";

interface Product {
  _key?: string;
  name: string;
  price: number;
}

const products = db.collection<Product>("products");
if (!(await products.exists())) {
  await db.createCollection<Product>("products");
}

// Edge collections: either form works.
await db.createEdgeCollection("bought");
await db.createCollection("rated", { type: CollectionType.EDGE_COLLECTION });
```

`createCollection` throws `ArangoError` 1207 when the collection exists. Other
calls: `col.properties()`, `col.count()`, `col.truncate()`, `col.drop()`,
`db.listCollections()`. Ask before `truncate` or `drop`.

### Cluster: sharding and replication

```ts
await db.createCollection("orders", {
  numberOfShards: 6,
  replicationFactor: 2,
  writeConcern: 2,
  shardKeys: ["customerId"],
});

const props = await db.collection("orders").properties();
console.log(props.numberOfShards, props.replicationFactor, props.shardKeys);
```

With `shardKeys` other than `_key`, do not set `_key` yourself; let the server
generate it.

## Single documents

```ts
interface User {
  name: string;
  age: number;
}

const users = db.collection<User>("users");

// save returns metadata; returnNew adds the stored document.
const meta = await users.save({ name: "Ada", age: 36 }, { returnNew: true });
console.log(meta._key, meta.new?.name);

// Read: throws 1202 if missing, unless graceful is set.
const ada = await users.document(meta._key);
const maybe = await users.document("missing", { graceful: true }); // null
const exists = await users.documentExists(meta._key);

// update merges, replace overwrites the whole document.
await users.update(meta._key, { age: 37 });
await users.replace(meta._key, { name: "Ada Lovelace", age: 37 });

await users.remove(meta._key);
```

A selector can be a `_key`, an `_id` (`"users/123"`) or an object with
`_key`/`_id`. Use `{ overwriteMode: "update" }` with `save` for an upsert by
`_key`.

## Many documents

```ts
const users = db.collection<{ name: string; age: number }>("users");
const results = await users.saveAll([
  { name: "Grace", age: 45 },
  { name: "Linus", age: 30 },
]);

for (const item of results) {
  if ("error" in item) {
    console.error(`Failed: ${item.errorNum} ${item.errorMessage}`);
  } else {
    console.log(`Saved ${item._key}`);
  }
}

const docs = await users.documents(["key1", "key2"]);
```

`saveAll`, `updateAll`, `replaceAll` and `removeAll` keep the input order and
report per-document failures in the result instead of throwing.

## Edges

```ts
const knows = db.collection("knows");
await knows.save({ _from: "people/alice", _to: "people/bob", since: 2020 });

const outgoing = await knows.outEdges("people/alice");
const incoming = await knows.inEdges("people/alice");
console.log(outgoing.edges, incoming.edges);
```

`_from` and `_to` are full document IDs (`collection/key`). For both
directions, call `outEdges` and `inEdges`: `knows.edges(...)` fails in
arangojs 10.0 to 10.7.0 with "<direction> must by any, in, or out".

## Bulk import

`import` is the fastest way to load many documents. It returns counts, not
documents:

```ts
const result = await db.collection("people").import(
  [
    { _key: "alice", name: "Alice" },
    { _key: "bob", name: "Bob" },
  ],
  { onDuplicate: "replace", complete: true, details: true }
);
console.log(result.created, result.updated, result.errors);
```

`onDuplicate` is `"error"` (default), `"update"`, `"replace"` or `"ignore"`.
`complete: true` aborts the whole import on the first error.

## Indexes

```ts
await db.collection("users").ensureIndex({
  type: "persistent",
  fields: ["email"],
  unique: true,
  name: "users_email_unique",
});
```

`ensureIndex` is idempotent for the same definition. The other index types
are `"ttl"` (`expireAfter` in seconds), `"geo"`, `"mdi"`, `"mdi-prefixed"`,
`"inverted"` and `"vector"` (arangojs 10.1.2+); their options are in
`indexes.d.ts`.

## Errors

```ts
import { isArangoError, isNetworkError } from "arangojs/errors";

try {
  await db.collection("users").save({ _key: "ada", name: "Ada", age: 36 });
} catch (err) {
  if (isArangoError(err) && err.errorNum === 1210) {
    console.log("A user with this key already exists");
  } else if (isNetworkError(err)) {
    console.error("Cannot reach ArangoDB:", err.cause);
  } else {
    throw err;
  }
}
```

| `errorNum` | Meaning |
| --- | --- |
| 1200 | Write-write conflict (retry, or set `retryOnConflict`) |
| 1202 | Document not found |
| 1203 | Collection or view not found |
| 1207 | Duplicate name (collection, database, graph, index name) |
| 1210 | Unique constraint violated, including a duplicate `_key` |
| 1228 | Database not found |

`err.code` holds the HTTP status (404, 409, ...). Full list: ArangoDB error
codes in the server documentation.
