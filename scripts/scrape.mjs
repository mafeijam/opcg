import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { finished } from 'node:stream/promises'
import {
  OPCG_LIST_URL,
  buildCardListPayload,
  fetchHtml,
  getImageFilename,
  getSourceImageUrl,
  parseSeriesCards,
  parseSeriesList,
} from '../server/utils/opcgScraper.js'

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..')
const DATA_DIR = path.join(PROJECT_ROOT, '.data')
const DEFAULT_IMG_DIR = path.join(PROJECT_ROOT, 'img')
// Promo and limited product series are updated in place under the same IDs
const MUTABLE_SERIES = new Set(['554801', '554901'])

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function parseArgs(argv) {
  const opts = {
    refresh: false,
    cardsOnly: false,
    imagesOnly: false,
    series: null,
    imgDir: process.env.OPCG_IMG_DIR || DEFAULT_IMG_DIR,
    delay: 1000,
    help: false,
  }

  for (const arg of argv) {
    if (arg === '--refresh' || arg === '--force') {
      opts.refresh = true
    } else if (arg === '--cards-only') {
      opts.cardsOnly = true
    } else if (arg === '--images-only') {
      opts.imagesOnly = true
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true
    } else if (arg.startsWith('--series=')) {
      opts.series = arg.slice('--series='.length)
    } else if (arg.startsWith('--img-dir=')) {
      opts.imgDir = path.resolve(arg.slice('--img-dir='.length))
    } else if (arg.startsWith('--delay=')) {
      const parsed = Number(arg.slice('--delay='.length))
      if (!Number.isNaN(parsed) && parsed >= 0) {
        opts.delay = parsed
      }
    }
  }

  return opts
}

function readDataItem(key) {
  const filePath = path.join(DATA_DIR, key)
  if (!fs.existsSync(filePath)) {
    return null
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeDataItem(key, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const filePath = path.join(DATA_DIR, key)
  fs.writeFileSync(filePath, JSON.stringify(value))
}

async function scrapeCards({ refresh, series: targetSeries }) {
  console.log(`Fetching series list from ${OPCG_LIST_URL}...`)
  const seriesHtml = await fetchHtml(OPCG_LIST_URL)
  const seriesList = parseSeriesList(seriesHtml)
  writeDataItem('opcg-series', seriesList)
  console.log(`Saved ${seriesList.length} series to .data/opcg-series`)

  let all = []

  for (const series of seriesList) {
    const key = `opcg-${series.val}`
    const shouldFetch = refresh || targetSeries === series.val || MUTABLE_SERIES.has(series.val)
    let cards = shouldFetch ? null : readDataItem(key)

    if (!cards) {
      console.log(`Scraping series ${series.val} (${series.name})...`)
      const html = await fetchHtml(`${OPCG_LIST_URL}?series=${series.val}`)
      cards = parseSeriesCards(html)
      writeDataItem(key, cards)
      console.log(`  Saved ${cards.length} cards to .data/${key}`)
    }

    all = all.concat(cards.map(card => ({ ...card, series: series.val })))
  }

  const payload = buildCardListPayload(all, seriesList)
  writeDataItem('opcg-list', payload)
  console.log(
    `Saved ${payload.data.length} grouped cards (${all.length} total variants) to .data/opcg-list`,
  )

  return { all, payload }
}

function collectImageUrlsFromData() {
  const list = readDataItem('opcg-list')
  if (list?.data) {
    return list.data.flatMap(card => card.img.map(entry => entry[0]))
  }

  const seriesList = readDataItem('opcg-series') || []
  const urls = []
  for (const series of seriesList) {
    const cards = readDataItem(`opcg-${series.val}`) || []
    for (const card of cards) {
      if (card.img) {
        urls.push(card.img)
      }
    }
  }
  return urls
}

async function downloadFile(url, outputPath) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`)
  }

  const tempPath = `${outputPath}.tmp`
  try {
    const stream = Readable.fromWeb(response.body)
    const writeStream = fs.createWriteStream(tempPath)
    await finished(stream.pipe(writeStream))
    fs.renameSync(tempPath, outputPath)
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath)
    }
    throw err
  }
}

async function downloadImages(imgUrls, { imgDir, delay }) {
  fs.mkdirSync(imgDir, { recursive: true })

  // Deduplicate by filename while keeping the source URL
  const uniqueImages = new Map()
  for (const url of imgUrls) {
    const filename = getImageFilename(url)
    if (filename && !uniqueImages.has(filename)) {
      uniqueImages.set(filename, getSourceImageUrl(url))
    }
  }

  console.log(`Checking ${uniqueImages.size} unique images in ${imgDir}...`)

  let downloaded = 0
  let skipped = 0
  let failed = 0

  for (const [filename, sourceUrl] of uniqueImages) {
    const outputPath = path.join(imgDir, filename)

    if (fs.existsSync(outputPath)) {
      skipped++
      continue
    }

    try {
      await downloadFile(sourceUrl, outputPath)
      downloaded++
      console.log(`Downloaded [${downloaded}] ${filename}`)
    } catch (err) {
      failed++
      console.error(`Failed ${filename} (${sourceUrl}): ${err.message}`)
    }

    if (delay > 0) {
      await sleep(delay)
    }
  }

  console.log(`Images done: ${downloaded} downloaded, ${skipped} already existed, ${failed} failed`)
}

function printHelp() {
  console.log(`Usage: node scripts/scrape.mjs [options]

Options:
  --refresh, --force   Re-scrape series list and all series data (ignores cached .data/opcg-*)
  --series=<id>        Re-scrape only the specified series ID and rebuild .data/opcg-list
  --cards-only         Only scrape card data into .data/ (skip image downloads)
  --images-only        Only download missing images from existing .data/ files
  --img-dir=<path>     Image output directory (default: ${DEFAULT_IMG_DIR})
  --delay=<ms>         Delay in ms between image downloads (default: 1000)
  -h, --help           Show this help message`)
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))

  if (opts.help) {
    printHelp()
    return
  }

  let imgUrls = []

  if (!opts.imagesOnly) {
    const { payload } = await scrapeCards(opts)
    imgUrls = payload.data.flatMap(card => card.img.map(entry => entry[0]))
  } else {
    imgUrls = collectImageUrlsFromData()
    if (imgUrls.length === 0) {
      throw new Error('No card data found in .data/. Run without --images-only first.')
    }
  }

  if (!opts.cardsOnly) {
    await downloadImages(imgUrls, opts)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
