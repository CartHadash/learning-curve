/**
 * Tests render in English: one English instance, handed to React's binding before any test runs,
 * so components using useTranslation() show the English text the existing tests assert.
 */
import { initReactI18next } from 'react-i18next'
import { makeI18n } from '../src/shared/i18n'

const i18n = makeI18n('en')
i18n.use(initReactI18next)
initReactI18next.init(i18n)
