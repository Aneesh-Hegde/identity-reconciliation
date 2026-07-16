# Identity Reconciliation Service (`/identify`)

A REST service that consolidates a shopper's fragmented contact records (different
emails/phone numbers per order) into a single identity graph, per the Zamazon.com
assignment spec.

## Stack

- **Node.js 22 + Express** — HTTP layer
- **`node:sqlite`** (Node's built-in SQLite driver) — persistence, zero external
  dependencies or native binary downloads. Swap `src/db.js` for Postgres/MySQL in
  production without touching the reconciliation logic — it's isolated behind a small
  repository interface (`findByEmailOrPhone`, `create`, `demoteToSecondary`, etc.).
- `prisma/schema.prisma` is kept as a **schema reference only** — it documents the
  exact `Contact` model shape from the assignment PDF. The running service does not
  use Prisma (see "Why not Prisma" below).

## Schema

```
Contact {
  id              Int
  phoneNumber     String?
  email           String?
  linkedId        Int?      // id of the primary this row links to
  linkPrecedence  "primary" | "secondary"
  createdAt       DateTime
  updatedAt       DateTime
  deletedAt       DateTime?
}
```

## Reconciliation rules

1. **No match** on email or phone -> create a new `primary` contact.
2. **Match found, new info present** (request has an email or phone the matched
   group doesn't have yet) -> create a new `secondary` contact linked to the primary.
3. **Two different primaries get bridged** by one request (e.g. request has primary
   A's email and primary B's phone) -> the **older** primary (by `createdAt`) stays
   primary; the newer one is demoted to `secondary` and re-linked to the older one,
   and any of its own secondaries are re-pointed too.
4. **Exact repeat request** -> no new row is created; the existing consolidated view
   is returned as-is.

All of this lives in `src/utils/reconcile.js`, independent of Express and the DB
driver, so it's directly unit-testable.

## Project layout

```
src/
  db.js               # sqlite repository (schema + queries)
  utils/reconcile.js  # pure reconciliation logic
  routes/identify.js  # POST /identify handler
  index.js            # express app + GET /health
tests/
  identify.test.js    # covers all 4 rules above with node:test + supertest
prisma/schema.prisma  # schema reference (see note above)
Dockerfile
```

## Running locally

Requires **Node.js >= 22.5** (for `node:sqlite`). Check with `node --version`.

```bash
npm install
npm start
# -> identity-reconciliation service listening on :3000
```

Try it:

```bash
curl -X POST http://localhost:3000/identify \
  -H "Content-Type: application/json" \
  -d '{"email": "doc@delorean.com", "phoneNumber": "1234567890"}'
```

Response:

```json
{
  "contact": {
    "primaryContactId": 1,
    "emails": ["doc@delorean.com"],
    "phoneNumbers": ["1234567890"],
    "secondaryContactIds": []
  }
}
```

Send a follow-up with the same phone but a new email, and you'll get a `secondary`
contact created and folded into the same response:

```bash
curl -X POST http://localhost:3000/identify \
  -H "Content-Type: application/json" \
  -d '{"email": "marty@delorean.com", "phoneNumber": "1234567890"}'
```

## Running the tests

```bash
npm test
```

Covers: new-primary creation, secondary creation on new info, no-op on an exact
repeat, the two-primaries-merge case, and the 400 on an empty payload.

## Running with Docker

```bash
docker build -t identity-reconciliation .
docker run -p 3000:3000 -v identify-data:/data identity-reconciliation
```

The `-v identify-data:/data` volume keeps the SQLite file across container restarts;
drop it if you just want an ephemeral run.

## Error handling (bonus)

Every failure path — validation errors, unexpected exceptions, unmatched routes —
returns the same generic `{"error": "Request could not be processed"}` with an
appropriate status code (`400` / `404` / `500`). This avoids leaking which
validation rule tripped or exposing stack traces to a caller probing the API.

## Why not Prisma

Prisma's client needs to download a query-engine binary from
`binaries.prisma.sh` on `npm install` / `prisma generate`. In network-restricted
environments (CI runners with an allow-list, air-gapped boxes, this sandbox) that
download is blocked and the whole toolchain fails before your code ever runs. Since
Node 22 ships `node:sqlite` built in, using it here means the service has **zero
install-time network dependency** for its database layer. If you want Prisma +
Postgres for a real deployment, the schema in `prisma/schema.prisma` maps 1:1 onto
`src/db.js`'s table — swapping is a small, contained change.

## Bonus points addressed

- ✅ Misleading/generic error responses (see above).
- ✅ Indexed `email` / `phoneNumber` columns for query performance.
- ✅ Unit + integration tests (`node --test`, no framework lock-in).
- ✅ Edge cases: empty payload, exact-duplicate request, bridging two primaries,
  phone sent as a number instead of a string.
