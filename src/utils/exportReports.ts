import Papa from 'papaparse'

function sanitizeCsvCell(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trimStart()
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${value}`
  }
  return value
}

export function exportRowsToCsv(
  rows: Array<Record<string, unknown>>,
  fileName: string,
): void {
  const sanitized = rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, sanitizeCsvCell(value)]),
    ),
  )
  const csv = Papa.unparse(sanitized)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

export interface PdfReportSection {
  title: string
  columns: string[]
  rows: Array<Array<string | number>>
}

export async function exportMunicipalPdfReport(input: {
  title: string
  subtitle: string
  fileName: string
  summaryPairs: Array<[string, string | number]>
  sections: PdfReportSection[]
}): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
  doc.setFillColor(10, 122, 75)
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 72, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(17)
  doc.text('CleanCity · Smart Municipal Waste Management', 40, 34)
  doc.setFontSize(10)
  doc.text(`${input.title} · ${input.subtitle}`, 40, 54)

  doc.setTextColor(15, 36, 25)
  let cursorY = 96

  if (input.summaryPairs.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      head: [['Metric', 'Value']],
      body: input.summaryPairs.map(([label, val]) => [label, String(val)]),
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [10, 122, 75], textColor: 255 },
      margin: { left: 40, right: 40 },
    })
    cursorY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      cursorY
    cursorY += 20
  }

  for (const section of input.sections) {
    if (cursorY > doc.internal.pageSize.getHeight() - 120) {
      doc.addPage()
      cursorY = 48
    }
    doc.setFontSize(12)
    doc.setTextColor(10, 122, 75)
    doc.text(section.title, 40, cursorY)
    cursorY += 10

    autoTable(doc, {
      startY: cursorY,
      head: [section.columns],
      body: section.rows.length
        ? section.rows.map((row) => row.map((cell) => String(cell)))
        : [['No records available for this section']],
      styles: { fontSize: 8.5, cellPadding: 4 },
      headStyles: { fillColor: [15, 36, 25], textColor: 255 },
      margin: { left: 40, right: 40 },
    })

    cursorY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      cursorY
    cursorY += 24
  }

  doc.setFontSize(8)
  doc.setTextColor(100, 116, 139)
  doc.text(
    `Generated ${new Date().toLocaleString()} · Verified Supabase Records`,
    40,
    doc.internal.pageSize.getHeight() - 24,
  )

  doc.save(input.fileName.endsWith('.pdf') ? input.fileName : `${input.fileName}.pdf`)
}
