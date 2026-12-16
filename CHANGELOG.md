# Изменения

## Исправление второго аккаунта: TEMP для Codex (2026-12-16)

- Новый Codex home падал на `migration 23` (`PRAGMA auto_vacuum`, `unable to open database file`):
  Codex 0.177.4 не может открыть временные файлы SQLite, если `TEMP` — короткий 8.3-путь
  (`C:\Users\NAME~1\...`) или путь с не-ASCII символами. Существовавший `.codex-runtime` работал,
  потому что его БД уже была создана ранее.
- `AppServer` и `dsh-codex-login` теперь задают дочернему `codex` `TEMP`/`TMP` = `<codexHome>\tmp`
  (а для не-ASCII home — `%ProgramData%\dsh-openai-oauth\tmp`), поэтому новый аккаунт
  `openai-codex-work` инициализируется без ошибки. Проверено: `plus` — auth=true, 9 моделей;
  `work` — auth=false, models=0, error=none. Тесты 29/29.

## Мульти-аккаунт (2026-12-16)

- `~/.dsh/openai-oauth.json` принимает `accounts: [{ id, label?, provider?, codexHome, codexExecutable? }]`.
  Каждый аккаунт — отдельный официальный Codex home, отдельный `AppServer`, отдельный провайдер:
  первый `openai-codex`, следующие `openai-codex-<id>`; id провайдеров дедуплицируются.
- `CodexAppServerAdapter` параметризован id/именем провайдера; `replayOf` и ключи сессий учитывают
  провайдера, поэтому потоки разных аккаунтов не смешиваются. Legacy-режим с одним `codexHome` сохранён.
- OAuth-маршрут `/api/codex-oauth` работает со списком аккаунтов (`?account=<id>`), статус каждого
  аккаунта изолирован (ошибка одного не ломает остальные). Страница Settings показывает карточки
  всех аккаунтов с отдельными входом, выходом, лимитами и моделями.
- Тесты: 29/29 (добавлены `tests/multi-account.test.mjs` и мульти-аккаунтные OAuth-случаи).

## Совместимость с DSH 0.3.0-rc.2 (2026-12-15)

- DSH rc.2 стал строго проверять объявленные версии: плагин с `peerDependencies` на
  `@deepseek-ai/dsh-llm`/`dsh-host-webserver` 0.3.0-rc.1 был отклонён с кодом
  `incompatible-version` и его строки не попали в дерево загрузки.
- В `package.json` добавлен `engines.dsh: "^0.3.0-rc.1"` (диапазон принимает rc.1, rc.2 и
  финальный 0.3.0); peer-зависимости расширены до `^0.3.0-rc.1`, dev-зависимости подняты до
  rc.2, сборка и 25 тестов проверены на rc.2.
- В системную инструкцию добавлено уточнение: песочница Codex относится только к его встроенным
  инструментам и не ограничивает инструменты Harness (модель перестаёт отказываться от записи
  файлов из-за контекста `read-only`).
- Исправлено чтение `models_cache.json`: Codex 0.177 пишет идентификатор в поле `slug` (раньше
  `id`). Без этого после перезапуска Harness контекстные окна моделей были неизвестны, пока
  первый ход не пришлёт `thread/tokenUsage/updated`.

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
