// Fictional squads. Positions match the stable player IDs in stored deliveries.
export const teams = {
  IND: { name: 'India', players: [
    'Arjun Mehta', 'Kabir Rao', 'Dev Malhotra', 'Ishaan Joshi', 'Rohan Iyer', 'Manav Gill',
    'Ayaan Shah', 'Neel Kapoor', 'Varun Nair', 'Pranav Sen', 'Dhruv Patil'
  ] },
  AUS: { name: 'Australia', players: [
    'Jack Mercer', 'Owen Hartley', 'Liam Foster', 'Finn Bennett', 'Max Keating', 'Ethan Lawson',
    'Cooper Blake', 'Josh Wilder', 'Sam Ryder', 'Luke Abbott', 'Toby Clarke'
  ] },
  ENG: { name: 'England', players: [
    'Harry Fletcher', 'Alfie Wells', 'Ben Ashford', 'Theo Palmer', 'Tom Whitby', 'Joe Sutton',
    'Oliver Kent', 'Charlie Brooks', 'George Ellis', 'James Hadley', 'Will Archer'
  ] },
  NZ: { name: 'New Zealand', players: [
    'Leo Turner', 'Tom Flynn', 'Noah Walsh', 'Sam Reid', 'Caleb Morgan', 'Oscar Page',
    'Ben Kauri', 'Felix Grant', 'Henry Dale', 'Archie King', 'Dylan Wood'
  ] },
  SA: { name: 'South Africa', players: [
    'Ryan Botha', 'Sipho Nkosi', 'Dane Meyer', 'Evan Jacobs', 'Thabo Zulu', 'Luca Steyn',
    'Andre Venter', 'Jaco Smith', 'Lwazi Dube', 'Keegan Basson', 'Ruan Nel'
  ] },
  PAK: { name: 'Pakistan', players: [
    'Zain Mirza', 'Hamza Rafiq', 'Faraz Khan', 'Saad Malik', 'Adeel Qureshi', 'Bilal Noor',
    'Imran Bashir', 'Haris Ali', 'Omar Farooq', 'Raza Javed', 'Fahad Iqbal'
  ] }
}

export function playerName(id) {
  const [team, position] = id.split('-')
  return teams[team]?.players?.[Number(position) - 1] ?? id
}

const fixtures = [
  ['IND','AUS'], ['ENG','NZ'], ['SA','PAK'],
  ['AUS','ENG'], ['NZ','SA'], ['PAK','IND'],
  ['AUS','NZ'], ['ENG','PAK'], ['IND','SA'],
  ['PAK','AUS'], ['NZ','IND'], ['SA','ENG'],
  ['NZ','PAK'], ['IND','ENG'], ['AUS','SA']
]

export function nextFixture(state) {
  const previous = fixtures.findIndex(pair =>
    pair.includes(state.battingTeam) && pair.includes(state.bowlingTeam))
  const [battingTeam, bowlingTeam] = fixtures[(previous + 1) % fixtures.length]
  return { battingTeam, bowlingTeam }
}
