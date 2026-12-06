import { describe, expect, it } from "vitest"

import {
  apurar,
  chaveDoItem,
  fontesConsultadas,
  fornecedoresIdentificados,
  MINIMO_DE_PRECOS,
  metodoDeclarado,
  porItem,
  textoDaAnaliseCritica,
  textoDasFontes,
  textoDaSerie,
  textoDoPrecoDeReferencia,
} from "@/lib/dominio/pesquisa-de-precos"
import type { ColetaDePreco } from "@/lib/api/procurement-client"
import { partesDoTexto } from "@/lib/dominio/tabela"

/** A primeira tabela do texto, como a prévia e os impressores a leem. */
function tabelaDe(texto: string): string[][] | undefined {
  const parte = partesDoTexto(texto).find((p) => p.tipo === "tabela")
  return parte?.tipo === "tabela" ? parte.linhas : undefined
}

/**
 * A pesquisa de preços (IN SEGES/ME nº 65/2021).
 *
 * <p>O que se cobra aqui é o tratamento que o Art. 6º admite — média, mediana e
 * menor valor sobre conjunto de três ou mais preços — e a fronteira que a
 * plataforma não atravessa: ela aponta o que merece exame, mas não descarta
 * nada sozinha, porque o § 3º exige critério "fundamentado e descrito no
 * processo".
 */
const coleta = (
  item: string,
  fonte: string,
  valorUnitario: string,
  extras: Partial<ColetaDePreco> = {},
): ColetaDePreco => ({
  id: `${item}-${fonte}-${valorUnitario}`,
  itemId: chaveDoItem(item),
  item,
  unidade: "UN",
  fonte,
  valorUnitario,
  coletadoEm: "2026-08-20T14:30:00Z",
  documento: null,
  registradaEm: "2026-08-28T12:00:00Z",
  ...extras,
})

describe("a série agrupada por item", () => {
  it("compara preços do mesmo item, e não a lista inteira", () => {
    const itens = porItem([
      coleta("Papel A4", "Painel de Preços", "24,00"),
      coleta("Caneta", "Painel de Preços", "1,80"),
      coleta("papel  a4", "Notas fiscais", "26,00"),
    ])

    // "Papel A4" e "papel  a4" são o mesmo item — a mesma chave da consolidação.
    expect(itens.map((i) => i.item)).toEqual(["Caneta", "Papel A4"])
    expect(itens[1]?.precos).toHaveLength(2)
  })

  it("mantém separados itens canônicos distintos com a mesma descrição", () => {
    const itens = porItem([
      coleta("Papel A4", "Painel", "24,00", { itemId: "item-orgao-a" }),
      coleta("Papel A4", "Nota fiscal", "26,00", { itemId: "item-orgao-b" }),
    ])

    expect(itens.map((item) => item.itemId)).toEqual(["item-orgao-a", "item-orgao-b"])
    expect(itens.map((item) => item.precos)).toEqual([[24], [26]])
  })

  it("apura média, mediana e menor — os três métodos do Art. 6º", () => {
    const [papel] = porItem([
      coleta("Papel A4", "Painel", "20,00"),
      coleta("Papel A4", "Notas fiscais", "30,00"),
      coleta("Papel A4", "Mídia", "40,00"),
    ])

    expect(papel?.media).toBe(30)
    expect(papel?.mediana).toBe(30)
    expect(papel?.menor).toBe(20)
    expect(papel?.maior).toBe(40)
    expect(apurar(papel!, "media")).toBe(30)
    expect(apurar(papel!, "mediana")).toBe(30)
    expect(apurar(papel!, "menor")).toBe(20)
  })

  it("com quatro preços, a mediana é a média dos dois centrais", () => {
    const [papel] = porItem([
      coleta("Papel A4", "A", "10,00"),
      coleta("Papel A4", "B", "20,00"),
      coleta("Papel A4", "C", "30,00"),
      coleta("Papel A4", "D", "60,00"),
    ])

    // Conjunto par não tem termo central: usar um deles enviesaria a apuração.
    expect(papel?.mediana).toBe(25)
  })

  it("marca para exame o preço distante da mediana — e não o descarta", () => {
    const [papel] = porItem([
      coleta("Papel A4", "Painel", "24,00"),
      coleta("Papel A4", "Notas fiscais", "25,00"),
      coleta("Papel A4", "Fornecedor", "90,00"),
    ])

    // O Art. 6º, § 3º exige critério "fundamentado e descrito no processo":
    // sumir com o preço sozinha seria a plataforma decidindo no lugar de quem
    // responde pelos autos.
    expect(papel?.paraExame.map((c) => c.valorUnitario)).toEqual(["90,00"])
    expect(papel?.precos).toHaveLength(3)
  })

  it("série curta é sinalizada — o Art. 6º pede três ou mais preços", () => {
    const [papel] = porItem([
      coleta("Papel A4", "Painel", "24,00"),
      coleta("Papel A4", "Notas fiscais", "25,00"),
    ])

    expect(MINIMO_DE_PRECOS).toBe(3)
    expect(papel?.serieCurta).toBe(true)
    // Mediana zero não pode marcar tudo para exame por divisão por zero.
    expect(porItem([coleta("Papel A4", "Painel", "0,00")])[0]?.paraExame).toEqual([])
  })
})

