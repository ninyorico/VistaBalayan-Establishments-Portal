const DAY_MS = 86400000

const parseDate = (value) => {
  const text = String(value || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const date = new Date(`${text}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

const isoDate = (date) => date.toISOString().slice(0, 10)
const SUBMITTED_STATUSES = new Set(['pending', 'submitted', 'validated', 'approved'])

export const normalizeReportingMode = (establishment) => {
  const mode = String(establishment?.reporting_mode || establishment?.reportingMode || '').toLowerCase()
  return ['visitor', 'accommodation', 'both'].includes(mode) ? mode : null
}

export const supportsReportingService = (establishment, service) => {
  const mode = normalizeReportingMode(establishment)
  return mode === 'both' || mode === service
}

export const isEligibleEstablishment = (establishment, service) =>
  String(establishment?.status || '').toLowerCase() === 'active' && supportsReportingService(establishment, service)

export const countDueDays = (startDate, endDate, asOfDate = null) => {
  const start = parseDate(startDate)
  const end = parseDate(endDate)
  if (!start || !end || start > end) return 0
  const asOf = asOfDate ? parseDate(asOfDate) : null
  const effectiveEnd = asOf && asOf < end ? asOf : end
  if (start > effectiveEnd) return 0
  return Math.floor((effectiveEnd.getTime() - start.getTime()) / DAY_MS) + 1
}

export const calculateExpectedReportCount = (eligibleEstablishmentCount, startDate, endDate, asOfDate = null) => {
  const count = Math.max(0, Number(eligibleEstablishmentCount) || 0)
  return count > 0 ? count * countDueDays(startDate, endDate, asOfDate) : 0
}

export const calculateCoverage = ({ establishments = [], reports = [], startDate, endDate, service, asOfDate = null }) => {
  const eligible = establishments.filter((establishment) => isEligibleEstablishment(establishment, service))
  const eligibleIds = new Set(eligible.map((establishment) => String(establishment.id)))
  const expectedReports = calculateExpectedReportCount(eligible.length, startDate, endDate, asOfDate)
  const submittedKeys = new Set()
  const effectiveEndDate = asOfDate && parseDate(asOfDate) && parseDate(asOfDate) < parseDate(endDate)
    ? isoDate(parseDate(asOfDate))
    : String(endDate).slice(0, 10)
  const effectiveStartDate = String(startDate).slice(0, 10)
  for (const report of reports) {
    const establishmentId = String(report.establishment_id || '')
    const reportDate = String(report.report_date || '').slice(0, 10)
    const reportStatus = report.status == null ? null : String(report.status).toLowerCase()
    if (!eligibleIds.has(establishmentId) || !reportDate) continue
    if (reportStatus && !SUBMITTED_STATUSES.has(reportStatus)) continue
    if (reportDate < effectiveStartDate || reportDate > effectiveEndDate) continue
    submittedKeys.add(`${establishmentId}|${reportDate}`)
  }
  const submittedReports = submittedKeys.size
  const missingReports = Math.max(0, expectedReports - submittedReports)
  const coveragePercent = expectedReports > 0 ? Math.min(100, (submittedReports / expectedReports) * 100) : null
  return { eligibleEstablishmentCount: eligible.length, eligibleEstablishmentIds: [...eligibleIds], expectedReports, submittedReports, missingReports, coveragePercent }
}

export const buildDateRange = (startDate, endDate, asOfDate = null) => {
  const start = parseDate(startDate)
  const end = parseDate(endDate)
  if (!start || !end || start > end) return []
  const asOf = asOfDate ? parseDate(asOfDate) : null
  const effectiveEnd = asOf && asOf < end ? asOf : end
  const dates = []
  for (let cursor = new Date(start); cursor <= effectiveEnd; cursor.setTime(cursor.getTime() + DAY_MS)) dates.push(isoDate(cursor))
  return dates
}
