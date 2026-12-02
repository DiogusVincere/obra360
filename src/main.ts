import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import { useSessionStore } from './features/auth/session'
import { config } from './shared/config'
import './shared/ui/base.css'

document.title = config.appName

const app = createApp(App)
app.use(createPinia())
await useSessionStore().init()
app.use(router)
app.mount('#app')
