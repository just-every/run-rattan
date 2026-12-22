// Quillnest is invented. It sells a rota tool and has run a partner programme in Rewardful since 2029.
// This file is the company itself: its people, settings, customers and habits. Nothing here is a real
// person, account or export. Every run gives the same company.
const day = 86_400_000
export const at = value => new Date(value).toISOString()
export const plus = (instant, days) => at(Date.parse(instant) + days * day)
export const cutoff = '2031-10-31T23:59:59.999Z'
export const exportedAt = '2031-11-01T08:00:00.000Z'

export function random(seed) {
  let state = seed
  return () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648 }
}
export function ids(seed) {
  const next = random(seed), hex = n => Array.from({ length: n }, () => Math.floor(next() * 16).toString(16)).join('')
  return { uuid: () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`, token: n => hex(n) }
}

export const campaigns = {
  standard: { name: 'Standard affiliates', percent: 20, months: 12, max: null, window: 60, due: 30, minimum: 5000, default: true, created: '2029-03-04T10:12:31.114Z' },
  creators: { name: 'Creators', percent: 30, months: 12, max: null, window: 90, due: 30, minimum: 2500, default: false, created: '2030-01-15T09:00:02.870Z' },
  reviews: { name: 'Review sites', flat: 7500, months: null, max: 1, window: 60, due: 45, minimum: 0, default: false, created: '2030-06-01T13:45:55.003Z' },
}

const people = `Zoë Müller|José Núñez|Łukasz Żak|Priya Raman|Tomás Ó Briain|Anaïs Lefèvre|Søren Kjær|Chloé D'Aubigné|Ngọc Trần|İpek Yıldız
Marta Oliveira|Ben Archer|Dana Whitlock|Hugo Stern|Ines Falk|Owen Pryce|Ruth Calder|Sami Laine|Tara Voss|Uri Shalev
Vera Lindqvist|Wade Mercer|Xenia Pappas|Yara Haddad|Zane Holloway|Alma Reyes|Bruno Keller|Cora Finch|Dev Malhotra|Elsa Brandt
Finn Gallagher|Greta Moss|Hana Suzuki|Ivor Penn|Jade Okafor|Kai Lindgren|Lena Fischer|Milo Santos|Nora Bright|Otis Grange
Pia Rossi|Quinn Harlow|Rafa Molina|Sara Beck|Theo Marsh|Una Doyle|Vik Desai|Willa Stone|Yusuf Demir|Zara Khan
Adam Frost|Bea Lang|Carl Nyberg|Dora Pike|Eli Novak|Fay Turner|Gus Hart|Holly Reed|Ian|Rota Reviews`.split(/[|\n]/)

const plain = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ø/g, 'o')
  .replace(/æ/g, 'ae').replace(/ı/g, 'i').toLowerCase()

// Set in the company's Rewardful account and in its people's heads, on 1 November 2031.
export const habits = [
  'Maya runs the programme. On the 1st she opens the Due tab. On the 5th she pays everyone by PayPal or Wise and marks each payout paid.',
  'Partners get an email for each new commission unless they switched it off. They look at their own dashboard for clicks and earnings.',
  'A partner below the payout minimum rolls over to the next month.',
  'Maya voids the commission when a partner refers their own business.',
  'Finance keeps a monthly partner sheet from Stripe. It uses New York dates.',
  'Partners write to Maya when a customer is missing. She checks the coupon in Stripe and answers within two days.',
]
// None of this is in any Rewardful list.
export const inbox = {
  noContact: [
    { name: 'Dana Whitlock', evidence: 'inbox/2031-06-11-whitlock-no-more-email' },
    { name: 'Ivor Penn', evidence: 'inbox/2031-08-02-penn-stop-writing' },
  ],
  dispute: { from: 'Priya Raman', about: 'Alder & Voss', code: 'PRIYA20', evidence: 'inbox/2031-10-28-raman-alder-voss', receivedAt: '2031-10-28T14:20:00.000Z' },
}

function partners() {
  const make = ids(7), next = random(11)
  return people.map((name, i) => {
    const campaign = i >= 54 ? 'reviews' : i % 4 === 1 ? 'creators' : 'standard'
    const token = plain(name).split(' ')[0].replace(/[^a-z]/g, '') + (['rota'].includes(plain(name).split(' ')[0]) ? 'reviews' : '')
    const [first, ...rest] = name.split(' ')
    return {
      name, first, last: rest.join(' ') || null, id: make.uuid(), campaign, token, email: `${token}@partners${i}.example`,
      created: at(Date.parse('2030-09-01T00:00:00Z') + Math.floor(next() * 80 * day)),
      state: name === 'Wade Mercer' || name === 'Gus Hart' ? 'disabled' : name === 'Milo Santos' ? 'suspicious' : 'active',
      notify: next() > 0.2, link: make.uuid(),
      // Some partners have a second address or a checkout code. One code was retired.
      extraLink: ['Zoë Müller', 'Ben Archer'].includes(name) ? { id: make.uuid(), token: token + '-newsletter' } : null,
      coupons: ['Zoë Müller', 'Priya Raman', 'José Núñez', 'Cora Finch', 'Theo Marsh', 'Rota Reviews'].includes(name)
        ? [{ id: make.uuid(), token: token.toUpperCase() + '20', promo: 'promo_' + make.token(8) }] : [],
      retired: name === 'Priya Raman' ? { id: make.uuid(), token: 'SPRING30', promo: 'promo_' + make.token(8) } : null,
    }
  })
}

// A payment keeps the billing tool's own ID. Refunds have dates in billing. Rewardful keeps only the total.
function customers(list) {
  const make = ids(23), next = random(31)
  const active = list.filter(partner => partner.state !== 'disabled' && partner.name !== 'Ian')
  const rows = []
  const add = (name, partner, start, price, extra = {}) => {
    const id = 'cus_' + make.token(12), payments = []
    const yearly = price > 100_000
    for (let n = 0; n < (yearly ? 1 : 11); n++) {
      const date = new Date(start)
      date.setUTCMonth(date.getUTCMonth() + n)
      if (date.toISOString() > exportedAt) break
      payments.push({ id: 'ch_' + make.token(16), at: date.toISOString(), cents: price, tax: extra.tax ? Math.round(price * 0.2) : 0, refunds: [] })
    }
    const row = { id, name, email: `accounts@${plain(name).replace(/[^a-z]+/g, '-')}.example`, partner, clicked: plus(start, -Math.floor(2 + next() * 20)), payments, ...extra }
    rows.push(row)
    return row
  }
  for (let i = 0; i < 96; i++) {
    const partner = active[Math.floor(next() ** 1.4 * active.length)]
    const start = at(Date.parse('2030-12-20T00:00:00Z') + Math.floor(next() * 310 * day))
    add(`Customer ${String(i + 1).padStart(3, '0')} Ltd`, partner, start, [4900, 4900, 19900, 199000][Math.floor(next() * 4)], { tax: next() < 0.3 })
  }
  const by = name => list.find(partner => partner.name === name)
  add('Alder & Voss', by('Tomás Ó Briain'), '2031-08-10T15:30:00.000Z', 19900)
  add('Café Señor Ñandú', by('Zoë Müller'), '2031-10-12T09:05:00.000Z', 19900)
  add('Harlow Rotas', by('Quinn Harlow'), '2031-09-02T11:00:00.000Z', 4900, { ownBusiness: true })
  add('Midnight Bakery', by('Ben Archer'), '2031-09-01T02:40:00.000Z', 19900)
  add('Gus Hart Client', by('Gus Hart'), '2031-06-14T08:00:00.000Z', 4900)
  const paid = name => rows.find(row => row.name === name).payments
  // Refunded inside the refund window, part of a payment. The commission was cut while still pending.
  paid('Café Señor Ñandú')[0].refunds.push({ id: 're_' + make.token(16), at: '2031-10-20T10:00:00.000Z', cents: 4975 })
  // Refunded long after the commission was paid out. Rewardful left the commission alone.
  const old = rows.find(row => row.partner.campaign === 'standard' && row.payments[0].at < '2031-05-01' && row.payments.length > 4)
  old.payments[0].refunds.push({ id: 're_' + make.token(16), at: '2031-09-18T12:00:00.000Z', cents: old.payments[0].cents, late: true })
  return rows
}

export function company() {
  const affiliates = partners()
  const accounts = customers(affiliates)
  const commissions = []
  for (const customer of accounts) {
    const { partner } = customer, plan = campaigns[partner.campaign]
    customer.payments.forEach((payment, n) => {
      if (plan.max && n >= plan.max) return
      const kept = payment.cents - payment.refunds.filter(refund => !refund.late).reduce((sum, refund) => sum + refund.cents, 0)
      commissions.push({
        customer, partner, payment, amount: plan.flat ?? Math.round(kept * plan.percent / 100),
        dueAt: plus(payment.at, plan.due), voided: !!customer.ownBusiness, paidAt: null,
      })
    })
  }
  // The monthly run on the 5th takes what was due by the end of the month before, if it reaches the minimum.
  const payouts = []
  for (let month = 0; month < 11; month++) {
    const closes = at(Date.UTC(2031, month, 1) - 1), pays = at(Date.UTC(2031, month, 5, 15, 4, 9))
    for (const partner of affiliates) {
      const items = commissions.filter(row => row.partner === partner && !row.voided && !row.paidAt && row.dueAt <= closes)
      const amount = items.reduce((sum, row) => sum + row.amount, 0)
      if (!amount || amount < campaigns[partner.campaign].minimum) continue
      const settled = pays < cutoff
      if (settled) for (const item of items) item.paidAt = pays
      payouts.push({ partner, items, amount, createdAt: at(Date.parse(closes) + 3_600_001), paidAt: settled ? pays : null })
    }
  }
  return { affiliates, accounts, commissions, payouts }
}

// What finance knows without Rewardful: Stripe payments, the bank and its own arithmetic. By UTC or New York month.
export function financeSheet({ affiliates, commissions }, newYork = false) {
  const month = instant => plus(instant, newYork ? -4 / 24 : 0).slice(0, 7)
  const periods = new Map(), balances = []
  const row = (partner, instant) => {
    const key = partner.id + month(instant)
    if (!periods.has(key)) periods.set(key, { partnerId: partner.id, period: month(instant), sales: 0, renewals: 0, refunds: 0, revenueCents: 0, entries: 0, commissionCents: 0, settlements: 0, settledCents: 0 })
    return periods.get(key)
  }
  for (const { customer, partner, payment, amount, voided, paidAt } of commissions) {
    if (payment.at > cutoff) continue
    const sold = row(partner, payment.at)
    sold[payment === customer.payments[0] ? 'sales' : 'renewals']++
    sold.revenueCents += payment.cents
    for (const refund of payment.refunds) { const back = row(partner, refund.at); back.refunds++; back.revenueCents -= refund.cents }
    if (voided) continue
    sold.entries++
    sold.commissionCents += amount
    if (paidAt) { const out = row(partner, paidAt); out.settlements++; out.settledCents += amount }
  }
  for (const partner of affiliates) {
    const own = commissions.filter(item => item.partner === partner && !item.voided && item.payment.at <= cutoff)
    const total = rows => rows.reduce((sum, item) => sum + item.amount, 0)
    balances.push({ partnerId: partner.id, dueCents: total(own.filter(item => !item.paidAt && item.dueAt <= cutoff)),
      pendingCents: total(own.filter(item => item.dueAt > cutoff)), providerHeldCents: 0, settledCents: total(own.filter(item => item.paidAt)), unresolvedReceipts: 0 })
  }
  return { periods: [...periods.values()], balances }
}
