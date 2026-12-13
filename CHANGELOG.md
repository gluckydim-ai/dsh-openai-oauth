# Изменения

## 0.4.1-rc.1 — совместимость с DSH 0.3.0-rc.1 и Codex 0.177.4

### Исправлено

- сборка под `@deepseek-ai/dsh-llm` 0.3.0-rc.1: `ToolResultBlock` удалён, результаты инструментов
  читаются из сообщений роли `tool` с `toolCallId`;
- коды ошибок приведены к `LLM_FAILURE_CODES` (`MALFORMED_RESPONSE` вместо `PROTOCOL_ERROR`);
- `replayState` приведён к `ReplayEnvelope`; в нём сохраняются `threadId` и отпечаток схем
  инструментов;
- `AppServer` больше не запускает Electron как Node: бинарь Codex ищется в платформенном пакете
  `@openai/codex-*`, поддерживаются `.exe`, `.cmd`, `.js`;
- установщик `dsh-openai-oauth install` работает в Windows (`npx.cmd` через командный
  интерпретатор).

### Добавлено

- восстановление потока после перезапуска (`thread/resume`) и пересоздание с инъекцией истории
  (`thread/inject_items`);
- расход токенов (`thread/tokenUsage/updated` → `usage`) и фактическое контекстное окно модели;
- контекстные окна из `models_cache.json` Codex без дополнительных запросов;
- классификация ошибок Codex: `QUOTA`, `CONTEXT_WINDOW_EXCEEDED`, `AUTH`, `RATE_LIMIT`;
- страница **Settings → OpenAI Codex** (клиентский модуль `client/client.js`) с русским и английским
  интерфейсом: статус, версия, аккаунт, подписка, лимиты, модели, ошибки;
- запрет выхода из общего каталога `~/.codex`;
- метаданные плагина (`locale/ru.json`, `locale/en.json`) и русская документация.

### Изменено

- каталог Codex по умолчанию: собственный вход, иначе общий `~/.codex` при наличии входа;
- `README.md` обновлён под DSH 0.3.0-rc.1.
