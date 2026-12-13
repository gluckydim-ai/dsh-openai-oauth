# dsh-openai-oauth

English | [简体中文](README.zh-CN.md)

Use GPT models from your ChatGPT account as the main model in DeepSeek Harness. Harness keeps its own agent loop and runs its own tools. This package connects its LLM interface to the official local Codex app-server, which handles ChatGPT login, credential storage, token refresh, and model access.

You do not need an OpenAI API key. The package does not copy another Codex installation's `auth.json`, implement its own OAuth client, or call an unpublished ChatGPT endpoint.

## Requirements

- Node.js 22.19 or newer
- DeepSeek Harness `0.3.0-rc.1`
- A ChatGPT account with Codex access

## Install

Build the package and install it through the Harness plugin manager:

```sh
npm ci --ignore-scripts
npm run build
npm pack
```

Then open **Plugins → Add plugin** and choose this directory or the produced `.tgz`.
The installer commands (`install` / `uninstall`) still register the package with the `web`,
`headless`, and any existing custom profiles.

## Sign in with ChatGPT

Start the Harness web interface:

```sh
npx @deepseek-ai/dsh web
```

Open **Settings > OpenAI OAuth**, select **Sign in with ChatGPT**, and finish authorization in the OpenAI page. The GPT models available to your account will then appear in the normal Harness model picker.

For a headless profile, sign in from the terminal:

```sh
npx @deepseek-ai/dsh plugin --profile headless exec dsh-codex-login
```

When the Codex CLI is already signed in, the plugin reuses the shared `~/.codex` home instead of
copying credentials; set `DSH_CODEX_HOME` to force another home. Codex owns the credentials and
refreshes them when needed.

## Select a model

Choose the provider and model in the Harness interface, or set them in `~/.dsh/settings.yaml`:

```yaml
agent-default-model:
  provider: openai-codex
  model: gpt-5.6-sol
  reasoningEffort: high
```

Run Harness as usual:

```sh
npx @deepseek-ai/dsh --profile headless "inspect this repository"
```

The plugin reads the model list from the signed-in Codex account. It does not keep a hardcoded list of GPT versions.

## Uninstall

Remove the package from every current Harness profile while keeping the ChatGPT login for a future reinstall:

```sh
npx -y dsh-openai-oauth uninstall
```

For a clean uninstall that also signs out and deletes `~/.deepseek-harness/codex`:

```sh
npx -y dsh-openai-oauth uninstall --purge-auth
```

These commands also remove registrations left by the old package name. They do not install a permanent global npm package. npm may retain its normal download cache.

## Local development

```sh
npm install
npm test
npm pack --dry-run
```

This is an independent community plugin. It is not endorsed by DeepSeek or OpenAI.

## License

MIT
