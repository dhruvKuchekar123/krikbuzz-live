import { EventEmitter } from 'node:events'

// One publisher per backend process. Only publish after a successful commit.
export const ballEvents = new EventEmitter()
