import type { ReactNode } from "react"
import { useLocation } from "react-router-dom"

type PageMetadata = {
  title: string
  description: string
}

const CHARACTER_PAGE: PageMetadata = {
  title: "Personagens",
  description: "Ficha, habilidades, equipamentos, inventário e magias.",
}

const PAGE_METADATA: Record<string, PageMetadata> = {
  "/party-inventory": {
    title: "Inventário do Grupo",
    description: "Itens compartilhados, transferências e suprimentos da equipe.",
  },
  "/magic": {
    title: "Biblioteca de Magias",
    description: "Pesquise, consulte e gerencie magias.",
  },
  "/sync": {
    title: "Sessão",
    description: "Configure o acesso e a sincronização do grupo.",
  },
}

const DEFAULT_PAGE: PageMetadata = {
  title: "D&D Manager",
  description: "Ferramentas para administrar sua mesa.",
}

export function AppHeader({ rightContent, tools }: { rightContent?: ReactNode; tools?: ReactNode }) {
  const location = useLocation()
  const page = location.pathname.startsWith("/character")
    ? CHARACTER_PAGE
    : PAGE_METADATA[location.pathname] ?? DEFAULT_PAGE

  return (
    <header className="relative z-30 shrink-0 border-b border-border bg-bg-elevated">
      <div className="flex min-h-16 w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 lg:flex-nowrap lg:px-6">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-xl font-semibold text-textH">
            {page.title}
          </h1>

          <p className="mt-0.5 truncate text-xs text-textMuted">
            {page.description}
          </p>
        </div>

        {tools && <div className="order-last w-full min-w-0 empty:hidden lg:order-none lg:w-auto">{tools}</div>}

        {rightContent ? (
          <div className="mr-14 flex shrink-0 items-center gap-2 md:mr-0">
            {rightContent}
          </div>
        ) : null}
      </div>
    </header>
  )
}
