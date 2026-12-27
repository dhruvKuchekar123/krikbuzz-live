import { classify } from './ai-provider.js'
import { chaseInfo, scorecard } from './scoring.js'
import { playerName, teams } from '../shared/teams.js'

const refusal = 'I can only answer questions from the stored match data.'
const wicketLeader = [
  /^(?:who|which bowler|which player) (?:took|has taken|has|got|has got) (?:the )?(?:most|highest|maximum) (?:number of )?wickets$/,
  /^(?:who is |who's )?(?:the )?(?:leading|highest|top) wicket[ -]?taker$/,
  /^most wickets$/
]
const wicketLeaderHindi = [
  /^sabse (?:zyada|jyada|zada|jyaada|jada) wickets? (?:kisne|kis ne|kis bowler ne) (?:liye|li|lie|le liye|liya)(?: hai| hain)?$/,
  /^(?:kisne|kis bowler ne) sabse (?:zyada|jyada|zada|jada) wickets? (?:liye|li|lie)(?: hai| hain)?$/,
  /^most wickets kisne liye$/
]
const runQuestions = [
  /^how many runs (?:did|has|does) ([a-z]+(?: [a-z]+)?) (?:score|scored|make|made|have|get|got)$/,
  /^(?:what is |what's )?([a-z]+(?: [a-z]+)?)'s (?:score|runs|run tally)$/,
  /^(?:how many )?runs (?:by|for|scored by) ([a-z]+(?: [a-z]+)?)$/,
  /^([a-z]+(?: [a-z]+)?) (?:runs|score)$/
]
const runQuestionsHindi = [
  /^([a-z]+(?: [a-z]+)?) ne (?:ab tak )?kitne runs? (?:banaye|banaaye|banayein|banay|banaya|kiye|mare|maare|score kiye)(?: hai| hain| the)?$/,
  /^([a-z]+(?: [a-z]+)?) ke kitne runs?(?: hai| hain| hue)?$/,
  /^([a-z]+(?: [a-z]+)?) ka score (?:kya|kitna) hai$/
]

function playerQuery(text) {
  for (const pattern of runQuestions) {
    const match = pattern.exec(text)
    if (match) return { name: match[1], hindi: false }
  }
  for (const pattern of runQuestionsHindi) {
    const match = pattern.exec(text)
    if (match) return { name: match[1], hindi: true }
  }
}

function playerRuns(cards, query) {
  const { name, hindi } = query
  const matches = []
  for (const team of [cards[0].battingTeam, cards[0].bowlingTeam]) {
    const squad = teams[team]?.players ?? []
    squad.forEach((fullName, index) => {
      const lower = fullName.toLowerCase()
      if (lower === name || lower.split(' ').includes(name)) {
        matches.push({ fullName, id: team + '-' + String(index + 1).padStart(2, '0') })
      }
    })
  }
  if (!matches.length) return hindi ? 'Is match mein is naam ka player nahi mila.' : 'No player with that name is in this match.'
  if (matches.length > 1) {
    const names = matches.map(m => m.fullName).join(hindi ? ' ya ' : ' or ')
    return (hindi ? 'Kis player ki baat kar rahe ho, ' : 'Which player do you mean, ') + names + '?'
  }
  const { fullName, id } = matches[0]
  const stats = cards.find(card => card.batting[id])?.batting[id]
  if (!stats) return fullName + (hindi ? ' ka batting score abhi record nahi hua.' : ' has no batting figures recorded in this match.')
  if (hindi) return fullName + ' ne ' + stats.balls + (stats.balls === 1 ? ' ball mein ' : ' balls mein ') +
    stats.runs + (stats.runs === 1 ? ' run banaya.' : ' runs banaye.')
  return fullName + ' scored ' + stats.runs + (stats.runs === 1 ? ' run' : ' runs') +
    ' off ' + stats.balls + (stats.balls === 1 ? ' ball.' : ' balls.')
}

function mostWickets(cards, hindi) {
  const bowlers = cards.flatMap(card => Object.entries(card.bowling))
  const best = Math.max(0, ...bowlers.map(([, stats]) => stats.wickets))
  if (!best) return hindi ? 'Abhi tak kisi bowler ne wicket nahi liya.' : 'No bowler has taken a wicket yet.'
  const names = bowlers.filter(([, stats]) => stats.wickets === best).map(([id]) => playerName(id)).sort()
  const count = best + (best === 1 ? ' wicket' : ' wickets')
  if (names.length > 1) {
    return hindi ? names.join(' aur ') + ' top par hain. Sabne ' + count + (best === 1 ? ' liya.' : ' liye.')
      : names.join(' and ') + ' are tied for the lead with ' + count + ' each.'
  }
  return hindi ? names[0] + ' ne sabse zyada ' + count + (best === 1 ? ' liya.' : ' liye.')
    : names[0] + ' leads with ' + count + '.'
}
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

async function resolveIntent(question, normalized) {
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
  const normalized = question.trim().toLowerCase().replace(/[’]/g, "'").replace(/[?.!]+$/, '').trim().replace(/\s+/g, ' ')
  const text = normalized.replace(/^(?:please |can you |could you )?(?:tell me |show me |give me )?/, '')
    .replace(/^(?:is match mein |is match me |ab tak )/, '')
    .replace(/ (?:so far|in this match|in the match|ab tak|please)$/, '')
  const hindi = wicketLeaderHindi.some(pattern => pattern.test(text))
  const leader = hindi || wicketLeader.some(pattern => pattern.test(text))
  const query = Object.values(questions).some(pattern => pattern.test(text)) ? null : playerQuery(text)
  const intent = leader ? 'MOST_WICKETS' : query ? 'PLAYER_RUNS' : await resolveIntent(question, normalized)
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
  const cards = [state]
  if (state.innings === 2) {
    const first = await db.collection('innings').findOne({ matchId: state.matchId, cycle: state.cycle, innings: 1 })
    if (!first) throw new Error('Missing first innings')
    cards.push(first)
  }
  if (intent === 'PLAYER_RUNS') return playerRuns(cards, query)
  if (intent === 'MOST_WICKETS') return mostWickets(cards, hindi)
  const batters = cards.flatMap(card => Object.entries(card.batting))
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
