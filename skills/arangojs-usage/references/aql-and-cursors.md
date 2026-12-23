# AQL queries and cursors (arangojs 10.x)

## The `aql` template tag

```ts
import { aql } from "arangojs";

const users = db.collection("users");
const minAge = 30;

const cursor = await db.query<{ name: string; age: number }>(aql`
  FOR u IN ${users}
  FILTER u.age > ${minAge}
  SORT u.age DESC
  RETURN { name: u.name, age: u.age }
`);
const rows = await cursor.all();
```

Each interpolated value becomes a bind parameter (`@value0`, ...). An
interpolated collection handle becomes a collection parameter (`@@value1`).
User input is therefore never parsed as AQL. Do not build AQL strings with
`+` or template strings without the tag.

## Dynamic fragments

`literal` inserts trusted text as-is; `join` combines queries:

```ts
import { aql } from "arangojs";
import { join, literal } from "arangojs/aql";

const users = db.collection("users");
const filters = [aql`FILTER u.age >= ${18}`, aql`FILTER u.active == ${true}`];
const sortDirection = literal("DESC"); // never pass user input to literal

const cursor = await db.query(aql`
  FOR u IN ${users}
  ${join(filters)}
  SORT u.name ${sortDirection}
  RETURN u
`);
```

Optional filters can be written as `${condition ? aql`FILTER ...` : undefined}`;
`undefined` values are left out.

## Without the tag

```ts
const cursor = await db.query(
  "FOR u IN @@coll FILTER u.age > @minAge RETURN u",
  { "@coll": "users", minAge: 30 }
);
```

## Query options

```ts
import { aql } from "arangojs";

const cursor = await db.query(
  aql`FOR u IN ${db.collection("users")} RETURN u`,
  { batchSize: 1000, count: true, ttl: 60, maxRuntime: 30 }
);
console.log(cursor.count);
```

| Option | Use |
| --- | --- |
| `batchSize` | Documents per round trip |
| `count` | Fill `cursor.count` with the total |
| `ttl` | Seconds the server keeps an idle cursor |
| `stream` | Stream results instead of computing them all first |
| `maxRuntime`, `memoryLimit` | Guard rails for expensive queries |
| `profile` | Add profiling data to `cursor.extra` |
| `usePlanCache` | Use the execution plan cache (arangojs 10.7.0+, ArangoDB 3.12.4+) |

All options are in `QueryOptions` in `queries.d.ts`.

## Consuming a cursor

A cursor can be consumed once.

```ts
import { aql } from "arangojs";

const q = aql`FOR i IN 1..10 RETURN i`;

for await (const value of await db.query<number>(q)) {
  console.log(value);
}

const all: number[] = await (await db.query<number>(q)).all();

const cursor = await db.query<number>(q);
const first = await cursor.next(); // undefined when exhausted
const doubled = await cursor.map((value) => value * 2); // the rest

// Batch level, for large results:
const big = await db.query<number>(q, { batchSize: 1000 });
for await (const batch of big.batches) {
  console.log(`Got ${batch.length} items`);
}
```

`cursor.hasNext` tells whether more items remain. `cursor.extra` holds
warnings and statistics. Call `await cursor.kill()` to drop a cursor you stop
reading early.

## Data-modification queries

`INSERT`, `UPDATE`, `REPLACE`, `REMOVE` and `UPSERT` work through the same
`db.query`. Add `RETURN NEW` or `RETURN OLD` to get documents back:

```ts
import { aql } from "arangojs";

const users = db.collection("users");
const cursor = await db.query(aql`
  UPSERT { email: ${"ada@example.com"} }
  INSERT { email: ${"ada@example.com"}, logins: 1 }
  UPDATE { logins: OLD.logins + 1 }
  IN ${users}
  RETURN NEW
`);
const [user] = await cursor.all();
```

## Explain and running queries

```ts
import { aql } from "arangojs";

const explanation = await db.explain(
  aql`FOR u IN ${db.collection("users")} FILTER u.age > ${30} RETURN u`
);
console.log(explanation.plan.nodes.map((node) => node.type));

const running = await db.listRunningQueries();
```
