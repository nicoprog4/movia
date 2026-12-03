export function MetricCard({ label, value, detail, icon, tone = 'green' }: {
  label: string
  value: string
  detail: string
  icon: string
  tone?: 'green' | 'gold' | 'lilac' | 'blue'
}) {
  return <article className="metric-card"><div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`} aria-hidden="true">{icon}</span></div><div className="metric-number">{value}</div><div className="metric-foot">{detail}</div></article>
}
