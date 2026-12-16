import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { KitStatus } from '../../../core/code/kit-status'

const MB = (bytes: number): number => Math.max(1, Math.round(bytes / 1_000_000))

/** One line on an install under way: how much has arrived, or that it is unpacking. */
export function KitProgress({
  status,
  language
}: {
  status: KitStatus
  language: string
}): JSX.Element {
  const { t } = useTranslation()
  const p = status.progress
  if (p?.step === 'unpack') return <>{t('lesson.code.kit_unpacking', { language })}</>
  if (p?.step === 'download' && p.total)
    return (
      <>{t('lesson.code.kit_downloading_of', { language, got: MB(p.got), total: MB(p.total) })}</>
    )
  return <>{t('lesson.code.kit_downloading', { language })}</>
}
