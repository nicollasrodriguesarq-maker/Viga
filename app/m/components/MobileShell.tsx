'use client'
import { ReactNode, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { obterMinhasPermissoes, obterMinhasPermissoesApp, temAcessoModulo, temAcessoModuloApp, type Permissoes, type PermissoesApp } from '../../lib/permissoes'

interface NavItem {
  icon: string
  label: string
  href: string
  modulo?: string
}

const NAV: NavItem[] = [
  { icon: 'dashboard', label: 'Início', href: '/m' },
  { icon: 'construction', label: 'Obras', href: '/m/obras', modulo: 'obras' },
  { icon: 'account_balance_wallet', label: 'Financeiro', href: '/m/financeiro', modulo: 'financeiro' },
  { icon: 'architecture', label: 'Levant.', href: '/m/levantamento', modulo: 'levantamento' },
  { icon: 'work', label: 'Orçamento', href: '/m/orcamento', modulo: 'orcamento' },
  { icon: 'event', label: 'Agenda', href: '/m/agenda', modulo: 'agenda' },
]

// Tudo o que existe no computador, com a mesma tela completa (o menu lateral vira gaveta no celular).
const COMPLETOS: { icon: string; label: string; desc: string; href: string; modulo?: string; gestor?: boolean; admin?: boolean }[] = [
  { icon: 'dashboard', label: 'Dashboard completo', desc: 'Indicadores, alertas, atividades e anotações', href: '/?completo=1' },
  { icon: 'construction', label: 'Obras (completo)', desc: 'Equipe, lançamentos, cartão, cliente, relatórios', href: '/obras', modulo: 'obras' },
  { icon: 'account_balance_wallet', label: 'Financeiro (completo)', desc: 'Lançamentos, contas, cartões, relatórios', href: '/financeiro', modulo: 'financeiro' },
  { icon: 'architecture', label: 'Levantamento (completo)', desc: 'Ambientes, itens, arquivos, proposta', href: '/levantamento', modulo: 'levantamento' },
  { icon: 'work', label: 'Orçamento (completo)', desc: 'Criar e editar itens, revisões, proposta', href: '/orcamento', modulo: 'orcamento' },
  { icon: 'event', label: 'Agenda (completa)', desc: 'Compromissos, participantes, calendário', href: '/agenda', modulo: 'agenda' },
  { icon: 'group', label: 'Clientes & CRM', desc: 'Pipeline, clientes e prospecção', href: '/crm', modulo: 'crm' },
  { icon: 'real_estate_agent', label: 'Oportunidades', desc: 'Captação de imóveis para flip', href: '/oportunidades', modulo: 'oportunidades' },
  { icon: 'assignment', label: 'Equipes & Atividades', desc: 'Atividades da equipe e times', href: '/equipes', gestor: true },
  { icon: 'settings', label: 'Configurações', desc: 'Usuários, empresa e acessos', href: '/configuracoes', admin: true },
]

interface MobileShellProps {
  children: ReactNode
  title: string
}

export default function MobileShell({ children, title }: MobileShellProps) {
  const pathname = usePathname()
  const [permissoes, setPermissoes] = useState<PermissoesApp | null>(null)
  const [permDesktop, setPermDesktop] = useState<Permissoes | null>(null)
  const [maisAberto, setMaisAberto] = useState(false)

  useEffect(() => { obterMinhasPermissoesApp().then(setPermissoes); obterMinhasPermissoes().then(setPermDesktop) }, [])
  useEffect(() => { setMaisAberto(false) }, [pathname])

  const navVisivel = NAV.filter(item => !item.modulo || temAcessoModuloApp(permissoes, item.modulo))

  const ehAdmin = permDesktop?.role === 'admin'
  const ehGestor = ehAdmin || permDesktop?.role === 'gerente_time'
  const completos = COMPLETOS.filter(c => (!c.modulo || temAcessoModulo(permDesktop, c.modulo)) && (!c.gestor || ehGestor) && (!c.admin || ehAdmin))

  function sair() {
    localStorage.removeItem('viga_token')
    localStorage.removeItem('viga_refresh_token')
    localStorage.removeItem('viga_email')
    window.location.href = '/'
  }

  return (
    <div className="min-h-screen bg-background text-on-background font-body-md flex flex-col">
      <header className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm px-4 h-14 flex items-center justify-between border-b border-outline-variant">
        <h1 className="font-headline text-headline-sm text-on-surface truncate">{title}</h1>
        <button onClick={sair} className="text-on-surface-variant shrink-0 ml-2" aria-label="Sair">
          <span className="material-symbols-outlined text-[22px]">logout</span>
        </button>
      </header>

      <main className="flex-1 overflow-y-auto custom-scrollbar pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
        {children}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-surface-container border-t border-outline-variant pb-[env(safe-area-inset-bottom)]">
        <ul className="flex items-stretch">
          {navVisivel.map(item => {
            const ativo = item.href === '/m' ? pathname === '/m' : pathname.startsWith(item.href)
            return (
              <li key={item.href} className="flex-1">
                <Link
                  href={item.href}
                  className={
                    ativo
                      ? 'flex flex-col items-center justify-center gap-0.5 py-2 text-primary'
                      : 'flex flex-col items-center justify-center gap-0.5 py-2 text-on-surface-variant'
                  }
                >
                  <span className="material-symbols-outlined text-[22px]">{item.icon}</span>
                  <span className="text-[10px] font-semibold leading-none">{item.label}</span>
                </Link>
              </li>
            )
          })}
          <li className="flex-1">
            <button type="button" onClick={() => setMaisAberto(true)} data-testid="app-mais"
              className="w-full flex flex-col items-center justify-center gap-0.5 py-2 text-on-surface-variant">
              <span className="material-symbols-outlined text-[22px]">apps</span>
              <span className="text-[10px] font-semibold leading-none">Mais</span>
            </button>
          </li>
        </ul>
      </nav>

      {maisAberto && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-end" onClick={e => e.target === e.currentTarget && setMaisAberto(false)} data-testid="app-mais-gaveta">
          <div className="bg-surface-container border-t border-outline-variant rounded-t-2xl w-full max-h-[85vh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between px-4 pt-4 pb-2">
              <div className="font-headline text-headline-sm text-on-surface">Todas as funções</div>
              <button onClick={() => setMaisAberto(false)} className="text-on-surface-variant" aria-label="Fechar"><span className="material-symbols-outlined">close</span></button>
            </div>
            <div className="px-2 pb-2 flex flex-col">
              {completos.map(c => (
                <a key={c.href} href={c.href} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-surface-variant/50 active:bg-surface-variant" data-testid="app-mais-item">
                  <span className="material-symbols-outlined text-primary">{c.icon}</span>
                  <span className="flex-1 min-w-0"><span className="block text-sm font-semibold text-on-surface">{c.label}</span><span className="block text-[12px] text-on-surface-variant">{c.desc}</span></span>
                  <span className="material-symbols-outlined text-on-surface-variant text-[18px]">chevron_right</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
