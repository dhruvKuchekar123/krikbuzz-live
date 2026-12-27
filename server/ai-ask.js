import { classify } from './ai-provider.js'
import { chaseInfo, scorecard } from './scoring.js'
import { playerName } from '../shared/teams.js'

const refusal = 'I can only answer questions from the stored match data.'
// Match the whole question so a name, time qualifier or instruction cannot
// silently change an overall statistic into an answer to a different question.
const questions = {
  SCORE: /^(?:(?:what is |what's )?(?:the )?(?:current |match )?score(?: now)?|score kya hai)$/,
  TOP_SCORER: /^(?:(?:(?:who is |who's )?(?:the )?(?:top scorer|leading run scorer|highest scorer|highest run scorer)|who (?:has )?scored the most runs)(?: so far| in (?:this|the) match)?|top scorer kaun hai|sabse zyada runs kisne banaye)$/,
  WICKETS: /^(?:(?:how many |total )?wickets(?: (?:have fallen|lost|down|so far))?|kitne wickets (?:gire|gaye))$/,
  SIXES: /^(?:(?:how many |total )?sixes(?: (?:so far|in the match|have been hit))?|kitne sixes lage)$/,
  FOURS: /^(?:how many |total )?fours(?: (?:so far|in the match|have been hit))?$/,
  BOUNDARIES: /^(?:how many |total )?boundaries(?: (?:so far|in the match|have been hit))?$/,
  RUN_RATE: /^(?:what is |what's )?(?:the )?(?:current )?run rate$/,
  REQUIRED_RATE: /^(?:what is |what's )?(?:the )?required (?:run )?rate$/,
  TARGET: /^(?:what is |what's )?(?:the )?(?:chase )?target$/,
  RUNS_NEEDED: /^(?:how many runs (?:are )?(?:needed|required)(?: to win)?|runs needed|runs required)$/,
  PARTNERSHIP: /^(?:what is |what's )?(?:the )?(?:current )?partnership$/,
  LAST_OVER: /^(?:last (?:completed )?over(?: runs)?|how many runs (?:were scored )?in the last (?:completed )?over|what happened (?:in the )?last over)$/
}

async function resolveIntent(question) {
  const normalized = question.trim().toLowerCase().replace(/[’]/g, "'").replace(/[?.!]+$/, '').trim().replace(/\s+/g, ' ')
  // An exact supported question already has one unambiguous meaning.
  const exact = Object.keys(questions).find(key => questions[key].test(normalized))
  if (exact) return exact

  // Let Gemini interpret conversational requests only within a bounded scope.
  // A model label cannot turn a named player, forecast or instruction into a stat.
  const polite = /^(?:please |can you |could you |please can you )?(?:tell me|show me|give me) (.+?)(?: please)?$/.exec(normalized)
  if (!polite) return null
  const allowed = Object.keys(questions).find(key => questions[key].test(polite[1]))
  if (!allowed) return null
  const label = await classify('Classify a request for a live cricket statistic. Use UNSUPPORTED for unrelated requests.',
    { question }, [allowed, 'UNSUPPORTED'])
  return label === allowed ? allowed : null
}

export async function answerQuestion(db, state, question) {
  const intent = await resolveIntent(question)
  if (!intent) return refusal
  const { runs, wickets, overs, runRate } = scorecard(state)
  switch (intent) {
    case 'SCORE': return state.battingTeam + ' are ' + runs + '/' + wickets + ' after ' + overs + ' overs.'
    case 'WICKETS': return wickets + ' wickets have fallen this innings.'
    case 'RUN_RATE': return runRate === null ? 'No legal deliveries yet.' : 'Current run rate is ' + runRate.toFixed(2) + '.'
    case 'REQUIRED_RATE': {
      const chase = chaseInfo(state)
      return chase ? 'Required run rate is ' + chase.requiredRate.toFixed(2) + '.' : 'There is no active chase.'
    }
    case 'PARTNERSHIP': return 'The current partnership is ' + state.partnership.runs + ' runs from ' + state.partnership.legalBalls + ' legal balls.'
    case 'TARGET': return state.target === null ? 'The chase target has not been set.' : 'The target is ' + state.target + '.'
    case 'RUNS_NEEDED': {
      const chase = chaseInfo(state)
      return chase ? chase.needed + ' runs needed from ' + chase.remaining + ' legal balls.' : 'There is no active chase.'
    }
    case 'LAST_OVER': {
      const last = await db.collection('overs').findOne({
        matchId: state.matchId, cycle: state.cycle, innings: state.innings,
        status: 'complete', lastSeq: { $lte: state.lastSeq }
      }, { sort: { over: -1 } })
      return last ? 'Over ' + last.over + ' yielded ' + last.runs + ' runs.' : 'No completed over this innings.'
    }
  }
  // The first innings is immutable once the chase starts. Pair it with the
  // captured current snapshot even if the simulator advances during inference.
  const cards = [state.batting]
  if (state.innings === 2) {
    const first = await db.collection('innings').findOne({ matchId: state.matchId, cycle: state.cycle, innings: 1 })
    if (!first) throw new Error('Missing first innings')
    cards.push(first.batting)
  }
  const batters = cards.flatMap(card => Object.entries(card))
  if (intent === 'TOP_SCORER') {
    if (!batters.length) return 'No batter has faced a delivery yet.'
    const max = Math.max(...batters.map(([, stats]) => stats.runs))
    const leaders = batters.filter(([, stats]) => stats.runs === max).map(([id]) => id).sort()
    return 'Top score is ' + max + ' runs by ' + leaders.map(playerName).join(', ') + '.'
  }
  const total = field => batters.reduce((sum, [, stats]) => sum + stats[field], 0)
  if (intent === 'SIXES') return total('sixes') + ' sixes this match.'
  if (intent === 'FOURS') return total('fours') + ' fours this match.'
  return total('fours') + ' fours and ' + total('sixes') + ' sixes this match.'
}
