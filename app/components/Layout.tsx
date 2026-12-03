'use client'
import { ReactNode, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import AlertsBell from './AlertsBell'
import { obterMinhasPermissoes, temAcessoModulo, type Permissoes } from '../lib/permissoes'

interface NavItem {
  icon: string
  label: string
  href: string
  disabled?: boolean
  modulo?: string
  adminOnly?: boolean
  gestorOnly?: boolean // admin ou gerente de time
}

const NAV: NavItem[] = [
  { icon: 'dashboard', label: 'Dashboard', href: '/' },
  { icon: 'construction', label: 'Obras & Projetos', href: '/obras', modulo: 'obras' },
  { icon: 'account_balance_wallet', label: 'Financeiro', href: '/financeiro', modulo: 'financeiro' },
  { icon: 'architecture', label: 'Levantamento', href: '/levantamento', modulo: 'levantamento' },
  { icon: 'work', label: 'Orçamento', href: '/orcamento', modulo: 'orcamento' },
  { icon: 'real_estate_agent', label: 'Oportunidades', href: '/oportunidades', modulo: 'oportunidades' },
  { icon: 'inventory_2', label: 'Suprimentos', href: '/suprimentos', disabled: true },
  { icon: 'group', label: 'Clientes & CRM', href: '/crm', modulo: 'crm' },
  { icon: 'assignment', label: 'Equipes & Times', href: '/equipes', gestorOnly: true },
  { icon: 'calendar_today', label: 'Agenda', href: '/agenda', modulo: 'agenda' },
]

interface LayoutProps {
  children: ReactNode
  userEmail: string
  onLogout: () => void
  topbarSlot?: ReactNode
  searchSlot?: ReactNode
  headerTitle?: string
}

export default function Layout({ children, userEmail, onLogout, topbarSlot, searchSlot, headerTitle }: LayoutProps) {
  const pathname = usePathname()
  const nomeUsuario = userEmail.split('@')[0] || 'usuário'
  const inicial = nomeUsuario.charAt(0).toUpperCase()
  const [permissoes, setPermissoes] = useState<Permissoes | null>(null)
  const [menuAberto, setMenuAberto] = useState(false) // celular/tablet: o menu lateral vira uma gaveta

  useEffect(() => { obterMinhasPermissoes().then(setPermissoes) }, [])
  useEffect(() => { setMenuAberto(false) }, [pathname])

  const navVisivel = NAV.filter(item =>
    (!item.modulo || temAcessoModulo(permissoes, item.modulo)) &&
    (!item.adminOnly || permissoes?.role === 'admin') &&
    (!item.gestorOnly || permissoes?.role === 'admin' || permissoes?.role === 'gerente_time')
  )

  return (
    <div className="min-h-screen bg-background text-on-background font-body-md">
      {menuAberto && <div className="lg:hidden fixed inset-0 bg-black/60 z-[55]" onClick={() => setMenuAberto(false)} data-testid="fundo-menu" />}
      <aside className={`w-64 h-screen fixed left-0 top-0 flex flex-col border-r border-outline-variant bg-surface-container z-[60] transition-transform duration-200 lg:translate-x-0 ${menuAberto ? 'translate-x-0' : '-translate-x-full'}`} data-testid="menu-lateral">
        <div className="px-lg py-xl flex flex-col gap-xs">
          <h1 className="font-headline text-headline-lg font-black text-primary uppercase tracking-tighter">VIGA</h1>
          <p className="font-label-sm text-label-sm text-on-surface-variant opacity-70 tracking-widest">GESTÃO INTEGRADA</p>
        </div>
        <nav className="flex-1 overflow-y-auto custom-scrollbar px-sm py-md">
          <ul className="flex flex-col gap-1">
            {navVisivel.map((item) => {
              const ativo = item.href === pathname
              if (item.disabled) {
                return (
                  <li key={item.href}>
                    <div className="flex items-center gap-3 px-4 py-3 text-on-surface-variant opacity-40 pointer-events-none">
                      <span className="material-symbols-outlined">{item.icon}</span>
                      <span className="font-label-md text-label-md">{item.label}</span>
                    </div>
                  </li>
                )
              }
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={
                      ativo
                        ? 'flex items-center gap-3 px-4 py-3 text-primary bg-primary/10 border-r-4 border-primary font-bold transition-colors'
                        : 'flex items-center gap-3 px-4 py-3 text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/50 transition-colors'
                    }
                  >
                    <span className="material-symbols-outlined">{item.icon}</span>
                    <span className="font-label-md text-label-md">{item.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="p-md border-t border-outline-variant flex flex-col gap-md">
          <Link href="/m" className="lg:hidden flex items-center gap-3 px-4 py-3 rounded-xl bg-surface-variant/40 text-on-surface" data-testid="voltar-app">
            <span className="material-symbols-outlined">smartphone</span>
            <span className="font-label-md text-label-md">Voltar ao app simples</span>
          </Link>
          <div className="flex items-center gap-3 px-2">
            <div className="w-10 h-10 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold">
              {inicial}
            </div>
            <div className="flex flex-col overflow-hidden">
              <span className="font-label-md text-label-md text-on-surface truncate">{nomeUsuario}</span>
              <span className="text-[10px] uppercase text-on-surface-variant">Diretor • Inverso</span>
            </div>
          </div>
          <button
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-error-container/20 text-error hover:bg-error-container/40 transition-all rounded-xl font-bold"
          >
            <span className="material-symbols-outlined">logout</span>
            <span className="font-label-md text-label-md">Sair</span>
          </button>
        </div>
      </aside>

      <header className="lg:ml-64 min-h-16 lg:h-20 w-full lg:w-[calc(100%-16rem)] sticky top-0 z-40 bg-background/95 backdrop-blur-sm px-3 sm:px-4 lg:px-lg py-2 lg:py-0 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-2">
        <button type="button" onClick={() => setMenuAberto(true)} className="lg:hidden material-symbols-outlined p-2 text-on-surface hover:bg-primary-container/10 rounded-xl cursor-pointer" aria-label="Abrir menu" data-testid="abrir-menu">menu</button>
        <div className="flex items-center flex-1 min-w-0 max-w-[36rem] order-last lg:order-none basis-full lg:basis-auto">
          {searchSlot ?? (headerTitle && <h2 className="font-headline text-headline-sm text-on-surface truncate">{headerTitle}</h2>)}
        </div>
        <div className="flex items-center gap-2 sm:gap-md ml-auto lg:ml-0 min-w-0">
          <AlertsBell />
          <Link
            href="/configuracoes"
            className="material-symbols-outlined p-2 text-on-surface-variant hover:bg-primary-container/10 rounded-xl transition-all cursor-pointer"
          >
            settings
          </Link>
          {topbarSlot && <div className="h-8 w-[1px] bg-outline-variant" />}
          {topbarSlot}
        </div>
      </header>

      <main className="lg:ml-64 p-3 sm:p-4 lg:p-lg lg:overflow-y-auto lg:h-[calc(100vh-5rem)] custom-scrollbar min-w-0">
        {children}
      </main>
    </div>
  )
}
