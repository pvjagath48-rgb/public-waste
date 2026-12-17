import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  translations,
  type AppLanguage,
  type TranslationKey,
} from '../i18n/translations.ts'
import { LanguageContext } from './languageContext.ts'

const STORAGE_KEY = 'pwm_language'

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      return saved === 'kn' ? 'kn' : 'en'
    } catch {
      return 'en'
    }
  })

  useEffect(() => {
    document.documentElement.lang = language === 'kn' ? 'kn' : 'en'
    try {
      window.localStorage.setItem(STORAGE_KEY, language)
    } catch {
      // ignore storage errors
    }
  }, [language])

  const setLanguage = useCallback((lang: AppLanguage) => {
    setLanguageState(lang)
  }, [])

  const t = useCallback(
    (key: TranslationKey) => translations[language][key] ?? translations.en[key],
    [language],
  )

  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t])

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
