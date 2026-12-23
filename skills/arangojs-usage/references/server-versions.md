# Server and driver versions (arangojs 10.x)

## Which driver for which server

arangojs 10.x supports ArangoDB 3.12 and 4.0 from the same package. There is
no separate package per server version. Check the server version at runtime
when behavior must differ:

```ts
const { version } = await db.version(); // for example "3.12.6" or "4.0.0"
const isV4 = Number(version.split(".")[0]) >= 4;
```

## Removed in ArangoDB 4.0

These `Database` methods are marked `@deprecated` and fail against
ArangoDB 4.0. Do not use them in new code:

| Area | Methods | Use instead |
| --- | --- | --- |
| JavaScript transactions | `executeTransaction` | Stream transactions (`withTransactionAsync`, `beginTransaction`) |
| AQL user functions | `listUserFunctions`, `createUserFunction`, `dropUserFunction` | Inline the logic in AQL |
| Foxx services | `route`, `listServices`, `installService`, `getService` and the other service methods | A separate service that uses arangojs |

The full list ships with the package:
`node_modules/arangojs/docs/arangodb-v4-removed-methods.md`. Any method with
`@deprecated` in `databases.d.ts` should be treated the same way.

## APIs added during 10.x

Check the installed version (`node_modules/arangojs/package.json`) before
using these:

| API | Since |
| --- | --- |
| `"vector"` index type | 10.1.2 |
| Access tokens: `useAccessToken`, `createAccessToken` and related methods | 10.2.0 |
| `Transaction#stepAsync`, `Database#withTransactionAsync` | 10.6.0 |
| `usePlanCache` query option, `Cursor#planCacheKey`, `listQueryPlanCacheEntries`, `clearQueryPlanCache` (need ArangoDB 3.12.4+) | 10.7.0 |

For anything else, search `node_modules/arangojs/CHANGELOG.md` for the
method name. If the installed version is older than what the task needs,
tell the user and suggest upgrading within 10.x (`npm install arangojs@10`).

## Upgrading from 9.x or older

Do not mix APIs from different major versions. Main 9.x to 10.x changes:

- Module names are plural: `arangojs/databases`, `arangojs/collections`,
  `arangojs/errors` (was `arangojs/database`, ...).
- Network failures throw `NetworkError` (or a subclass) with the original
  error in `cause`.
- Some types moved, for example `TransactionOptions` to
  `arangojs/transactions` and `ParseResult` to `arangojs/queries`.

Older names that no longer exist: `db.useDatabase(name)` (use
`db.database(name)`), simple queries such as `byExample` and
`removeByExample` (use AQL). Step-by-step notes per major version are in
`node_modules/arangojs/MIGRATING.md`.
