# 4. Store private receipt images in Garage

Accepted 2026-12-21. Supersedes [ADR 0002](0002-store-receipt-images-in-postgresql.md). See [architecture](../architecture.md#receipt-images) and [operations](../operations.md#receipt-images) for how it works today.

CSK now operates a shared private S3 service. Keeping photos in Garage lets browsers upload directly and keeps binary data out of inventory queries and database backups.

## Single-request attachments

The admin API receives all the bytes itself. A separate reservation and staging copy no longer protect against direct browser writes. Replace them with one verified private write via shared storage and an atomic purchase update. Store the receipt metadata in `receipt_attachments`, referencing the shared file registry. The legacy ticket table and runtime compatibility path are removed. See [receipt images](../architecture.md#receipt-images) for the flow and retention.

## Earlier amendment for API transport

Replace signed browser transfers with admin API PUT and private GET. The small compressed payload fits the API limit. Keep reservations, row locks and validation. Product photos should follow API transport with their own access rules. See architecture for current retention.

## Original decision

Give each environment its own private Klokkylen bucket and credentials. Keep attachment metadata, order, uploader and replacement history in PostgreSQL. The API signs individual requests for admins. A signed URL grants temporary access to whoever holds it, so keep it out of persistent storage and logs.

Commit an upload row before issuing a five-minute PUT for a random staging key. The initiating account has 15 minutes to finish. Check the actual length, MIME type and decoded image, then write those exact bytes to a different key before publishing the attachment. This extra copy prevents a second PUT from changing the verified evidence. Serialize publication and reordering on the purchase receipt. Issue two-minute GET links on demand.

## Consequences

There is no atomic commit across PostgreSQL and Garage. A minute-by-minute API task retries outstanding deletes using the upload rows. Removal and replacement clear the old position. Physical deletion of a purchase receipt clears its foreign key. Voiding keeps evidence with the historical record. Clean staging objects and abandoned uploads after 30 minutes, allowing for in-flight transfers. An interrupted final write is covered by the pre-existing upload row.

Back up and restore PostgreSQL and Garage together. Verify that every active attachment resolves after a restore before resuming cleanup.
