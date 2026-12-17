import QRCode from 'qrcode'

export { buildBinReportUrl, extractBinCodeFromQrPayload } from './qrPayload.ts'

export async function generateBinQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    margin: 2,
    width: 320,
    color: { dark: '#0f2419', light: '#ffffff' },
  })
}
