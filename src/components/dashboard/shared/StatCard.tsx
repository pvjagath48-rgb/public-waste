import { Card } from '../../ui/Card.tsx'

interface StatCardProps {
  label: string
  value: number | string
  tone?: string
  hint?: string
}

export function StatCard({ label, value, tone = 'text-ink', hint }: StatCardProps) {
  return (
    <Card className="p-4">
      <p className="text-muted text-xs">{label}</p>
      <p className={`font-display mt-2 text-2xl font-semibold ${tone}`}>{value}</p>
      {hint && <p className="text-muted mt-1 text-[0.7rem]">{hint}</p>}
    </Card>
  )
}
