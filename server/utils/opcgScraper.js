import { load } from 'cheerio'

export const OPCG_LIST_URL = 'https://asia-tc.onepiece-cardgame.com/cardlist'
export const IMG_CDN_BASE = 'https://jw-assets.imgix.net/opcg-img'
export const SOURCE_IMG_BASE = 'https://asia-tc.onepiece-cardgame.com/images/cardlist/card'

const TYPE_MAP = {
  EVENT: '事件',
  CHARACTER: '角色',
  LEADER: '領航',
  STAGE: '舞台',
}

export async function fetchHtml(url) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`)
  }
  return await response.text()
}

export function parseSeriesList(html) {
  const $ = load(html)

  return [...$('.selectModal option')]
    .map(el => {
      const val = $(el).attr('value')
      const name = $(el).prop('textContent').replace('<br class="spInline">', '')
      return { val, name }
    })
    .filter(l => !!l.val)
}

export function parseSeriesCards(html) {
  const $ = load(html)

  const getContents = (el, target) => {
    return [...$(el).find(target).contents()].map(e => $(e).text().trim())
  }

  return $('.resultCol dl.modalCol')
    .map((i, el) => {
      const name = $(el).find('.cardName').text()
      const img = $(el)
        .find('img')
        .data('src')
        .replace(/^\.\.\/images\/cardlist\/card/, IMG_CDN_BASE)
      const info = $(el)
        .find('.infoCol')
        .children()
        .map((i, el) => $(el).text())
        .toArray()
      const cost = getContents(el, '.cost')
      const color = getContents(el, '.color')[1].split('/')
      const block = getContents(el, '.block')[1]
      const attr = $(el).find('.attribute').find('img').prop('alt')?.split('/') || '-'
      const feature = getContents(el, '.feature')[1].split('/')
      const power = getContents(el, '.power')[1]
      const counter = getContents(el, '.counter')[1]
      const effect = getContents(el, '.text').filter(Boolean)
      effect.shift()
      const trigger = getContents(el, '.trigger')[1] || '-'
      const get = getContents(el, '.getInfo')
      get.shift()

      const match = effect
        .map(e => {
          const m = e.matchAll(/(?<=【)[^】【]*(?=】)/g)
          return [...m].map(i => i[0])
        })
        .flat()

      const [num, rare, type] = info

      return {
        name,
        img,
        num,
        rare,
        type: TYPE_MAP[type.replace('事件　', 'EVENT')],
        cost,
        attr,
        feature,
        color: color.reduce((c, i) => {
          i = i.replace('黄', '黃')
          if (i.length > 1) {
            c.push(i[0])
            c.push(i[1])
          } else {
            c.push(i)
          }

          return c
        }, []),
        block,
        power: power.replace('-', '0'),
        counter: counter.replace('-', '0'),
        effect,
        trigger,
        get,
        match: match.map(e => e.replace('咚‼×1', '咚!!×1').replace('咚‼×2', '咚!!×2')),
      }
    })
    .toArray()
}

export function buildCardListPayload(all, seriesList = []) {
  // Deep-clone items before grouping so callers can safely reuse raw card arrays
  const res = group(structuredClone(all))

  const types = getMeta(res, 'type')
  const features = getMeta(res, 'feature')
  const attr = getMeta(res, 'attr').filter(f => f !== '-')
  const colors = getMeta(res, 'color')
  const block = getMeta(res, 'block')
  const power = getMeta(res, 'power')
  const counter = getMeta(res, 'counter')
  const rare = [...new Set(res.map(f => f.rare).flat())].sort((a, b) =>
    a.localeCompare(b, 'zh-hant', { numeric: true }),
  )
  const match = getMeta(res, 'match').filter(f => f !== 'ダブルアタック')
  const get = [...new Set(res.map(f => f.get).flat())].sort((a, b) =>
    a.localeCompare(b, 'zh-hant', { numeric: true }),
  )
  const life = getMeta2(res, '生命值')
  const cost = getMeta2(res, '費用')
  const alt = res.filter(f => f.alt).map(f => f.data.num)

  return {
    meta: {
      types,
      life,
      cost,
      alt,
      get,
      series: seriesList,
      colors,
      block,
      power,
      counter,
      rare,
      match,
      features,
      attr,
    },
    data: res,
  }
}

export function getImageFilename(imgUrl) {
  return imgUrl.split('/').pop().replace(/\?.*/, '')
}

export function getSourceImageUrl(imgUrl) {
  if (imgUrl.startsWith(IMG_CDN_BASE)) {
    return SOURCE_IMG_BASE + imgUrl.slice(IMG_CDN_BASE.length)
  }
  return imgUrl
    .replace(/asia-hk/, 'asia-tc')
    .replace(/^\.\./, 'https://asia-tc.onepiece-cardgame.com')
}

function group(all) {
  const grouped = all.reduce((carry, item) => {
    const alt = /\(異圖卡\)/.test(item.name) || /_p\d+\./i.test(getImageFilename(item.img))

    item.name = item.name.replace('(異圖卡)', '')
    const key = item.num

    item.get = item.get.join(', ')

    carry[key] ??= {}
    carry[key].img ??= []
    carry[key].alt ??= []

    carry[key].get ??= new Set()
    carry[key].series ??= new Set()

    carry[key].alt.push(alt)
    carry[key].img.push([item.img, item.get, alt || item.rare === 'SP卡', item.rare])
    carry[key].get.add(item.get)
    if (item.series) {
      carry[key].series.add(item.series)
    }

    delete item.img
    delete item.get
    delete item.series
    carry[key].data = item

    return carry
  }, {})

  return Object.values(grouped).map(g => {
    g.get = [...g.get]
    g.series = [...g.series]

    let [key, val] = g.data.cost
    val = val.replace('-', '0')
    g.data.cost = [key, val]

    g.sp = g.img.some(i => i[3] === 'SP卡')
    g.alt = g.alt.some(Boolean) || g.sp
    g.rare = [...new Set(g.img.map(i => i[3]).flat())]

    const rareIndex = g.rare.indexOf('SP卡')

    if (rareIndex !== -1) {
      g.rare.splice(rareIndex, 1)
      g.rare.push('SP卡')
    }

    g.noInfo = g.data.trigger === '-' && g.data.effect.every(e => e === '-')

    g.img = [...g.img].sort((a, b) => {
      const endA = a[0].split('/').pop().split('_')
      const endB = b[0].split('/').pop().split('_')

      if (endA.length !== endB.length) {
        return endA.length - endB.length
      }

      return a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' })
    })

    delete g.data.rare

    return g
  })
}

function getMeta(list, key, locale = 'zh-hant') {
  return [...new Set(list.map(f => f.data[key]).flat())].sort((a, b) =>
    a.localeCompare(b, locale, { numeric: true }),
  )
}

function getMeta2(list, key) {
  return [...new Set(list.filter(f => f.data.cost[0] === key).map(f => f.data.cost[1]))].sort(
    (a, b) => a.localeCompare(b, undefined, { numeric: true }),
  )
}
