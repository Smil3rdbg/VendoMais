# Guia de ativação — VendoMais + Supabase + Vercel

## 1. Criar o projeto no Supabase
1. Acesse supabase.com → **New project**. Escolha nome, região (ex.: São Paulo) e uma senha forte para o banco (guarde em local seguro).
2. Aguarde o projeto ficar pronto.

## 2. Rodar o schema
1. Menu **SQL Editor → New query**.
2. Cole todo o `supabase_schema.sql` e clique **Run**. Pode rodar de novo sem problemas (é idempotente).
3. Em **Table Editor**, confira as 5 tabelas com o cadeado de RLS ativo. (O bucket `catalogo-fotos` aparece em **Storage**.)

## 2.1 Ativar a central de notificações
1. Depois de executar `banco/supabase_schema.sql`, abra **SQL Editor → New query**.
2. Cole o conteúdo completo de `banco/notificacoes.sql` e clique em **Run**.
3. Esse script cria a tabela de notificações, as políticas RLS e os triggers de novos pedidos/vendas, mudanças de status e estoque baixo (limite inicial: 2 unidades). Também adiciona o controle **Loja aberta/fechada** às configurações; quando fechada, novos pedidos de clientes são bloqueados no banco, mas a dona ainda pode registrar vendas administrativas.
4. Ele também habilita a tabela na publicação `supabase_realtime`, para o sino atualizar sem recarregar a página.
5. Entre no painel com a conta cadastrada em `perfis_admin` e faça um pedido de teste. A notificação deve aparecer no sino da dona.

As notificações são privadas por administradora. O navegador pode consultar e marcar como lidas apenas as próprias notificações; a criação é feita pelos triggers no banco.

## 3. Travar cadastros públicos
**Authentication → Sign In / Providers → Email**: desligue **Allow new users to sign up**. Assim só a dona terá conta. (Mesmo que alguém criasse uma conta, sem registro em `perfis_admin` ela não escreve nada.)

## 4. Criar a usuária da dona e vinculá-la como admin
1. **Authentication → Users → Add user → Create new user**: e-mail e senha forte da dona; marque *Auto Confirm User*.
2. No **SQL Editor**, rode (trocando e-mail e nome):
```sql
insert into public.perfis_admin (id, nome, email)
select id, 'Ana', email from auth.users where email = 'email-da-dona@exemplo.com'
on conflict (id) do nothing;
```
A permissão de admin só existe por este passo; nenhum campo enviado pelo navegador consegue concedê-la.

## 5. Pegar as chaves
**Project Settings → API**: copie a **Project URL** e a chave **anon / publishable**.
Nunca use nem copie a `service_role` / secret key para o site.

## 6. Configurar localmente
1. Copie `config.example.js` para `config.js` e preencha URL e chave publicável.
2. Sirva a pasta por HTTP (módulos ES não rodam em `file://`), por exemplo `npx serve .`.
3. No HTML, carregue o módulo: `<script type="module" src="supabase-client.js"></script>` (ou importe as funções do seu `script.js`).

## 7. Publicar na Vercel
1. Suba o projeto ao GitHub (o `config.js` não vai: está no `.gitignore`).
2. Vercel → **Add New Project** → importe o repositório.
3. **Settings → Environment Variables**: crie `SUPABASE_URL` e `SUPABASE_ANON_KEY` (chave publicável).
4. O `vercel.json` gera o `config.js` no build e aplica cabeçalhos de segurança. Faça o deploy.
5. Em Supabase **Authentication → URL Configuration**, informe a URL do site da Vercel.

## 8. Testes de segurança (faça antes de divulgar o link)
- Sem login, no console do navegador: `sb.from('vendas').select()` deve retornar lista vazia ou erro de permissão; `clientes` idem.
- Sem login, `sb.from('produtos').update({preco:0}).neq('id','00000000-0000-0000-0000-000000000000')` não deve alterar nada.
- Logada como dona (`loginDona`), `verificarSessaoAdmin()` deve devolver `true` e o CRUD deve funcionar.
- Envie uma foto de 3 MB ou um PDF: deve ser recusado.

## Observações importantes
- A foto de produto e o WhatsApp/fretes são públicos por desenho (o cliente precisa deles).
- `registrarVenda` calcula preços e total no banco; excluir uma venda não devolve estoque.
- O `script.js` entregue antes ainda grava no `localStorage`. Para usar o Supabase, é preciso trocar as chamadas de armazenamento pelas funções deste `supabase-client.js` e criar a tela de login da dona.
