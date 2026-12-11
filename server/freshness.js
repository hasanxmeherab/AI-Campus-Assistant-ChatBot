function validDate(value) {
  if (value === null) return true
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function normalizeFreshness(record = {}) {
  const tracked = ['verified_at', 'valid_until', 'source_url'].some((key) => Object.hasOwn(record, key))
  if (!tracked) return {}
  const verified_at = record.verified_at ?? null
  const valid_until = record.valid_until ?? null
  const source_url = record.source_url ?? null
  if (!validDate(verified_at) || !validDate(valid_until) ||
      (source_url !== null && (typeof source_url !== 'string' || !source_url.startsWith('https://') || !URL.canParse(source_url)))) {
    throw new Error('Freshness dates must be valid YYYY-MM-DD values and source URLs must use HTTPS.')
  }
  return { verified_at, valid_until, source_url }
}

export function appendFreshnessWarning(result, now = new Date()) {
  if (!result?.answer || !Array.isArray(result.sources)) return result
  const today = now.toISOString().slice(0, 10)
  const staleSources = result.sources.filter((source) =>
    (Object.hasOwn(source, 'verified_at') || Object.hasOwn(source, 'valid_until')) &&
    (!source.verified_at || (source.valid_until && source.valid_until < today)),
  )
  if (!staleSources.length) return result
  const urls = [...new Set(staleSources.map(({ source_url, links }) => source_url || links?.[0]).filter(Boolean))]
  const reference = urls.length ? `: ${urls.join(', ')}` : '.'
  const warning = `This information may be outdated; please confirm it on the official DIU website${reference}`
  return { ...result, answer: `${result.answer}\n\n${warning}` }
}
