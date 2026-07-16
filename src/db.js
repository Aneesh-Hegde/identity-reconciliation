const { DatabaseSync } = require("node:sqlite");

const DB_PATH = process.env.DATABASE_URL || "dev.db";
const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS Contact (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    phoneNumber    TEXT,
    email          TEXT,
    linkedId       INTEGER,
    linkPrecedence TEXT NOT NULL CHECK (linkPrecedence IN ('primary', 'secondary')),
    createdAt      TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt      TEXT NOT NULL DEFAULT (datetime('now')),
    deletedAt      TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_contact_email ON Contact(email);
  CREATE INDEX IF NOT EXISTS idx_contact_phone ON Contact(phoneNumber);
`);

const contact = {
  // Find all non-deleted contacts whose email or phone matches.
  findByEmailOrPhone(email, phoneNumber) {
    const clauses = [];
    const params = [];
    if (email) {
      clauses.push("email = ?");
      params.push(email);
    }
    if (phoneNumber) {
      clauses.push("phoneNumber = ?");
      params.push(phoneNumber);
    }
    const sql = `SELECT * FROM Contact WHERE deletedAt IS NULL AND (${clauses.join(" OR ")})`;
    return db.prepare(sql).all(...params);
  },

  findByIds(ids) {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(",");
    const sql = `SELECT * FROM Contact WHERE id IN (${placeholders}) AND deletedAt IS NULL`;
    return db.prepare(sql).all(...ids);
  },

  // Primary contact itself + everyone whose linkedId points at it.
  findGroupByPrimaryId(primaryId) {
    const sql = `SELECT * FROM Contact WHERE deletedAt IS NULL AND (id = ? OR linkedId = ?)`;
    return db.prepare(sql).all(primaryId, primaryId);
  },

  create({ email, phoneNumber, linkPrecedence, linkedId }) {
    const sql = `
      INSERT INTO Contact (email, phoneNumber, linkPrecedence, linkedId)
      VALUES (?, ?, ?, ?)
    `;
    const info = db
      .prepare(sql)
      .run(email || null, phoneNumber || null, linkPrecedence, linkedId || null);
    return db.prepare("SELECT * FROM Contact WHERE id = ?").get(info.lastInsertRowid);
  },

  demoteToSecondary(id, linkedId) {
    db.prepare(
      `UPDATE Contact SET linkPrecedence = 'secondary', linkedId = ?, updatedAt = datetime('now') WHERE id = ?`
    ).run(linkedId, id);
  },

  // Re-point every contact that used to link to oldLinkedId at newLinkedId instead.
  relinkChildren(oldLinkedId, newLinkedId) {
    db.prepare(
      `UPDATE Contact SET linkedId = ?, updatedAt = datetime('now') WHERE linkedId = ?`
    ).run(newLinkedId, oldLinkedId);
  },

  deleteAll() {
    db.exec("DELETE FROM Contact");
  },

  // Runs fn inside a SQLite transaction; rolls back automatically on throw.
  transaction(fn) {
    db.exec("BEGIN");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  },
};

module.exports = { db, contact };
