import { Languages, Moon, Sun } from 'lucide-react'
import { useLanguage } from '../../context/languageContext.ts'
import { useTheme } from '../../context/themeContext.ts'

export function WorkspaceControls() {
  const { language, setLanguage } = useLanguage()
  const { theme, toggleTheme } = useTheme()

  return (
    <div className="flex items-center gap-1.5">
      <button
        aria-label={
          language === 'en' ? 'Switch language to Kannada' : 'Switch language to English'
        }
        className="border-line bg-panel text-mist hover:border-neon/40 hover:text-ink inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition"
        onClick={() => setLanguage(language === 'en' ? 'kn' : 'en')}
        title={language === 'en' ? 'ಕನ್ನಡದಲ್ಲಿ ನೋಡಿ' : 'View in English'}
        type="button"
      >
        <Languages aria-hidden="true" size={14} />
        <span>{language === 'en' ? 'EN / ಕನ್ನಡ' : 'ಕನ್ನಡ / EN'}</span>
      </button>
      <button
        aria-label={
          theme === 'light'
            ? 'Switch to dark emerald theme'
            : 'Switch to green and white theme'
        }
        className="border-line bg-panel text-mist hover:border-neon/40 hover:text-ink flex size-9 items-center justify-center rounded-xl border transition"
        onClick={toggleTheme}
        title={theme === 'light' ? 'Dark Emerald Mode' : 'Green & White Mode'}
        type="button"
      >
        {theme === 'light' ? (
          <Moon aria-hidden="true" size={15} />
        ) : (
          <Sun aria-hidden="true" size={15} />
        )}
      </button>
    </div>
  )
}
