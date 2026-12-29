# 🎓 Gestão Escolar — Pagamento de Propinas

> **Educação em Primeiro Lugar** 🇦🇴 — Sistema de gestão de propinas para creches, colégios e centros de formação de Angola. Feito em Ndalatando.

Site completo num **único ficheiro HTML** (`index.html`) — funciona offline, no navegador de qualquer telemóvel ou computador, sem instalação nem servidor.

## ✨ Funcionalidades

| Ecrã | O que faz |
|---|---|
| 📊 **Painel do Mês** | Previsto × Pago × Em atraso, gráficos animados (anel, barras, donut), lista de pendentes filtrável por turma |
| 👥 **Alunos & Encarregados** | Cadastro simples: nome, turma, propina em Kz, encarregado e WhatsApp |
| 💰 **Dar Baixa & Recibo** | Dinheiro, TPA, Multicaixa Express ou transferência + foto do comprovativo → recibo em **PDF / imagem / impressão A5** com logótipo da escola |
| 📱 **Cobrar Pendentes** | Um clique abre o WhatsApp do encarregado com o lembrete já escrito (modelo personalizável) |
| ⚙️ **Definições** | Dados da escola, logótipo, modelo de mensagem, exportação CSV (Excel), backup/importação JSON |

## 🚀 Como usar

1. Descarregar o `index.html`
2. Abrir com **Chrome** (no telemóvel: partilhar → *Adicionar ao ecrã principal* para ficar como app)
3. O sistema abre com **alunos fictícios** para explorar — em **Definições → Apagar tudo** para começar a usar a sério

Os dados ficam guardados no próprio aparelho (localStorage). Para mudar de telemóvel: **Definições → Exportar backup**.

## 🎨 Identidade

- Logótipo oficial: boné de formatura + livro + figura de sucesso — **azul-marinho, azul-real e dourado**
- Temas **escuro navy** e **claro**, 100% responsivo (desktop e telemóvel)

## 💳 Planos (para venda)

| Plano | Preço | Inclui |
|---|---|---|
| Explicador | 3.000 Kz/mês | Até 30 alunos |
| Creche & Centro | 7.500 Kz/mês | Até 100 alunos + recibos PDF |
| Colégio | 15.000 Kz/mês | Alunos ilimitados + vários utilizadores |

## 🛠️ Tecnologia

- HTML + CSS + JavaScript puro — **zero dependências de servidor**
- Gráficos SVG animados feitos à mão (sem bibliotecas)
- Recibos: jsPDF (CDN) com fallback para impressão quando não há internet
- Armazenamento: localStorage com memória de reserva

---

© 2026 Gestão Escolar · Feito em Ndalatando, Angola 🇦🇴
