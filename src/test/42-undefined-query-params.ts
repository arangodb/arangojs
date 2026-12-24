import { expect } from "chai";
import { Database } from "../databases.js";

/*
 * Query parameters set to undefined must be left out of the request instead of
 * being sent as the text "undefined". Simulated Fetch responses let these tests
 * check final URLs without a server. (DE-1298)
 */
describe("Undefined query parameters", () => {
  let db: Database;
  let originalFetch: typeof globalThis.fetch;
  let requests: Request[];

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    requests = [];
    globalThis.fetch = async (input) => {
      requests.push(input as Request);
      return new Response(JSON.stringify({ result: [], graph: {} }), {
        headers: { "content-type": "application/json" },
      });
    };
    db = new Database({ url: "http://localhost:8529", maxRetries: 0 });
  });

  afterEach(() => {
    db.close();
    globalThis.fetch = originalFetch;
  });

  function sentQueries() {
    return requests.map((request) => new URL(request.url).search);
  }

  it("omits optional arguments that were not passed", async () => {
    await db.version();
    await db.getUserDatabases("user");
    await db.collection("collection").shards();
    await db.graph("graph").create([]);

    expect(sentQueries()).to.deep.equal(["", "", "", ""]);
  });

  it("only sends the edge direction when there is one", async () => {
    const collection = db.collection("edges");

    await collection.edges("vertices/a");
    await collection.inEdges("vertices/a");
    await collection.outEdges("vertices/a");

    expect(sentQueries()).to.deep.equal([
      "?vertex=vertices%2Fa",
      "?direction=in&vertex=vertices%2Fa",
      "?direction=out&vertex=vertices%2Fa",
    ]);
  });

  it("omits document options explicitly set to undefined", async () => {
    const collection = db.collection("collection");
    const vertices = db.graph("graph").vertexCollection("vertices");

    await collection.save({}, { returnNew: undefined, waitForSync: true });
    await collection.update("key", {}, { keepNull: undefined });
    await vertices.update("key", {}, { keepNull: undefined });

    expect(sentQueries()).to.deep.equal(["?waitForSync=true", "", ""]);
  });

  it("only omits undefined values in custom route requests", async () => {
    await db.route("/_api").get("/version", {
      missing: undefined,
      no: false,
      zero: 0,
      empty: "",
      nothing: null,
    });

    expect(sentQueries()).to.deep.equal([
      "?no=false&zero=0&empty=&nothing=null",
    ]);
  });

  it("does not change URLSearchParams queries", async () => {
    const search = new URLSearchParams([
      ["a", "1"],
      ["a", "2"],
      ["b", "undefined"],
    ]);

    await db.route("/_api").get("/version", search);

    expect(sentQueries()).to.deep.equal(["?a=1&a=2&b=undefined"]);
  });
});
