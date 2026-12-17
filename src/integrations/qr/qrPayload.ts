export function extractBinCodeFromQrPayload(rawText: string): string {
  const trimmed = rawText.trim()
  try {
    const parsed = new URL(trimmed)
    const binParam = parsed.searchParams.get('bin') ?? parsed.searchParams.get('token')
    if (binParam) return binParam.trim()
  } catch {
    // Plain bin code string
  }
  return trimmed
}

export function buildBinReportUrl(
  origin: string,
  binCode: string,
  qrToken?: string,
): string {
  const tokenOrCode = qrToken || binCode
  return `${origin.replace(/\/+$/, '')}/report?bin=${encodeURIComponent(tokenOrCode)}`
}
