import { createRouter, createWebHistory } from 'vue-router'
import { useSessionStore } from '@/features/auth/session'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/entrar', component: () => import('@/features/auth/LoginView.vue'), meta: { public: true } },
    { path: '/auth/callback', component: () => import('@/features/auth/AuthCallbackView.vue'), meta: { public: true } },
    { path: '/convite/:token', component: () => import('@/features/organizations/AcceptInvitationView.vue'), props: true, meta: { public: true } },
    { path: '/', component: () => import('./HomeView.vue') },
    { path: '/criar-empresa', component: () => import('@/features/organizations/CreateOrganizationView.vue') },
    { path: '/org/:orgId', component: () => import('./OrgHomeView.vue'), props: true },
    { path: '/org/:orgId/membros', component: () => import('@/features/organizations/MembersView.vue'), props: true },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach((to) => {
  const session = useSessionStore()
  if (!to.meta.public && !session.user) {
    return { path: '/entrar', query: { next: to.fullPath } }
  }
  return true
})