describe("as fontes consultadas", () => {
  const coletas = [
    coleta("Papel A4", "Painel de Preços", "24,00", {
      fornecedor: "Papelaria Central",
      documentoDoFornecedor: "12.345.678/0001-90",
    }),
    coleta("Papel A4", "Painel de Preços", "25,00"),
    coleta("Caneta", "Notas fiscais", "1,80", { fornecedor: "Distribuidora Norte" }),
  ]

  it("lista cada fonte uma vez e identifica quem deu o preço", () => {
    expect(fontesConsultadas(coletas)).toEqual(["Painel de Preços", "Notas fiscais"])
    expect(fornecedoresIdentificados(coletas)).toEqual([
      "Papelaria Central (12.345.678/0001-90)",
      "Distribuidora Norte",
    ])
  })

  it("sem parâmetro prioritário, o parágrafo cobra a justificativa pelo regulamento do órgão", () => {
    const texto = textoDasFontes(coletas, false)

    expect(texto).toContain("Art. 23, § 1º")
    expect(texto).toContain("Papelaria Central (12.345.678/0001-90)")
    // A preferência pelos incisos I e II é da IN SEGES 65/2021, que é federal: o
    // colchete remete ao regulamento do órgão, que pode tê-la adotado (§146).
    expect(texto).toContain("[Se o regulamento de pesquisa de preços do órgão der preferência")
    expect(texto).not.toContain("IN SEGES")
  })

  it("com parâmetro prioritário, não há o que justificar", () => {
    const texto = textoDasFontes(coletas, true)

    expect(texto).not.toContain("[")
  })

  it("sem fornecedor identificado, o parágrafo não inventa a lista", () => {
    const texto = textoDasFontes([coleta("Papel A4", "Painel de Preços", "24,00")], true)

    expect(texto).not.toContain("fornecedores consultados")
  })
})

