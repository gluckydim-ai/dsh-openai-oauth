/**
 * Settings section for the OpenAI Codex (ChatGPT) provider.
 *
 * Hand-authored client module in the Web module-loader format used by DSH
 * 0.3.0 bundles: the factory runs in the browser, React comes from the module
 * table, and the section registers into `settings.section`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-openai-oauth',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement

    const ENDPOINT = '/api/codex-oauth'
    const lang = typeof navigator === 'undefined' ? 'en' : String(navigator.language || 'en').toLowerCase()
    const ru = lang.startsWith('ru')

    const copy = ru ? {
      nav: 'OpenAI Codex',
      title: 'OpenAI Codex (ChatGPT)',
      intro: 'Модели GPT через официальный Codex app-server. Вход и обновление токенов выполняет Codex; плагин не читает и не копирует токены.',
      connected: 'Подключено',
      disconnected: 'Не подключено',
      running: 'App Server работает',
      stopped: 'App Server не запущен',
      version: 'Codex',
      account: 'Аккаунт',
      plan: 'Подписка',
      models: 'Доступные модели',
      noModels: 'Модели появятся после входа через ChatGPT.',
      limits: 'Лимиты подписки',
      limitPrimary: 'Основное окно',
      limitSecondary: 'Дополнительное окно',
      used: 'использовано',
      resets: 'сброс',
      login: 'Войти через ChatGPT',
      waiting: 'Ожидание подтверждения в браузере…',
      refresh: 'Обновить',
      logout: 'Выйти из аккаунта',
      logoutConfirm: 'Выйти из аккаунта Codex на этом компьютере?',
      logoutShared: 'Используется общий вход Codex CLI — выход отключён, управляйте им через Codex CLI.',
      popup: 'Если страница входа не открылась, откройте её вручную:',
      error: 'Ошибка',
      loading: 'Загрузка…',
      effort: 'усилие',
      context: 'контекст',
      signInHint: 'Откройте страницу входа и завершите авторизацию в OpenAI. Пароль и коды вводятся только на сайте OpenAI.',
    } : {
      nav: 'OpenAI Codex',
      title: 'OpenAI Codex (ChatGPT)',
      intro: 'GPT models through the official Codex app-server. Codex owns sign-in and token refresh; this plugin never reads or copies tokens.',
      connected: 'Connected',
      disconnected: 'Not connected',
      running: 'App Server is running',
      stopped: 'App Server is not running',
      version: 'Codex',
      account: 'Account',
      plan: 'Plan',
      models: 'Available models',
      noModels: 'Models appear after signing in with ChatGPT.',
      limits: 'Plan limits',
      limitPrimary: 'Primary window',
      limitSecondary: 'Secondary window',
      used: 'used',
      resets: 'resets',
      login: 'Sign in with ChatGPT',
      waiting: 'Waiting for the browser confirmation…',
      refresh: 'Refresh',
      logout: 'Sign out',
      logoutConfirm: 'Sign out of the Codex account on this computer?',
      logoutShared: 'The shared Codex CLI sign-in is in use, so sign-out is disabled. Manage it with the Codex CLI.',
      popup: 'If the sign-in page did not open, continue here:',
      error: 'Error',
      loading: 'Loading…',
      effort: 'effort',
      context: 'context',
      signInHint: 'Open the sign-in page and finish authorization on the OpenAI site. Passwords and codes are entered only there.',
    }

    const styles = {
      section: { maxWidth: 760, padding: '4px 0 32px' },
      title: { fontSize: 20, margin: '0 0 8px' },
      intro: { color: 'var(--text-secondary, #667085)', lineHeight: 1.6, margin: '0 0 20px' },
      card: { border: '1px solid var(--border-color, #e4e7ec)', borderRadius: 12, padding: 20, marginBottom: 16 },
      row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
      status: { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 },
      dot: { width: 9, height: 9, borderRadius: '50%', display: 'inline-block' },
      meta: { color: 'var(--text-secondary, #667085)', fontSize: 13, marginTop: 6, lineHeight: 1.6 },
      actions: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 18 },
      button: {
        border: '1px solid var(--border-color, #d0d5dd)', borderRadius: 8, padding: '8px 12px',
        cursor: 'pointer', background: 'var(--surface-color, transparent)', color: 'inherit', fontSize: 14,
      },
      primary: { background: 'var(--primary-color, #2563eb)', borderColor: 'transparent', color: '#fff' },
      error: { color: '#b42318', marginTop: 12, whiteSpace: 'pre-wrap' },
      list: { margin: '10px 0 0', paddingLeft: 20, lineHeight: 1.8 },
      tag: { fontSize: 12, color: 'var(--text-secondary, #667085)', marginLeft: 8 },
      hint: { color: 'var(--text-secondary, #667085)', fontSize: 13, marginTop: 10, lineHeight: 1.5 },
    }

    async function request(path, method) {
      const response = await fetch(`${ENDPOINT}${path || ''}`, {
        method: method || 'GET',
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
      })
      const text = await response.text()
      let body = {}
      try { body = text.length > 0 ? JSON.parse(text) : {} } catch { body = { error: text } }
      if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`)
      return body
    }

    function formatReset(seconds) {
      if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return ''
      const date = new Date(seconds * 1000)
      return date.toLocaleString()
    }

    function limitLine(label, window) {
      if (!window || typeof window.usedPercent !== 'number') return null
      return h('div', { style: styles.meta },
        `${label}: ${window.usedPercent}% ${copy.used}`
        + (window.resetsAt ? ` · ${copy.resets} ${formatReset(window.resetsAt)}` : ''))
    }

    function OpenAiOAuthSection() {
      const [accounts, setAccounts] = React.useState(undefined)
      const [waitingIds, setWaitingIds] = React.useState([])
      const [error, setError] = React.useState(undefined)
      const waiting = waitingIds.length > 0

      const refresh = React.useCallback(async () => {
        try {
          const next = await request('')
          setAccounts(next.accounts)
          setWaitingIds(ids => ids.filter(id => next.accounts.some(a => a.id === id && !a.authenticated)))
          setError(undefined)
          return next
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason))
          return undefined
        }
      }, [])

      React.useEffect(() => { void refresh() }, [refresh])
      React.useEffect(() => {
        if (!waiting) return undefined
        const timer = window.setInterval(() => { void refresh() }, 1500)
        return () => { window.clearInterval(timer) }
      }, [refresh, waiting])

      return h('section', { style: styles.section },
        h('h2', { style: styles.title }, copy.title),
        h('p', { style: styles.intro }, copy.intro),
        error ? h('div', { style: styles.error }, error,
          h('button', { style: styles.button, onClick: refresh }, copy.refresh)) : null,
        !accounts ? (error ? null : copy.loading)
          : accounts.length === 0 ? (ru ? 'Аккаунты не настроены' : 'No accounts configured')
          : accounts.map(status => h(AccountCard, {
            key: status.id, status, refresh, waiting: waitingIds.includes(status.id),
            onLogin: () => setWaitingIds(ids => [...ids, status.id]),
          })))
    }

    function AccountCard({ status, refresh, waiting, onLogin }) {
      const query = '?account=' + encodeURIComponent(status.id)
      const [busy, setBusy] = React.useState(false)
      const [authUrl, setAuthUrl] = React.useState(undefined)
      const [error, setError] = React.useState(undefined)

      const login = async () => {
        setBusy(true)
        setError(undefined)
        try {
          const result = await request('/login' + query, 'POST')
          if (typeof result.authUrl !== 'string') throw new Error('Codex did not return an authentication URL.')
          setAuthUrl(result.authUrl)
          onLogin()
          window.open(result.authUrl, '_blank', 'noopener')
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason))
        } finally {
          setBusy(false)
        }
      }

      const logout = async () => {
        if (!window.confirm(copy.logoutConfirm)) return
        setBusy(true)
        setError(undefined)
        try {
          await request('/logout' + query, 'POST')
          await refresh()
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : String(reason))
        } finally {
          setBusy(false)
        }
      }

      const connected = status.authenticated === true
      const limits = status.limits || undefined
      const models = Array.isArray(status.models) ? status.models : []
      return h('section', null,
        h('h3', null, status.label, ' ', h('code', { style: styles.tag }, status.provider)),
        status.error ? h('p', { style: styles.error, role: 'alert' }, status.error) : null,
        h('div', { style: styles.card },
          h('div', { style: styles.row },
            h('div', null,
              h('div', { style: styles.status, role: 'status', 'aria-live': 'polite' },
                h('span', { style: { ...styles.dot, background: connected ? '#12b76a' : '#98a2b3' } }),
                connected ? copy.connected : copy.disconnected),
              h('div', { style: styles.meta },
                status.version ? `${copy.version} ${status.version}. ` : '',
                status.running ? copy.running : copy.stopped)),
            connected
              ? h('div', { style: styles.meta },
                [status.email, status.planType ? `${copy.plan}: ${status.planType}` : ''].filter(Boolean).join(' · '))
              : null),
          h('div', { style: styles.actions },
            connected
              ? (status.sharedHome
                ? h('span', { style: styles.hint }, copy.logoutShared)
                : h('button', { type: 'button', style: styles.button, disabled: busy, onClick: () => { void logout() } }, copy.logout))
              : h('button', {
                type: 'button',
                style: { ...styles.button, ...styles.primary },
                disabled: busy || waiting,
                onClick: () => { void login() },
              }, waiting ? copy.waiting : copy.login),
            h('button', { type: 'button', style: styles.button, disabled: busy, onClick: () => { void refresh() } }, copy.refresh)),
          !waiting || authUrl === undefined ? null : h('p', { style: styles.meta },
            copy.popup, ' ', h('a', { href: authUrl, target: '_blank', rel: 'noreferrer' }, authUrl)),
          waiting ? h('p', { style: styles.hint }, copy.signInHint) : null,
          error === undefined ? null : h('p', { style: styles.error, role: 'alert' }, `${copy.error}: ${error}`)),

        connected && limits !== undefined
          ? h('div', { style: styles.card },
            h('strong', null, copy.limits),
            limitLine(copy.limitPrimary, limits.primary),
            limitLine(copy.limitSecondary, limits.secondary),
            limits.allowed === false ? h('div', { style: styles.error }, status.error || copy.limitsUnavailable) : null)
          : null,

        h('div', { style: styles.card },
          h('strong', null, copy.models),
          models.length > 0
            ? h('ul', { style: styles.list }, models.map(model => h('li', { key: model.id },
              h('span', null, model.name || model.id),
              h('code', { style: styles.tag }, model.id),
              typeof model.contextWindow === 'number'
                ? h('span', { style: styles.tag }, `${copy.context}: ${Math.round(model.contextWindow / 1000)}k`)
                : null,
              model.defaultEffort ? h('span', { style: styles.tag }, `${copy.effort}: ${model.defaultEffort}`) : null)))
            : h('p', { style: styles.meta }, copy.noModels)))
    }

    const inject = ['slots']
    function apply(ctx) {
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'openai-oauth',
        order: 11,
        label: () => copy.nav,
      }, OpenAiOAuthSection))
    }

    module.exports.apply = apply
    module.exports.inject = inject
    return module.exports
  },
})
