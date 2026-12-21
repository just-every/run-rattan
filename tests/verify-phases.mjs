export default async function prepare({ phase, database, fixtures }) {
  if (phase === 'held' || phase.startsWith('blocked:')) {
    // Fresh synthetic programme per journey. Retain auth, door and audit.
    await (await database('DB')).prepare('DELETE FROM rattan_revisions').run()
  }
  fixtures.set('https://actions.invalid', [])
  return {}
}
