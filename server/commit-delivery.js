// MongoDB 8 accepts writes to several collections in one command. All writes
// still belong to the simulator transaction, including its optimistic lock.
export async function persistDelivery(connection, session, saved, snapshot, frame, over, nextBallAt) {
  const { matchId, cycle, innings } = frame
  const identity = { matchId, cycle, innings }
  const namespace = collection => connection.db.databaseName + '.' + collection
  const operations = [
    { namespace: namespace('matches'), name: 'replaceOne',
      filter: { _id: matchId, lastSeq: saved.lastSeq, stateVersion: saved.stateVersion ?? null },
      replacement: { ...snapshot, nextBallAt } },
    { namespace: namespace('balls'), name: 'insertOne', document: { ...frame } },
    { namespace: namespace('innings'), name: 'replaceOne',
      filter: identity, replacement: snapshot, upsert: true },
    { namespace: namespace('overs'), name: 'updateOne', filter: { ...identity, over: over.number },
      update: { $set: over }, upsert: true },
  ]
  const result = await connection.getClient().bulkWrite(operations, { session, ordered: true })
  // Exactly three updates must match or upsert, including the snapshot lock.
  if (result.matchedCount + result.upsertedCount !== 3 || result.insertedCount !== 1) {
    throw new Error('Incomplete delivery transaction')
  }
}
