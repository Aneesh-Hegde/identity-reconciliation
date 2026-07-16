/**
 * Core identity-reconciliation logic.
 *
 * Rules implemented (per assignment spec):
 * 1. No existing contact matches email/phoneNumber -> create a new "primary" contact.
 * 2. A match exists but the request carries a new email or new phone not yet seen
 *    in that contact's group -> create a new "secondary" contact linked to the primary.
 * 3. A request's email and phone resolve to two DIFFERENT existing primaries ->
 *    those two primary "chains" must be merged. The OLDER primary (by createdAt)
 *    stays primary; the newer one is demoted to "secondary" and re-linked, and any
 *    of its own secondaries are re-pointed at the surviving primary too.
 */

class ValidationError extends Error {}

function sortByCreatedAtAsc(a, b) {
  return new Date(a.createdAt) - new Date(b.createdAt);
}

function buildResponse(primary, secondaries) {
  const orderedSecondaries = [...secondaries].sort(sortByCreatedAtAsc);

  const emails = [];
  const phoneNumbers = [];

  // Primary's own values go first, per the API contract.
  if (primary.email) emails.push(primary.email);
  if (primary.phoneNumber) phoneNumbers.push(primary.phoneNumber);

  for (const c of orderedSecondaries) {
    if (c.email && !emails.includes(c.email)) emails.push(c.email);
    if (c.phoneNumber && !phoneNumbers.includes(c.phoneNumber)) {
      phoneNumbers.push(c.phoneNumber);
    }
  }

  return {
    contact: {
      primaryContactId: primary.id,
      emails,
      phoneNumbers,
      secondaryContactIds: orderedSecondaries.map((c) => c.id).sort((a, b) => a - b),
    },
  };
}

function identify(repo, { email, phoneNumber }) {
  if (!email && !phoneNumber) {
    throw new ValidationError("At least one of email or phoneNumber is required");
  }

  // Step 1: find any existing, non-deleted contact that directly matches.
  const directMatches = repo.findByEmailOrPhone(email, phoneNumber);

  // No match at all -> brand new, unaffiliated primary contact.
  if (directMatches.length === 0) {
    const created = repo.create({ email, phoneNumber, linkPrecedence: "primary" });
    return buildResponse(created, []);
  }

  // Step 2: resolve every match up to its root primary id.
  const rootPrimaryIds = new Set(
    directMatches.map((c) => (c.linkPrecedence === "primary" ? c.id : c.linkedId))
  );

  let primaries = repo.findByIds([...rootPrimaryIds]);
  primaries.sort(sortByCreatedAtAsc);

  const truePrimary = primaries[0];
  const primariesToDemote = primaries.slice(1);

  // Step 3: merge multiple primary chains into one, if the request bridged them.
  if (primariesToDemote.length > 0) {
    repo.transaction(() => {
      for (const demoted of primariesToDemote) {
        repo.demoteToSecondary(demoted.id, truePrimary.id);
        // Anyone who was pointing at the demoted primary now points at the true one.
        repo.relinkChildren(demoted.id, truePrimary.id);
      }
    });
  }

  // Step 4: reload the full, now-consistent group.
  let group = repo.findGroupByPrimaryId(truePrimary.id);

  // Step 5: does this request introduce info the group doesn't already have?
  const knownEmails = new Set(group.map((c) => c.email).filter(Boolean));
  const knownPhones = new Set(group.map((c) => c.phoneNumber).filter(Boolean));
  const introducesNewEmail = email && !knownEmails.has(email);
  const introducesNewPhone = phoneNumber && !knownPhones.has(phoneNumber);

  if (introducesNewEmail || introducesNewPhone) {
    const newSecondary = repo.create({
      email,
      phoneNumber,
      linkPrecedence: "secondary",
      linkedId: truePrimary.id,
    });
    group.push(newSecondary);
  }

  const secondaries = group.filter((c) => c.id !== truePrimary.id);
  return buildResponse(truePrimary, secondaries);
}

module.exports = { identify, ValidationError };
