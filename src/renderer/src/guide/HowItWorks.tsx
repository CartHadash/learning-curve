import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { HOW } from './pages'

/** Settings › Guide › How it works: one short titled paragraph per part of the app. */
export function HowItWorks(): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="guide-page">
      {HOW.map((part) => (
        <section key={part} className="guide-part">
          <h2>{t(`guide.how.${part}.title`)}</h2>
          <p>{t(`guide.how.${part}.body`)}</p>
        </section>
      ))}
    </div>
  )
}
