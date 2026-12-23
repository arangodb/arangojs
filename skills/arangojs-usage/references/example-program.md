# Complete program: import data, build a graph, traverse (arangojs 10.x)

The program below:

- creates the database `network_demo` if it is missing;
- creates the named graph `network`, which creates the vertex collections
  `people` and `companies` and the edge collections `knows` and `works_at`;
- imports documents from `network.json`;
- runs a traversal from `people/alice` with bind parameters;
- prints the result as JSON.

It is safe to run more than once. Every document and edge has a fixed `_key`,
and the import uses `onDuplicate: "replace"`, so a second run replaces the
data instead of adding duplicates.

Example `network.json`:

```json
{
  "people": [
    { "_key": "alice", "name": "Alice" },
    { "_key": "bob", "name": "Bob" },
    { "_key": "carol", "name": "Carol" }
  ],
  "companies": [{ "_key": "acme", "name": "Acme" }],
  "knows": [
    { "_key": "alice-bob", "_from": "people/alice", "_to": "people/bob" },
    { "_key": "bob-carol", "_from": "people/bob", "_to": "people/carol" }
  ],
  "works_at": [
    { "_key": "carol-acme", "_from": "people/carol", "_to": "companies/acme", "since": 2021 }
  ]
}
```

`network.ts` (run with `node network.ts` on Node.js 24 or later, or compile
with `tsc` first; the project needs `"type": "module"`):

```ts
import { readFileSync } from "node:fs";
import { Database, aql } from "arangojs";
import { isArangoError } from "arangojs/errors";

type NetworkData = Record<
  "people" | "companies" | "knows" | "works_at",
  Record<string, unknown>[]
>;

const system = new Database({
  url: process.env.ARANGODB_URL ?? "http://127.0.0.1:8529",
  auth: {
    username: process.env.ARANGODB_USER ?? "root",
    password: process.env.ARANGODB_PASSWORD ?? "",
  },
});

try {
  // 1. Database: create only if missing.
  const db = system.database("network_demo");
  if (!(await db.exists())) {
    await system.createDatabase("network_demo");
  }

  // 2. Graph: creating it also creates the four collections.
  const graph = db.graph("network");
  if (!(await graph.exists())) {
    await db.createGraph("network", [
      { collection: "knows", from: ["people"], to: ["people"] },
      { collection: "works_at", from: ["people"], to: ["companies"] },
    ]);
  }

  // 3. Import: fixed keys + replace keeps reruns idempotent.
  const data = JSON.parse(readFileSync("network.json", "utf8")) as NetworkData;
  for (const name of ["people", "companies", "knows", "works_at"] as const) {
    const result = await db
      .collection(name)
      .import(data[name], { onDuplicate: "replace", complete: true });
    console.error(`${name}: ${result.created} created, ${result.updated} updated`);
  }

  // 4. Traversal with bind parameters.
  const start = "people/alice";
  const cursor = await db.query<{ name: string; depth: number; path: string }>(aql`
    FOR v, e, p IN 1..3 OUTBOUND ${start} GRAPH ${"network"}
    OPTIONS { uniqueVertices: "global", order: "bfs" }
    RETURN {
      name: v.name,
      depth: LENGTH(p.edges),
      path: CONCAT_SEPARATOR(" -> ", p.vertices[*].name)
    }
  `);

  // 5. Print the result as JSON on stdout.
  console.log(JSON.stringify(await cursor.all(), null, 2));
} catch (err) {
  if (isArangoError(err)) {
    console.error(`ArangoDB error ${err.errorNum}: ${err.message}`);
  } else {
    console.error(err);
  }
  process.exitCode = 1;
} finally {
  system.close();
}
```

Expected output:

```json
[
  { "name": "Bob", "depth": 1, "path": "Alice -> Bob" },
  { "name": "Carol", "depth": 2, "path": "Alice -> Bob -> Carol" },
  { "name": "Acme", "depth": 3, "path": "Alice -> Bob -> Carol -> Acme" }
]
```

Progress messages go to stderr, so stdout holds only the JSON.
