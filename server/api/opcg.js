import {
  OPCG_LIST_URL,
  buildCardListPayload,
  fetchHtml,
  parseSeriesCards,
  parseSeriesList,
} from '../utils/opcgScraper.js'

export default defineEventHandler(async event => {
  const storage = useStorage('db')
  const query = getQuery(event)
  const keys = await storage.getKeys()

  let uuid = query.uuid || getCookie(event, 'opcg_uuid')

  if (!uuid) {
    do {
      uuid = Math.random().toString(16).slice(2)
    } while (keys.includes(uuid))
  }

  setCookie(event, 'opcg_uuid', uuid, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
  })

  if (query.clear) {
    await storage.clear()
  }

  if (query.clear_list) {
    await storage.removeItem('opcg-list')
    await storage.removeItem('opcg-series')
  }

  const cached = await storage.getItem('opcg-list')

  if (cached?.meta?.series) {
    return cached
  }

  const list = await getList()

  let all = []

  for (const l of list) {
    const op = await getData(l.val, query.clear_list)
    all = all.concat(op.map(card => ({ ...card, series: l.val })))
  }

  const final = buildCardListPayload(all, list)

  await storage.setItem('opcg-list', final)

  return final
})

async function getList() {
  const storage = useStorage('db')

  const cached = await storage.getItem('opcg-series')

  if (cached) {
    return cached
  }

  const html = await fetchHtml(OPCG_LIST_URL)
  const list = parseSeriesList(html)

  await storage.setItem('opcg-series', list)

  return list
}

async function getData(series, clear) {
  const storage = useStorage('db')

  const cached = await storage.getItem(`opcg-${series}`)

  if (cached && !clear) {
    return cached
  }

  const html = await fetchHtml(`${OPCG_LIST_URL}?series=${series}`)
  const cards = parseSeriesCards(html)

  await storage.setItem(`opcg-${series}`, cards)

  return cards
}
