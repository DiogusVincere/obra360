import { createRouter, createWebHistory } from 'vue-router'
import { loginRedirect } from '@/features/auth/loginRedirect'
import { useSessionStore } from '@/features/auth/session'
import { isPlatformAdmin } from '@/features/platform/api'
import { confirmLeave } from './unsavedGuard'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/entrar', component: () => import('@/features/auth/LoginView.vue'), meta: { public: true } },
    { path: '/auth/callback', component: () => import('@/features/auth/AuthCallbackView.vue'), meta: { public: true } },
    { path: '/convite/:token', component: () => import('@/features/organizations/AcceptInvitationView.vue'), props: true, meta: { public: true } },
    { path: '/relatorio', component: () => import('@/features/reports/SharedReportView.vue'), meta: { public: true } },
    { path: '/', component: () => import('./HomeView.vue') },
    { path: '/criar-empresa', component: () => import('@/features/organizations/CreateOrganizationView.vue') },
    { path: '/perfil', component: () => import('@/features/organizations/ProfileView.vue') },
    { path: '/org/:orgId', component: () => import('./OrgHomeView.vue'), props: true },
    { path: '/org/:orgId/membros', component: () => import('@/features/organizations/MembersView.vue'), props: true },
    { path: '/org/:orgId/exportar-dados', component: () => import('@/features/data-export/DataExportView.vue'), props: true },
    { path: '/org/:orgId/clientes', component: () => import('@/features/clients/ClientsView.vue'), props: true },
    { path: '/org/:orgId/obras/nova', component: () => import('@/features/projects/ProjectView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId', component: () => import('@/features/projects/ProjectView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId/eap', component: () => import('@/features/wbs/WbsView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId/rdo', component: () => import('@/features/daily-reports/DailyReportView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId/relatorios', component: () => import('@/features/reports/ReportsView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId/qualidade', component: () => import('@/features/quality/QualityView.vue'), props: true },
    { path: '/org/:orgId/modelos-fvs', component: () => import('@/features/quality/InspectionTemplatesView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId/avisos', component: () => import('@/features/project-updates/ProjectUpdatesView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId/responsabilidade-tecnica', component: () => import('@/features/technical-responsibility/TechnicalResponsibilitiesView.vue'), props: true },
    { path: '/org/:orgId/obras/:projectId/auditoria', component: () => import('@/features/project-audit/ProjectAuditView.vue'), props: true },
    // Portal do cliente (Brief G-02): rotas lazy, somente leitura e isoladas do painel da equipe.
    { path: '/portal', redirect: '/portal/obras', meta: { portal: true } },
    {
      path: '/portal/obras',
      name: 'portal-projects',
      component: () => import('@/features/client-portal/PortalProjectsView.vue'),
      meta: { portal: true },
    },
    {
      path: '/portal/obras/:projectId',
      component: () => import('@/features/client-portal/PortalProjectLayout.vue'),
      props: true,
      meta: { portal: true },
      children: [
        {
          path: '',
          name: 'portal-project-summary',
          component: () => import('@/features/client-portal/PortalProjectSummaryView.vue'),
          meta: { portal: true },
        },
        {
          path: 'etapas',
          name: 'portal-project-stages',
          component: () => import('@/features/client-portal/PortalStagesView.vue'),
          meta: { portal: true },
        },
        {
          path: 'fotos',
          name: 'portal-project-photos',
          component: () => import('@/features/client-portal/PortalGalleryView.vue'),
          meta: { portal: true },
        },
        {
          path: 'atualizacoes',
          name: 'portal-project-timeline',
          component: () => import('@/features/client-portal/PortalTimelineView.vue'),
          meta: { portal: true },
        },
        {
          path: 'documentos',
          name: 'portal-project-documents',
          component: () => import('@/features/client-portal/PortalDocumentsView.vue'),
          meta: { portal: true },
        },
      ],
    },
    // Só controla a navegação; o banco recusa as RPCs platform_* para quem não é admin da plataforma.
    { path: '/dev', component: () => import('@/features/platform/PlatformView.vue'), meta: { platform: true } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  const session = useSessionStore()
  if (!to.meta.public && !session.user) {
    return loginRedirect(to.path)
  }
  if (to.meta.platform && !(await isPlatformAdmin())) return { path: '/' }
  return true
})
// Depois da guarda acima: um redirecionamento dela recomeça a navegação e faria a pergunta duas vezes.
router.beforeEach(confirmLeave)
