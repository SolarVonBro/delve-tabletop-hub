# Delve Tabletop Hub — Каталог систем и модулей

`registry/catalog.json` — единый реестр игровых систем, модулей, тем и наборов ассетов для Delve Tabletop Hub.

## Как опубликовать свою систему или модуль

1. Соберите пакет в `.zip` с файлом `plugin.json` в корне архива (схема валидируется `DelvePluginManifestSchema` в `@delve/sdk`).
2. Опубликуйте `.zip` в **GitHub Releases** вашего репозитория.
3. Посчитайте контрольную сумму SHA-256 архива (`sha256sum my-module-1.0.0.zip`).
4. Добавьте запись в `registry/catalog.json` и откройте Pull Request в этот репозиторий:
   - `id` — уникальный slug (`a-z`, `0-9`, `.`, `_`, `-`)
   - `kind` — `system` | `module` | `theme` | `asset-pack`
   - `version`, `minCoreVersion` (и опционально `maxCoreVersion`) — строгий SemVer
   - `downloadUrl` — прямая ссылка на `.zip` в GitHub Releases
   - `sha256` — 64 hex-символа (обязательно проверяется клиентом перед установкой)
   - `i18n.ru` — русское название и описание (рекомендуется)
5. CI автоматически проверит схему реестра (`catalog.test.ts`).
