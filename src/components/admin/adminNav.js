// Rotas reais do painel, agrupadas. O primeiro item não tem rótulo de grupo.
export const adminNavGroups = [
  {
    label: null,
    items: [{ to: "/admin", label: "Visão geral", icon: "dashboard", end: true }],
  },
  {
    label: "Site",
    items: [
      { to: "/admin/site", label: "Conteúdo do site", icon: "site" },
      { to: "/admin/produtos", label: "Produtos", icon: "products" },
      { to: "/admin/pedidos", label: "Pedidos", icon: "orders", badgeKey: "pedidos" },
      { to: "/admin/financeiro", label: "Financeiro", icon: "finance" },
      { to: "/admin/cupons", label: "Cupons", icon: "coupon" },
      { to: "/admin/recuperacao-de-vendas", label: "Recuperação de vendas", icon: "orders", badgeKey: "recuperacao" },
      { to: "/admin/marketing", label: "Marketing", icon: "marketing" },
      { to: "/admin/leads", label: "Leads do Radar", icon: "users" },
      { to: "/admin/afiliados", label: "Afiliados", icon: "coupon", badgeKey: "afiliados" },
      { to: "/admin/conteudos", label: "Conteúdos e materiais", icon: "content" },
      { to: "/admin/faq", label: "Perguntas frequentes", icon: "faq" },
      { to: "/admin/feedbacks", label: "Feedbacks", icon: "feedbacks", badgeKey: "feedbacks" },
    ],
  },
  {
    label: "Área de membros",
    items: [
      { to: "/admin/area-de-membros", label: "Ver como aluno", icon: "preview" },
      { to: "/admin/aulas", label: "Aulas", icon: "lessons" },
      { to: "/admin/certificados", label: "Certificados", icon: "certificate" },
      { to: "/admin/presenca", label: "Presença", icon: "access" },
      { to: "/admin/auditoria", label: "Auditoria das aulas", icon: "audit" },
      { to: "/admin/comentarios", label: "Comentários", icon: "comments", badgeKey: "comentarios" },
      { to: "/admin/acessos", label: "Acessos dos alunos", icon: "access" },
      { to: "/admin/usuarios", label: "Usuários", icon: "users", badgeKey: "usuarios" },
    ],
  },
  {
    label: "Engajamento",
    items: [
      { to: "/admin/formularios", label: "Provas e atividades", icon: "forms", badgeKey: "formularios" },
      { to: "/admin/banco-de-questoes", label: "Banco de questões", icon: "forms" },
      { to: "/admin/estudos-guiados", label: "Estudos Guiados", icon: "content" },
      { to: "/admin/desempenho", label: "Desempenho da turma", icon: "chart" },
      { to: "/admin/eventos", label: "Eventos e inscrições", icon: "events" },
      { to: "/admin/encontros", label: "Encontros ao vivo", icon: "events" },
      { to: "/admin/consultorias", label: "Agenda de consultoria", icon: "events" },
      { to: "/admin/parceiros", label: "Parceiros", icon: "users" },
    ],
  },
];

const allItems = adminNavGroups.flatMap((group) => group.items);

export function resolveAdminTitle(pathname) {
  const match = allItems
    .filter((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return match ? match.label : "Painel";
}
