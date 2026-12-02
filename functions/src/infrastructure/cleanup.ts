import type { Firestore, Query } from 'firebase-admin/firestore';

const CLEANUP_BATCH_SIZE = 50;

/** Evaluate expiration inside each transaction; a renewed lesson must survive cleanup. */
export async function deleteQueryInBatches(db: Firestore, query: Query): Promise<number> {
  let deleted = 0;
  while (true) {
    const count = await db.runTransaction(async (transaction) => {
      // Projection query (.select()) avoids downloading multi-hundred-KB rendered
      // SVG payloads while still re-evaluating the query predicate atomically.
      const snapshot = await transaction.get(query.select().limit(CLEANUP_BATCH_SIZE));
      snapshot.docs.forEach((document) => transaction.delete(document.ref));
      return snapshot.size;
    });
    deleted += count;
    if (count < CLEANUP_BATCH_SIZE) return deleted;
  }
}
