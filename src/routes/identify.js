const express = require("express");
const { contact } = require("../db");
const { identify, ValidationError } = require("../utils/reconcile");

const router = express.Router();

router.post("/identify", (req, res) => {
  try {
    const { email, phoneNumber } = req.body || {};

    // Normalize phoneNumber to a string since clients may send it as a number.
    const normalizedPhone =
      phoneNumber === undefined || phoneNumber === null ? undefined : String(phoneNumber);

    const result = identify(contact, {
      email: email || undefined,
      phoneNumber: normalizedPhone,
    });

    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof ValidationError) {
      // Bonus: deliberately vague error so an attacker probing the API
      // can't tell which field / validation rule tripped.
      return res.status(400).json({ error: "Request could not be processed" });
    }
    console.error("Unhandled /identify error:", err);
    return res.status(500).json({ error: "Request could not be processed" });
  }
});

module.exports = router;