describe("o parágrafo da série de preços", () => {
  it("traz fonte, data, quem deu o preço e a validade da proposta", () => {
    const texto = textoDaSerie(
      porItem([
        coleta("Papel A4", "Pesquisa direta", "24,00", {
          fornecedor: "Papelaria Central",
          documentoDoFornecedor: "12.345.678/0001-90",
          validaAte: "2026-10-20",
        }),
        coleta("Papel A4", "Painel de Preços", "25,00"),
      ]),
    )

    expect(texto).toContain("na forma do Art. 23 da Lei nº 14.133/2021")
    // O mapa de preços em tabela (§100), uma linha por preço coletado.
    expect(tabelaDe(texto)).toEqual([
      ["Item", "Fonte", "Fornecedor", "Data da coleta", "Válida até", "Valor unitário"],
      ["Papel A4", "Pesquisa direta", "Papelaria Central (12.345.678/0001-90)", "20/08/2026", "20/10/2026", "R$ 24,00"],
      ["Papel A4", "Painel de Preços", "", "20/08/2026", "", "R$ 25,00"],
    ])
  })

  it("sem proposta com validade, a série não abre coluna de validade em branco", () => {
    const texto = textoDaSerie(porItem([coleta("Papel A4", "Painel de Preços", "25,00", { fornecedor: "Loja" })]))

    expect(tabelaDe(texto)?.[0]).toEqual(["Item", "Fonte", "Fornecedor", "Data da coleta", "Valor unitário"])
    expect(tabelaDe(texto)?.[1]?.[2]).toBe("Loja")
  })
})

describe("a chave do item", () => {
  it("é a mesma da consolidação da demanda", () => {
    expect(chaveDoItem("  Papel   A4 ")).toBe("papel a4")
  })
})

describe("a análise crítica", () => {
  it("retrata a variação e cobra o critério do descarte — sem descartar", () => {
    const texto = textoDaAnaliseCritica(
      porItem([
        coleta("Papel A4", "Painel", "24,00"),
        coleta("Papel A4", "Notas fiscais", "25,00"),
        coleta("Papel A4", "Fornecedor", "90,00"),
      ]),
    )

    // A IN SEGES 65/2021 é federal e o município pode não a ter adotado (§146): o texto cita a Lei.
    expect(texto).toContain("Procedeu-se à análise crítica dos preços obtidos, na forma do Art. 23 da Lei nº 14.133/2021:")
    expect(texto).not.toContain("IN SEGES")
    expect(tabelaDe(texto)).toEqual([
      ["Item", "Preços", "Menor", "Maior", "Média", "Mediana", "Variação"],
      ["Papel A4", "3", "R$ 24,00", "R$ 90,00", "R$ 46,33", "R$ 25,00", "275,0%"],
    ])
    // O § 3º exige critério "fundamentado e descrito no processo": a plataforma
    // aponta, quem decide escreve.
    expect(texto).toContain("[Descrever, de forma fundamentada, o critério adotado")
    expect(texto).toContain("R$ 90,00 (Fornecedor)")
  })

  it("série curta pede a justificativa, na forma do regulamento do órgão", () => {
    const texto = textoDaAnaliseCritica(porItem([coleta("Papel A4", "Painel", "24,00")]))

    expect(texto).toContain("[Justificar a apuração sobre conjunto de menos de três preços")
    expect(texto).toContain("regulamento de pesquisa de preços do órgão")
  })

  it("sem preço destoante e com série suficiente, não há colchete a preencher", () => {
    const texto = textoDaAnaliseCritica(
      porItem([
        coleta("Papel A4", "A", "24,00"),
        coleta("Papel A4", "B", "25,00"),
        coleta("Papel A4", "C", "26,00"),
      ]),
    )

    expect(texto).not.toContain("[")
  })

  it("com menor zero a variação não estoura", () => {
    // Não deveria acontecer — o domínio recusa preço zero —, mas dividir por
    // zero na memória de cálculo produziria "Infinity%" numa peça de processo.
    const texto = textoDaAnaliseCritica(porItem([coleta("Papel A4", "A", "0,00")]))

    expect(texto).toContain("0,0%")
  })
})

