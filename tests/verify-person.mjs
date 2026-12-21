export default async function join({ mail, request, origin }) {
  const link = mail.read().at(-1).text.match(/https:\/\/[^\s]+\/auth\/confirm\?token=[^\s]+/)[0]
  const url = new URL(link)
  if (url.origin !== origin || url.pathname !== '/auth/confirm') throw Error('Unexpected confirmation link')
  return request(origin + '/auth/confirm', { method: 'POST', redirect: 'manual',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ token: url.searchParams.get('token') }) })
}
