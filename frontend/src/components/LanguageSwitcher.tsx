import { useLanguage } from "../lib/i18n";

interface LanguageSwitcherProps {
  variant?: "navbar" | "footer";
  withDivider?: boolean;
  className?: string;
}

export default function LanguageSwitcher({
  variant = "navbar",
  withDivider = false,
  className = "",
}: LanguageSwitcherProps) {
  const { lang, setLang, t } = useLanguage();

  if (variant === "footer") {
    return (
      <div
        role="group"
        aria-label={t.common.languageFooterAria}
        className={`inline-flex shrink-0 items-center gap-1 text-xs ${className}`}
      >
        <button
          type="button"
          onClick={() => setLang("id")}
          aria-pressed={lang === "id"}
          className={
            lang === "id"
              ? "cursor-pointer whitespace-nowrap px-0.5 py-0.5 font-semibold text-pine underline decoration-pine/75 decoration-[1.5px] underline-offset-4 transition-colors duration-150 ease-archival"
              : "cursor-pointer whitespace-nowrap px-0.5 py-0.5 font-medium text-muted transition-colors duration-150 ease-archival hover:text-ink"
          }
        >
          Bahasa Indonesia
        </button>
        <span aria-hidden="true" className="select-none px-1 text-hairline-strong">
          /
        </span>
        <button
          type="button"
          onClick={() => setLang("en")}
          aria-pressed={lang === "en"}
          className={
            lang === "en"
              ? "cursor-pointer whitespace-nowrap px-0.5 py-0.5 font-semibold text-pine underline decoration-pine/75 decoration-[1.5px] underline-offset-4 transition-colors duration-150 ease-archival"
              : "cursor-pointer whitespace-nowrap px-0.5 py-0.5 font-medium text-muted transition-colors duration-150 ease-archival hover:text-ink"
          }
        >
          English
        </button>
      </div>
    );
  }

  return (
    <div className={`inline-flex shrink-0 items-center ${className}`}>
      <div
        role="group"
        aria-label={t.common.languageSwitchAria}
        className="inline-flex items-center gap-0.5 text-xs"
      >
        <button
          type="button"
          onClick={() => setLang("id")}
          aria-pressed={lang === "id"}
          className={
            lang === "id"
              ? "cursor-pointer whitespace-nowrap px-1 py-1 font-semibold text-pine underline decoration-pine/75 decoration-[1.5px] underline-offset-4 transition-colors duration-150 ease-archival"
              : "cursor-pointer whitespace-nowrap px-1 py-1 font-medium text-muted transition-colors duration-150 ease-archival hover:text-ink"
          }
        >
          ID
        </button>
        <span aria-hidden="true" className="select-none px-0.5 text-hairline-strong">
          /
        </span>
        <button
          type="button"
          onClick={() => setLang("en")}
          aria-pressed={lang === "en"}
          className={
            lang === "en"
              ? "cursor-pointer whitespace-nowrap px-1 py-1 font-semibold text-pine underline decoration-pine/75 decoration-[1.5px] underline-offset-4 transition-colors duration-150 ease-archival"
              : "cursor-pointer whitespace-nowrap px-1 py-1 font-medium text-muted transition-colors duration-150 ease-archival hover:text-ink"
          }
        >
          EN
        </button>
      </div>
      {withDivider && (
        <span
          aria-hidden="true"
          className="ml-2 mr-0.5 hidden h-4 w-px shrink-0 bg-hairline-strong sm:inline-block"
        />
      )}
    </div>
  );
}
