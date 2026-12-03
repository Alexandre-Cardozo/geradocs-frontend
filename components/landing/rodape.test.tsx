import { describe, expect, it } from "vitest"

import { render, screen } from "@/lib/teste/renderizar"

import { Rodape } from "./rodape"

describe("Rodape", () => {
  it("traz a marca, a assinatura, o contato, o endereço, o CNPJ e o copyright da GovPro", () => {
    render(<Rodape />)
    expect(screen.getByRole("img", { name: "GovPro" })).toBeInTheDocument()
    expect(screen.getByText("Inteligência para a gestão pública")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "contato@govpro.com.br" })).toHaveAttribute("href", "mailto:contato@govpro.com.br")
    expect(screen.getByRole("link", { name: "(27) 99505-7426" })).toHaveAttribute("href", "https://wa.me/5527995057426")
    expect(screen.getByText(/Av\. Nossa Senhora dos Navegantes, 451, sala 815, Enseada do Suá, Vitória\/ES, CEP 29050-335/)).toBeInTheDocument()
    expect(screen.getByText(/GovPro Soluções Tecnológicas para Gestão Pública Ltda\. · CNPJ/)).toHaveTextContent("70.415.837/0001-87")
    expect(screen.getByText("© 2026 GovPro. Todos os direitos reservados.")).toBeInTheDocument()
  })

  it("lista as soluções a partir do portfólio", () => {
    render(<Rodape />)
    const solucoes = screen.getByRole("navigation", { name: "Soluções" })
    expect(solucoes.querySelector('a[href="#geradocs"]')).toHaveTextContent("GeraDocs")
  })
})
