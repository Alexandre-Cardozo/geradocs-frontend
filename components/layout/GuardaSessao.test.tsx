import { beforeEach, describe, expect, it, vi } from "vitest"

import { act, renderizar, screen, waitFor } from "@/lib/teste/renderizar"

/**
 * O ouvinte que a guarda registra no cliente de autenticação, capturado para o
 * teste disparar a queda da sessão sem esperar 10h.
 */
const expiracao = vi.hoisted(() => ({ ouvinte: null as (() => void) | null, cancelado: false }))

vi.mock("@/lib/api/client", async (importarOriginal) => {
  const real = await importarOriginal<typeof import("@/lib/api/client")>()
  return {
    ...real,
    aoExpirarSessao: (ouvinte: () => void) => {
      expiracao.ouvinte = ouvinte
      return () => {
        expiracao.cancelado = true
      }
    },
  }
})

const replace = vi.fn()
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/painel",
}))

async function importarGuarda() {
  const { default: GuardaSessao } = await import("./GuardaSessao")
  return GuardaSessao
}

describe("GuardaSessao: sessão que cai com a tela aberta", () => {
  beforeEach(() => {
    replace.mockClear()
    expiracao.ouvinte = null
    expiracao.cancelado = false
  })

  it("leva ao login quando a sessão expira, em vez de deixar a tela falhando", async () => {
    const GuardaSessao = await importarGuarda()
    renderizar(
      <GuardaSessao>
        <p>Conteúdo do painel</p>
      </GuardaSessao>,
    )
    expect(await screen.findByText("Conteúdo do painel")).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()

    act(() => expiracao.ouvinte?.())

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"))
    expect(screen.queryByText("Conteúdo do painel")).not.toBeInTheDocument()
  })

  it("para de ouvir ao sair da área logada", async () => {
    const GuardaSessao = await importarGuarda()
    const { unmount } = renderizar(
      <GuardaSessao>
        <p>Conteúdo do painel</p>
      </GuardaSessao>,
    )
    await screen.findByText("Conteúdo do painel")

    unmount()

    expect(expiracao.cancelado).toBe(true)
  })
})