describe("a memória de cálculo do preço de referência", () => {
  const serie = porItem([
    coleta("Papel A4", "Painel", "20,00"),
    coleta("Papel A4", "Notas fiscais", "30,00"),
    coleta("Papel A4", "Mídia", "40,00"),
  ])

  it("multiplica o preço apurado pela quantidade consolidada", () => {
    const texto = textoDoPrecoDeReferencia(serie, "mediana", () => 100)

    expect(texto).toContain("mediana dos preços obtidos")
    const tabela = tabelaDe(texto)
    expect(tabela?.[0]).toEqual(["Item", "Preços", "Preço unitário", "Quantidade", "Valor total"])
    expect(tabela?.[1]?.slice(2)).toEqual(["R$ 30,00", "100", "R$ 3.000,00"])
    expect(tabela?.at(-1)).toEqual(["Total", "", "", "", "R$ 3.000,00"])
    expect(texto).toContain("Preço de referência total da contratação: R$ 3.000,00")
    // A frase do método fica fora da tabela: é dela que o método volta.
    expect(metodoDeclarado(texto)).toBe("mediana")
  })

  it("a média em dízima vira centavos antes de multiplicar, e a quantidade sai com milhar (homologação, 23/11/2026)", () => {
    // Três preços de caneta cuja média é 48,9666...: o documento mostrava R$ 48,97 x 500 = R$ 24.483,33.
    const canetas = porItem([
      coleta("Caneta azul", "Painel de Preços", "46,00"),
      coleta("Caneta azul", "Contratações similares", "49,90"),
      coleta("Caneta azul", "Pesquisa direta", "51,00"),
    ])

    expect(apurar(canetas[0]!, "media")).toBe(48.97)
    const tabela = tabelaDe(textoDoPrecoDeReferencia(canetas, "media", () => 2000))
    expect(tabela?.[1]?.slice(2)).toEqual(["R$ 48,97", "2.000", "R$ 97.940,00"])
    expect(tabela?.at(-1)).toEqual(["Total", "", "", "", "R$ 97.940,00"])
  })

  it("sem forma de cálculo declarada, não declara a média: mostra as três e deixa a lacuna (§138)", () => {
    // Homologação, 26/11/2026: o "Preencher" escrevia "Adotou-se como método de apuração a média", e o
    // ETP relia essa frase como a forma de cálculo do processo, que ninguém tinha escolhido.
    const texto = textoDoPrecoDeReferencia(serie, null, () => 100)

    expect(metodoDeclarado(texto)).toBeNull()
    expect(texto).not.toContain("Adotou-se")
    expect(texto).toContain("ainda não foi declarada")
    expect(tabelaDe(texto)?.[0]).toEqual(["Item", "Preços", "Média", "Mediana", "Menor preço"])
    expect(texto).toContain("[Declarar a forma de cálculo da estimativa")
  })

  it("sem quantidade conhecida, deixa a lacuna em vez de somar zero", () => {
    const texto = textoDoPrecoDeReferencia(serie, "menor", () => undefined)

    // Somar zero faria a estimativa mentir; a lacuna diz o que falta.
    expect(texto).toContain("[Informar a quantidade deste item")
    expect(texto).toContain("Preço de referência total da contratação: R$ 0,00")
  })
})

describe("o método escolhido", () => {
  it("volta do texto já gravado na seção — não vive na memória da aba", () => {
    const texto = textoDoPrecoDeReferencia(
      porItem([coleta("Papel A4", "Painel", "20,00")]),
      "menor",
      () => 10,
    )

    expect(metodoDeclarado(texto)).toBe("menor")
    expect(metodoDeclarado(textoDoPrecoDeReferencia(serieMedia, "media", () => 1))).toBe("media")
    expect(metodoDeclarado(textoDoPrecoDeReferencia(serieMedia, "mediana", () => 1))).toBe(
      "mediana",
    )
  })

  it("sem a linha do método, não há escolha a restaurar", () => {
    expect(metodoDeclarado("Texto escrito à mão pelo servidor.")).toBeNull()
    // A linha existe mas não nomeia nenhum dos três métodos da IN.
    expect(
      metodoDeclarado("Adotou-se como método de apuração a moda dos preços obtidos."),
    ).toBeNull()
  })
})

const serieMedia = porItem([
  coleta("Papel A4", "Painel", "20,00"),
  coleta("Papel A4", "Notas", "30,00"),
])
