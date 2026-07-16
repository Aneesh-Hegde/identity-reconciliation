const express = require("express");
const identifyRouter = require("./routes/identify");

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => res.status(200).json({ status: "ok" }));

app.use("/", identifyRouter);

// Catch-all: never leak stack traces or route info to a caller.
app.use((_req, res) => res.status(404).json({ error: "Not found" }));

const PORT = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(PORT, () => console.log(`identity-reconciliation service listening on :${PORT}`));
}

module.exports = app;
