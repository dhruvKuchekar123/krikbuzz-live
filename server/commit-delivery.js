// MongoDB 8 accepts writes to several collections in one command. All writes
// still belong to the simulator transaction, including its optimistic lock.
export async function persistDelivery(connection, session, saved, snapshot, frame, over, nextBallAt, writes = []) {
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
  // Settle picks in the same network round trip as the closing ball.
  const firstPick = operations.length
  for (const write of writes) operations.push({ namespace:namespace('predictions'), name:'updateMany', ...write })
  const result = await connection.getClient().bulkWrite(operations, {
    session, ordered:true, verboseResults:writes.length > 0
  })
  // A matched prediction must never mask a lost optimistic lock.
  const locked = writes.length ? result.updateResults.get(0)?.matchedCount === 1
    : result.matchedCount + result.upsertedCount === 3
  if (!locked || result.insertedCount !== 1) {
    throw new Error('Incomplete delivery transaction')
  }
  return writes.some((_,i) => result.updateResults.get(firstPick+i).modifiedCount > 0)
}
