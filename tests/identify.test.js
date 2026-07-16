process.env.DATABASE_URL = "file:./test.db";

const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

const app = require("../src/index");
const { contact } = require("../src/db");

test.beforeEach(() => {
  contact.deleteAll();
});

test("creates a new primary contact when nothing matches", async () => {
  const res = await request(app)
    .post("/identify")
    .send({ email: "doc@delorean.com", phoneNumber: "1234567890" });

  assert.equal(res.status, 200);
  assert.equal(res.body.contact.emails.length, 1);
  assert.equal(res.body.contact.phoneNumbers.length, 1);
  assert.deepEqual(res.body.contact.secondaryContactIds, []);
});

test("creates a secondary contact when new info is linked to an existing contact", async () => {
  await request(app).post("/identify").send({ email: "doc@delorean.com", phoneNumber: "111" });

  const res = await request(app)
    .post("/identify")
    .send({ email: "marty@delorean.com", phoneNumber: "111" }); // same phone, new email

  assert.equal(res.status, 200);
  assert.equal(res.body.contact.emails.length, 2);
  assert.equal(res.body.contact.emails[0], "doc@delorean.com"); // primary's email first
  assert.equal(res.body.contact.secondaryContactIds.length, 1);
});

test("does not create a duplicate secondary for an exact repeat request", async () => {
  await request(app).post("/identify").send({ email: "doc@delorean.com", phoneNumber: "111" });
  await request(app).post("/identify").send({ email: "doc@delorean.com", phoneNumber: "111" });
  const res = await request(app)
    .post("/identify")
    .send({ email: "doc@delorean.com", phoneNumber: "111" });

  assert.equal(res.body.contact.secondaryContactIds.length, 0);
});

test("merges two separate primary chains, oldest wins as primary", async () => {
  const first = await request(app)
    .post("/identify")
    .send({ email: "doc@delorean.com", phoneNumber: "111" });
  const second = await request(app)
    .post("/identify")
    .send({ email: "einstein@delorean.com", phoneNumber: "222" });

  // Bridging request ties the two together.
  const merge = await request(app)
    .post("/identify")
    .send({ email: "doc@delorean.com", phoneNumber: "222" });

  const firstPrimaryId = first.body.contact.primaryContactId;
  const secondPrimaryId = second.body.contact.primaryContactId;

  assert.equal(merge.body.contact.primaryContactId, firstPrimaryId); // older stays primary
  assert.ok(merge.body.contact.secondaryContactIds.includes(secondPrimaryId));
  assert.equal(merge.body.contact.emails.length, 2);
  assert.equal(merge.body.contact.phoneNumbers.length, 2);
});

test("rejects a request with neither email nor phoneNumber", async () => {
  const res = await request(app).post("/identify").send({});
  assert.equal(res.status, 400);
});
