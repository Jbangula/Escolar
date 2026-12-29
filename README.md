# 🎓 Gestão Escolar — Pagamento de Propinas

> **Educação em Primeiro Lugar** 🇦🇴 — Sistema de gestão de propinas para creches, colégios e centros de formação de Angola. Feito em Ndalatando.

Site completo num **único ficheiro HTML** (`index.html`) — funciona offline, no navegador de qualquer telemóvel ou computador, sem instalação nem servidor.

## ✨ Funcionalidades

| Ecrã | O que faz |
|---|---|
| 📊 **Painel do Mês** | Previsto × Pago × Em atraso, lista de pendentes filtrável por turma |
| 👥 **Alunos & Encarregados** | Cadastro: nome, turma, propina em Kz, encarregado e WhatsApp |
| 💰 **Dar Baixa & Recibo** | Dinheiro, TPA, Multicaixa Express ou transferência + foto do comprovativo → recibo em **PDF / impressão A5** |
| 📱 **Cobrar Pendentes** | Um clique abre o WhatsApp do encarregado com o lembrete já escrito |
| ⚙️ **Definições** | Dados da escola, modelo de mensagem, exportação CSV, backup/importação JSON |

## 🚀 Como usar

1. Abra o ficheiro [`index.html`](index.html) no **Chrome** (ou descarregue-o)
2. No telemóvel: partilhar → *Adicionar ao ecrã principal* para ficar como app
3. Clique em **Ver demonstração** para explorar com alunos de exemplo
4. Em **Definições → Apagar tudo** para começar a usar a sério com os seus dados

Os dados ficam guardados no próprio aparelho (`localStorage`). Para mudar de telemóvel: **Definições → Exportar backup**.

## 🎨 Identidade

- Temas **escuro navy** e **claro**, 100% responsivo (desktop e telemóvel)
- Cores: azul-marinho, azul-real e dourado

## 💳 Planos (para venda)

| Plano | Preço | Inclui |
|---|---|---|
| Explicador | 3.000 Kz/mês | Até 30 alunos |
| Creche & Centro | 7.500 Kz/mês | Até 100 alunos + recibos PDF |
| Colégio | 15.000 Kz/mês | Alunos ilimitados + vários utilizadores |

## 🛠️ Tecnologia

- HTML + CSS + JavaScript puro — **zero dependências de servidor**
- Recibos: jsPDF (CDN) com fallback para impressão
- Armazenamento: localStorage

## 📁 Estrutura do repositório

- `index.html` — **aplicação completa e funcional** (use este ficheiro)
- `src/gh/` — fragmentos antigos do código (histórico; não necessários para usar a app)

---

© 2026 Gestão Escolar · Feito em Ndalatando, Angola 🇦🇴
