export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const progress = max > 0 ? Math.min(Math.max(value / max * 100, 0), 100) : 0
  return <div className="progress-track" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}><span style={{ width: `${progress}%` }} /></div>
}
