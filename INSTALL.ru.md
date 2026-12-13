# Установка, проверка, удаление

## 1. Подготовка

```powershell
codex --version          # ожидается codex-cli 0.177.4
codex login status       # ожидается вход через ChatGPT
node --version           # 22.19+ (в Desktop — встроенный runtime)
```

## 2. Сборка пакета

```powershell
cd D:\Work\DSH\dsh-openai-oauth
npm ci --ignore-scripts --cache D:\Work\DSH\.npm-cache
npm run build
node --test --test-isolation=none tests/*.test.mjs   # штатные тесты
npm pack                                              # получится dsh-openai-oauth-0.4.1-rc.1.tgz
```

`npm ci` не запускает install-скрипты; зависимость `@openai/codex` уже содержит нужный бинарь.

## 3. Установка в Harness

Вариант А — из каталога (рекомендуется для разработки):

1. Откройте **Plugins → Add plugin**.
2. Укажите каталог `D:\Work\DSH\dsh-openai-oauth`.
3. Включите плагин, если он выключен.
4. Откройте **Settings → OpenAI Codex**.

Вариант Б — из пакета:

1. `Plugins → Add plugin` → файл `dsh-openai-oauth-0.4.1-rc.1.tgz`.
2. Дальше так же.

Плагин добавляет в профиль одну строку `llm-codex-app-server` и не меняет другие плагины.

## 4. Вход

- Если Codex CLI уже авторизован, плагин использует общий каталог `~/.codex` и отдельный вход не
  нужен.
- Иначе нажмите **Войти через ChatGPT** на странице плагина и завершите вход в браузере.
- Для терминала: `npx @deepseek-ai/dsh plugin --profile <profile> exec dsh-codex-login`.

Плагин не читает и не копирует токены: вход и обновление выполняет Codex.

### Если общий каталог ~/.codex недоступен для записи

В Desktop дочерний процесс плагина может работать в ограниченной файловой песочнице и получать
`Отказано в доступе` при попытке Codex писать в `~/.codex`. Тогда укажите отдельный каталог Codex
в файле `%USERPROFILE%\.dsh\openai-oauth.json`:

```json
{
  "codexHome": "D:\\Work\\DSH\\.codex-runtime"
}
```

и выполните вход в этот каталог один раз:

```powershell
$env:CODEX_HOME='D:\Work\DSH\.codex-runtime'
codex login
```

Токены по-прежнему хранит и обновляет только Codex; плагин их не читает.

## 5. Проверка

1. **Settings → OpenAI Codex**: статус «Подключено», версия Codex, подписка, список моделей.
2. В сессии выберите провайдера **OpenAI Codex** и модель GPT.
3. Отправьте короткий запрос; текст должен приходить потоком.
4. Попросите прочитать/создать файл в тестовом каталоге — проверит вызов инструментов.

## 6. Удаление

1. **Plugins → OpenAI Codex → Remove**.
2. Убедитесь, что строка `llm-codex-app-server` исчезла из
   `%USERPROFILE%\.dsh\profiles\<profile>\cordis.patch.yml`.
3. Удалите каталог плагина (или `.tgz`).
4. Вход Codex остаётся; при необходимости `codex logout` выполняйте сами — плагин этого не делает
   для общего каталога.

## 7. Откат профиля

Перед изменениями создаётся копия:

```
D:\Work\DSH\backup-<дата-время>\
  cordis.patch.yml
  profile-package.json
  pnpm-lock.yaml
```

Откат: закройте Harness, скопируйте файлы обратно в `%USERPROFILE%\.dsh\profiles\desktop\`,
запустите Harness. Это вернёт исходный список плагинов и настроек.

## 8. Диагностика

- `codex --version`, `codex login status`;
- `%USERPROFILE%\.codex\models_cache.json` — каталог моделей и контекстные окна;
- страница плагина показывает текст ошибки подключения;
- при ошибке `Codex app-server exited` повторите запрос: плагин поднимает процесс заново,
  а поток восстанавливает через `thread/resume`.
