import type { ReactNode } from 'react'

export function PageHeading({ eyebrow, title, description, action }: {
  eyebrow: string
  title: string
  description: string
  action?: ReactNode
}) {
  return <div className="page-head"><div><p className="page-overline">{eyebrow}</p><h1>{title}</h1><p>{description}</p></div>{action}</div>
}
