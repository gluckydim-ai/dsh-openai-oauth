# dsh-openai-oauth

Плагин DeepSeek Harness: модели GPT вашего аккаунта ChatGPT через **официальный Codex app-server**.
Платный OpenAI API и ключ API не используются. Вход, хранение и обновление токенов выполняет
официальный Codex CLI; плагин не читает и не копирует `auth.json`.

Версия: 0.4.1-rc.1. Проверено с DeepSeek Harness 0.3.0-rc.1 и 0.3.0-rc.2 (Desktop) и Codex CLI 0.177.4 на Windows x64.

## Что делает

- регистрирует LLM-провайдера `openai-codex`, поэтому модели GPT появляются в штатном списке
  моделей Harness рядом с DeepSeek, FreeAI (STRATA) и другими;
- запускает `codex app-server` по stdio JSON-RPC и ведёт одну сессию Harness в одном потоке Codex
  (сохраняются контекст и кэш промпта);
- пробрасывает вызовы инструментов: Codex просит динамический инструмент, Harness выполняет его
  своим агентским циклом и возвращает результат;
- передаёт расход токенов и контекстное окно модели в Harness;
- восстанавливает поток после перезапуска app-server или Harness (`thread/resume`), а при потере
  потока пересоздаёт его и инжектирует историю (`thread/inject_items`);
- показывает страницу **Settings → OpenAI Codex**: состояние, версия Codex, аккаунт и подписка,
  лимиты, список моделей, ошибки.

## Требования

- Node.js 22.19+ (в Desktop используется встроенный runtime);
- DeepSeek Harness 0.3.0-rc.1;
- установленный и авторизованный Codex CLI (проверьте `codex login status`);
- подписка ChatGPT с доступом к Codex.

## Установка

Кратко (подробно — [INSTALL.ru.md](INSTALL.ru.md)):

```powershell
cd D:\Work\DSH\dsh-openai-oauth
npm ci --ignore-scripts
npm run build
npm pack
```

Затем в Harness: **Plugins → Add plugin** → каталог `D:\Work\DSH\dsh-openai-oauth`
(или установить полученный `.tgz`), включить плагин и открыть **Settings → OpenAI Codex**.
После входа модели появятся в списке моделей.

Если Codex CLI уже авторизован, отдельный вход не нужен: плагин использует общий каталог
`~/.codex`, пока в собственном каталоге плагина нет входа. Переопределение — переменная
`DSH_CODEX_HOME`.

## Несколько аккаунтов

Допишите массив `accounts` в `%USERPROFILE%\.dsh\openai-oauth.json` и перезагрузите плагин
(Plugin Manager → включить/переключить):

```json
{
  "accounts": [
    { "id": "plus", "label": "ChatGPT Plus", "codexHome": "D:\\Work\\DSH\\.codex-runtime" },
    { "id": "work", "label": "Второй аккаунт", "codexHome": "D:\\Work\\DSH\\.codex-work" }
  ]
}
```

- Первый аккаунт получает провайдера `openai-codex`, каждый следующий — `openai-codex-<id>`
  (например `openai-codex-work`), поэтому аккаунты видны в списке моделей раздельно.
- У каждого аккаунта свой каталог Codex (свой вход, токены и лимиты). Войдите в каждый через
  **Settings → OpenAI Codex → Войти через ChatGPT** (или `codex login` с `CODEX_HOME` этого каталога).
- Необязательные поля аккаунта: `provider` (явный id провайдера) и `codexExecutable`.
- Если `accounts` нет, работает прежняя схема с одним `codexHome`.

## Настройки окружения

| Переменная | Смысл |
|---|---|
| `DSH_CODEX_EXECUTABLE` | явный путь к `codex.exe` (или `.cmd`, `.js`); пусто — автопоиск |
| `DSH_CODEX_HOME` | каталог Codex; пусто — свой вход, иначе общий `~/.codex` при наличии входа |

## Ограничения

- изображения пока не передаются в Codex (модель получает текстовое упоминание);
- `temperature`, `maxTokens`, `stop` на один ход Codex не поддерживает;
- Codex добавляет собственные системные инструкции к запросу (несколько тысяч входных токенов);
- сжатие контекста выполняет Harness; плагин только сообщает фактическое окно модели.

Известные ограничения и статус испытаний: [KNOWN_ISSUES.md](KNOWN_ISSUES.md),
[TEST_REPORT.md](TEST_REPORT.md).

## Удаление и откат

1. **Plugins → OpenAI Codex → Remove** (или `plugin_manager` → `remove_bundle`).
2. Проверьте, что в `~/.dsh/profiles/<profile>/cordis.patch.yml` не осталось строки
   `llm-codex-app-server`.
3. Каталог плагина можно удалить; вход Codex не затрагивается.
4. Резервная копия профиля: `D:\Work\DSH\backup-*` (создаётся перед изменениями).

Лицензия MIT. Независимый общественный плагин; не одобрен DeepSeek или OpenAI.
