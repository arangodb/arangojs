# Graphs and stream transactions (arangojs 10.x)

## Named graphs

An edge definition names one edge collection and the vertex collections it
connects. `createGraph` creates any missing collections with the right types.

```ts
const graph = db.graph("social");
if (!(await graph.exists())) {
  await db.createGraph("social", [
    { collection: "knows", from: ["people"], to: ["people"] },
    { collection: "works_at", from: ["people"], to: ["companies"] },
  ]);
}

// Writes through the graph check edge definitions.
const people = graph.vertexCollection("people");
const knows = graph.edgeCollection("knows");
await people.save({ _key: "alice", name: "Alice" });
await people.save({ _key: "bob", name: "Bob" });
await knows.save({ _from: "people/alice", _to: "people/bob" });
```

Removing a vertex through `graph.vertexCollection(...).remove(...)` also
removes its edges. Removing it through `db.collection(...)` does not.
Other calls: `graph.get()`, `graph.listVertexCollections()`,
`graph.addEdgeDefinition(...)`, `graph.drop(dropCollections)`.

## Traversals

Traversals are AQL. Pass the graph name and the start vertex as bind
parameters:

```ts
import { aql } from "arangojs";

const start = "people/alice";
const cursor = await db.query<{ name: string; depth: number; path: string }>(aql`
  FOR v, e, p IN 1..3 OUTBOUND ${start} GRAPH ${"social"}
  OPTIONS { uniqueVertices: "global", order: "bfs" }
  RETURN {
    name: v.name,
    depth: LENGTH(p.edges),
    path: CONCAT_SEPARATOR(" -> ", p.vertices[*].name)
  }
`);
console.log(await cursor.all());
```

Shortest path:

```ts
import { aql } from "arangojs";

const cursor = await db.query(aql`
  FOR v IN OUTBOUND SHORTEST_PATH ${"people/alice"} TO ${"people/bob"}
  GRAPH ${"social"}
  RETURN v.name
`);
```

Weighted shortest path: `weightAttribute` names the edge attribute to sum, so
the result is the path with the lowest total (cheapest, shortest distance)
instead of the fewest edges. `defaultWeight` applies to edges without that
attribute. Weights must not be negative.

```ts
import { aql } from "arangojs";

const cursor = await db.query<{ route: string[]; km: number }>(aql`
  LET steps = (
    FOR v, e IN OUTBOUND SHORTEST_PATH ${"cities/berlin"} TO ${"cities/munich"}
    GRAPH ${"roads"}
    OPTIONS { weightAttribute: "km", defaultWeight: 1 }
    RETURN { city: v._key, km: e.km }
  )
  RETURN { route: steps[*].city, km: SUM(steps[*].km) }
`);
const best = await cursor.next();
if (!best || best.route.length === 0) throw new Error("No route");
```

The first step has no edge, so its `e` is `null`; `SUM` ignores it. When no
path exists, `route` is empty and `km` is `0`. For the k cheapest paths, use
`K_SHORTEST_PATHS` with the same options; each path has `vertices`, `edges`
and the total as `weight`. Do not find
the cheapest path by enumerating every `1..n` traversal path and sorting by
total: the number of paths grows exponentially with the graph.

Without a named graph, list edge collections instead of `GRAPH`:
``FOR v IN 1..2 OUTBOUND ${start} ${db.collection("knows")} RETURN v``.

## Stream transactions

Use a stream transaction when several writes must succeed or fail together.
List every collection the transaction writes to.

### Managed (recommended, arangojs 10.6.0+)

`withTransactionAsync` commits when the callback resolves and aborts when it
throws:

```ts
const accounts = db.collection("accounts");
const ledger = db.collection("ledger");

await db.withTransactionAsync({ write: [accounts, ledger] }, async (stepAsync) =>
  stepAsync(async () => {
    const from = await accounts.document("alice");
    await accounts.update("alice", { balance: from.balance - 10 });
    await accounts.update("bob", { balance: (await accounts.document("bob")).balance + 10 });
    await ledger.save({ from: "alice", to: "bob", amount: 10 });
  })
);
```

Inside a `stepAsync` callback, every arangojs call on that `Database` belongs
to the transaction until the callback's promise settles, across `await`.

### Manual

```ts
const orders = db.collection("orders");
const trx = await db.beginTransaction({ write: [orders] });
try {
  await trx.step(() => orders.save({ _key: "a", total: 10 }));
  await trx.step(() => orders.save({ _key: "b", total: 20 }));
  await trx.commit();
} catch (err) {
  await trx.abort().catch(() => undefined);
  throw err;
}
```

`trx.step(fn)` covers only the arangojs call that `fn` starts synchronously.
Wrap one call per `step`. A second `await` inside the same `step` callback
runs outside the transaction. Use `trx.stepAsync` (10.6.0+) when a step needs
several calls or other `await`s.

### Limits

- A transaction has a server-side idle timeout. Keep it short and always
  commit or abort.
- `withTransaction` (without `Async`) is the older form with `step`
  semantics. Keep it in existing code; prefer `withTransactionAsync` for new
  code.
- In browsers, only one `stepAsync` can be active per connection at a time.
- `db.executeTransaction` (JavaScript transactions) is removed in
  ArangoDB 4.0. Use stream transactions.

The full guide ships with the package: `node_modules/arangojs/docs/stream-transactions.md`.
