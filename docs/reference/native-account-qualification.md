---
id: docs.reference.native-account-qualification
type: reference
status: proposed
owner: gateway-maintainers
summary: Значимые проверки контрактов, миграций, заменяемости, точного SDK и поэтапного выпуска трёх репозиториев.
---

# Нативные аккаунты: квалификация и выпуск

## 1. Что должна доказать квалификация

Этот документ задаёт проверки [M1/M2](native-account-integration-plan.md) и отдельно фиксирует реальные результаты в §8. Матрица рисков не означает, что все её строки уже пройдены. Документационные проверки и принятые исправления записаны в [журнале ревью](native-account-review-log.md).

Проверяем реальные обещания: provider facts не дублируются, owner isolation сохраняется при гонке, import не повторяет неизвестный внешний effect, новый backend заменяем на management boundary, exact SDK работает в независимом consumer, новые API-профили подходят фактическому review runner.

Не писать тест на каждый getter, число классов или исходную строку. Не заменять behavioral evidence grep-проверкой файлов. Foundation/source boundary gates нужны именно для зависимостей; runtime invariants требуют runtime/integration tests.

### Одна принятая ревизия Standalone для Gateway

Текущий выбор — полный буквальный SHA после `@` в
`.github/workflows/native-client-qualification.yaml`. Перед обновлением разберите
изменения Standalone и выберите конкретный проверяемый коммит `S`, затем выполните
`node scripts/native-revision.ts --write S` (заменив `S` полным SHA).
Инструмент сначала проверяет все ожидаемые места, затем согласует шесть значений
в пяти файлах. Повтор с тем же SHA ничего не записывает.
`pnpm check:native-revision` проверяет согласованность без записи и сети; тот же
отказ встроен в существующий CI selection до запуска выбранных заданий.

`base_revision` остаётся независимой исторической базой сравнения деклараций,
`330c3887febb011d9586375d94a905af90ce009e`. Это не текущая версия движка.
Проверка отклоняет её изменение или выбор базы как текущей версии. Исторические
отчёты инструмент не переписывает.

Обновление требует реально выполненных `native_pin`, `native`, `kernel` и
`fullstack`, включая оба Node-профиля, отдельный Review Router compatibility
caller, private/public non-entry, retry, production migrations и ограниченную
нагрузку на disposable TEST. Успешный selection с пропущенными заданиями этого
не доказывает. Клиентская и kernel-сборки проверяют checkout HEAD; fullstack
проверяет HEAD и сверяет `sourceCommit` в build/migration receipts через
`test/load/provision.ts`. В evidence сохраняйте фактические SHA Gateway и
Standalone, run/attempt и результаты каждого выбранного сценария.

Владелец связи этих сценариев и базы сравнения — Gateway. Проверенные средства
Engineering Foundation (`ci-input-proof`, workflow policy, API/toolchain pin
checks) не задают эту продуктовую связь. Узкий общий helper сравнения фиксированных
ссылок мог бы принадлежать Foundation (примерно 40–80 LOC, зависимость из CI
потребителя в библиотеку; пути и историческая база остаются у потребителя).
Сейчас известен один такой набор семантики; отдельное версионирование и установка
добавят стоимость без доказанной общей политики. Поэтому используется маленький
локальный инструмент без runtime-зависимости, службы или общей таблицы версий.

### Решение владельца от 25 ноября 2026: исключение TypeSafe из generative review

Владелец явно поручил: «TypeSafe исключаем — зафиксируй это». Для текущей
provider-parity поставки это заменяет прежнее требование обязательного
generative review для всех 53 строк: обязательны **52 строки исходного Native
G0 inventory**, кроме единственной
`typesafe-systemone-apikey-v1/api_key/provider_api_key`.

Исходный `native_connection_g0_rows.json`, его 53 идентификатора и исторические
неуспешные receipts сохраняются. Новая приёмка не переименовывает старые
52/53 FAILURE в SUCCESS и не засчитывает extension provider вместо baseline
строки. Она требует нового source-bound прогона с явной политикой
`native-generative-review-acceptance/v1`, решением
`2026-11-25-typesafe-exclusion`, `originalInventoryRows: 53`,
`requiredReviewRows: 52` и единственным `excludedReviewRowIds` выше.

В исполняемом inventory по-прежнему наблюдаются все 53 строки. Каждая из
52 обязательных строк должна завершить реальное enrollment и review с
streaming, tool continuation, reconnect и terminal cleanup по существующим
assertions. Потеря, подмена, дубликат или любой неуспешный результат другой
строки остаётся отказом. Исключённая строка сохраняет только отрицательное
свидетельство: `blocked`, `enrolled: false`, `review: not_requested`,
`rr-enrollment → native_systemone_protocol`; оно не считается review PASS.
Поддержка генерации, SSE или tool continuation для TypeSafe не объявляется,
его Native protocol/capability и существующая typed implementation не меняются.

Batch и итоговый gate используют эту одну именованную политику. Итоговый
receipt сохраняет `originalBaselineQualified: false` для исходного all-53
критерия и отдельно вычисляет `baselineQualified` для принятого набора 52.
Native source postconditions, неизменный consumer build, старые readers,
Node 24/26, browser, extension, sandbox и cleanup gates остаются обязательны.
Успех focused acceptance tests сам по себе не доказывает joined E2E или
production deployment.

## 2. Матрица рисков и минимальных проверок

| Риск | Владелец | Значимое свидетельство |
| --- | --- | --- |
| Неподписанный imported JWT выдаётся за verified email/tier | A | Provider/claim provenance fixtures, malformed/expired/cross-principal input, native guarded exchange |
| План personal соединён с expiry workspace | A | Два одновременных source scopes, только согласованная пара попадает в snapshot |
| Старый HTTP ответ пишет факты после credential rotation | A | Реальный repository CAS test с generation + credential revision |
| Timeout стирает last-good либо полный omission оставляет старый план | A | Две независимые последовательности failed read vs authoritative omission |
| Поздний старый response возвращает снятый тариф при тех же credentials | A | Source order до HTTP, полный omission tombstone, out-of-order response; final native read отдаёт новую snapshotRevision |
| Старый cached backfill или lower-priority source восстанавливает снятый план | A | Initialize-if-untouched без нового live order; оба порядка cached/live race; authoritative omission подавляет старый lower-priority факт |
| Admin helper меняет privacy при metadata read | A | Нулевой provider mutation/HTTP в public cached read; pure enrichment extraction отдельно |
| Borrower/бывший участник получает чужой email | C/B | Pre/post и final-batch race; membership/owner/binding/epoch change пока другой read задержан |
| Gateway batch выдаёт уже отозванный grant не-RR consumer | B | Вторая native строка задержана, grant первой отозван; final Gateway authority observation подавляет её facts |
| Selected account hydration теряет сведения | C | List → selected detail → account replacement через четвёртый projection |
| API key отсутствует quota support и ошибочно запрещает AccountInfo | B | Metadata-only profile с `limitsContract=none`, отдельный capability admission |
| Двойной RT exchange после retry/timeout | A/B | Postgres concurrency, same op/different owner/method, before/after Enter, lost ACK; native unknown и terminal Gateway unknown отдельно; crash до подтверждённого native acceptance |
| Reconnect создаёт второй логический account | A/B/C | AccountRef/binding identity сохранены, old snapshot/epoch запрещены |
| Новые Gemini/import поля ломают v1 strict clients | B | Старый packed SDK против нового producer; чистая v1 projection и новый v2 client |
| Модуль создан, но production обходит его | C | Реальный returned readMetadata API вызывает injected reader; отсутствие binding даёт failure |
| Provider login принят, но tools/review broken | D/C | Exact pinned Codex joined flow: function/custom round trips, stream terminal, cancellation |
| Gemini signature потеряна либо Anthropic key поставлен не на protected boundary | D | Exact serialized URL/auth-header test под existing decode fence; signature second-turn/late-chunk/call association fixture |
| V2 profile есть, но setup блокирует или выбирает чужой runner | C | Descriptor → product admission → setup choice → binding → codex_account_gateway; unqualified profile denied |
| Новый backend фиктивно заменяем | B | Public facade/SDK → independent fixture adapter без native imports; те же semantics |
| Secret попал в клиентский cache/error/artifact | A/B/C | Synthetic sentinel secret отсутствует в logs, safe errors, operations, HTML, snapshots и evidence |

## 3. Четыре слоя evidence

### 3.1. Native unit + repository tests

Переиспользовать существующие native тесты parser/converters/account-limits/connect lifecycle. Новые Go cases проверяют closed projection и methods; реальная PostgreSQL интеграция проверяет triggers, immutable scope, partial same-secret claim и read/write fences. In-memory mock не доказывает SQL uniqueness или migration safety.

Migration test начинает с текущих browser/device prepared/entered/completed/unknown records, применяет новый schema step и проверяет прежние ограничения. Затем создаёт RT/auth_json imports. Сохраняется encrypted custody cleanup и невозможность изменить чужой intent. Никаких delete/recreate старых таблиц для облегчения теста.

### 3.2. Gateway facade + SDK

Существующие exact HTTP/operation tests расширяются новыми методами; fake backend независим от native DTO. Отдельный controlled native instance проверяет concrete adapter translation и owner callbacks. Secret ingress не становится публичным safe export.

Повторяем existing exact archive consumer gate для NodeNext и ESNext/Bundler. Тест импортирует из **упакованного SDK**, вызывает новые exports/methods и existing get-modular factory, а не использует source aliases. Browser-safe entry не тянет secret/native/Node-only зависимости.

Проверяем service bounded routes, cancellation, partial backend failure и unsupported capability. Нельзя broaden allowlist/disable strict schema ради зелёного результата.

### 3.3. Review Router application + browser

Это проверки продукта Review Router; они не входят в обязательный Gateway
producer gate. Закреплённый RR browser использует собственный Gateway fixture,
поэтому его результат не является проверкой изменённого Gateway. Отдельная
квалификация RR запускается при изменении её входов или явно вручную; правила
выбора и граница самостоятельного Gateway описаны в §9.

Новый narrow slice получает Foundation rejecting fixtures, composition test и behavioral tests visibility. Существующие tests account-limits сохраняются как independent regression oracle после extraction общего resolver: quota refresh, токены и статусная модель не меняются.

Composition evidence включает существующие `checkModuleLayout`, `checkWiring` с independent oracle/wrong-binding mutant и isolate/smoke реального root. Проверка пассивности `prepare/run` отдельно доказывает отсутствие SDK/SQL/authorization effects до вызова API. New paths реально включены в modular/architecture commands и strict TS project; test за пределами CI не считается gate.

Browser tests репрезентативны: один key flow, Codex import, reconnect, long/missing/stale values, оба theme и узкий viewport, clear secret на submit/close/owner/provider switch, selected account hydration. Не размножать одинаковые UI tests на каждого provider, если они используют один input-kind component. Provider semantics проверяются native.

### 3.4. Joined и live

Самостоятельный Gateway прогон использует существующий `native-cli/joined.ts`
без provider arguments: реальные Claude Code и Codex проходят через текущий
Gateway, Native и PostgreSQL. Отдельный consumer compatibility прогон добавляет
закреплённые RR/Action, provider receipts, полную native-method matrix и прежние
проверки sandbox/lifecycle. Отсутствие выбранного consumer прогона не объявляется
его успешным выполнением.

Один синтетический полный путь `native → Gateway → packed SDK → RR` проверяет сборку contract/metadata/import readback. Для Anthropic/Gemini отдельная joined protocol qualification доказывает реальный runner/tool flow. Переиспользовать existing harness, а не создавать второй orchestrator.

Live provider authentication/review в disposable approved test account — отдельная evidence category. Не утверждать её на основании fixture. Production rollout observation также отдельна; runtime source commits в deployment registry не заменяют actual smoke observation.

## 4. Команды и границы стандартов

Точные команды брать из manifests/CI целевого commit перед реализацией; эта таблица указывает существующих владельцев gates, а не универсальный shell script для трёх языков.

| Repo | Существующие gates, которые расширяются |
| --- | --- |
| Account Gateway | `build`, `typecheck`, `typecheck:tests`, `lint`, `test:static`, `test`, `foundation`, `foundation:dev-only`, `check:topology`, `qualify:consumers`, service/native joined gates по affected scope |
| Review Router | Existing typecheck/test/browser gates; `architecture:check`, `foundation:check`, dev-only/registry checks, `tsconfig.modular.json`, `modular:qualify`, provider joined harness |
| Sub2API | Existing Go unit/integration/database tests, protected native qualification и affected converter suites |
| Только данный комплект планов | Docs Protocol `context` + `check`, Markdown links/anchors и `git diff --check`; runtime tests для отсутствующего кода не объявляются выполненными |

Pinned Foundation/Docs Protocol/Get Modular не обновляются автоматически. В Gateway CMS pending остаётся pending; нет нового graph boundary. В RR новый scope получает собственный adoption record и реальные gates; существующая History adoption не распространяется молча на accounts. Negative-fixture checks, меняющие временные файлы checkout, выполнять последовательно в одном worktree.

## 5. Выпуск: один совместимый producer/consumer маршрут

### R0. Contract и isolated work

G0 фиксирует contract fixtures. Отдельные worktrees/ветки пакетов от актуальных sources; contracts owner принимает общие изменения. Никаких production secrets в fixtures. Обновлять свои документы/ownership files вместе с соответствующей реализацией, не ссылаться на этот план как на уже принятую архитектуру всего repo.

### R1. Native metadata, затем Gateway, затем RR — M1

1. Sub2API: additive metadata storage/endpoint; старые API и accounts работают; new safe projection read-only.
2. Gateway: AccountInfo adapter/authority/SDK и первоначальный capabilities v2 с `accountInfo`; selected imports/new profiles пока не advertised. Допуск только при нужной native capability. Явный typed unsupported сохраняется; отсутствующий route старого native даёт unavailable, а404 не становится capability negotiation. Запись provider facts в Gateway не появляется.
3. Собрать SDK archive из committed source, проверить exact archive и provenance.
4. RR: обновить все потребители того же SDK archive/lockfile, затем включить capability-driven metadata read и UI. Старый producer показывает существующий account без новых facts.
5. Existing native maintenance инициализирует отсутствующий snapshot из проверенного retained observation; отдельного rollout-скрипта/endpoint/worker нет. Scoped smoke проверяет owner visibility, borrower restrictions, missing/stale facts и прежний review flow. Сохраняются exact sources и outcome.

### R2. Imports и API profiles — M2

1. Native migration/connect methods + protected import; old browser/device paths квалифицированы.
2. Gateway включает selected import descriptors в уже выпущенном v2 и operation ingress на qualified native tuple; existing v1 projected safely.
3. Packed SDK и RR форма/reconnect, только поддержанные combinations.
4. По одному qualified Anthropic/Gemini profile после D0/codec/joined checks; не публиковать catalog row заранее.
5. Test-account create/reconnect, lost-response recovery, representative review flow и safe cleanup; никакого массового переноса existing accounts.

Полная повторная прогонка неизменённых дорогостоящих tests не нужна без изменившегося dependency closure или обязательного gate. Но прежний CI pin native не доказывает новый tuple. Например, в исследованном Gateway native qualification pin старее Sub2API HEAD — перед новым release нужно квалифицировать целевую пару, не переименовать старое evidence.

### R3. Rollback и in-flight work

Rollback UI в пределах совместимого minimum version может скрыть новые методы, не удаляя accounts/operations. Facts cache допустимо потерять и заново получить в native; credentials и operation ledger недопустимо терять. Это не разрешение запустить произвольный старый Web binary.

RR требует собственного expand-reader → writer порядка: PersonalAccountOperation intent/hash/readback должны понимать новые методы прежде, чем они попадут в journal. Legacy hash/interpretation сохраняются, new-method rows не coerced в browser. С первой новой записью фиксируется minimum RR rollback version; legacy replay и rolling upgrade проверяются отдельно от native DB migration.

До schema rollout проверить, что older service binary безопасно читает новые method rows, либо явно запретить rollback ниже первого совместимого reader после появления таких rows. Предпочтение — сначала совместимый reader/expand migration, затем writer. Не обещать «просто вернуть старый контейнер» при новых enum/trigger semantics.

Unknown/entered imports заканчивает compatible native worker/reconciler; rollback Gateway/RR не делает их новыми операциями. Down migration не удаляет durable recovery state. Capability withdrawal останавливает новые imports, сохраняя readback существующих. Отсутствие qualified rollback — release blocker выбранного migration step, не повод удалять таблицу.

V2 discovery не fallback-ится по HTTP status; новый producer выпускается первым. Gateway-maintainers ведут inventory exact SDK archives зарегистрированных consumers и minimum rollback versions. После полного перехода отдельный minor 0.x migration PR удаляет временные capability v1 route/export/projection. Existing OAuth/account operation v1, native recovery и credentials не затрагиваются. До removal old/new packed SDK tests подтверждают обе проекции; после removal evidence/документы явно фиксируют новый минимум.

## 6. Приёмка по вертикальным срезам

| Срез | Готово, когда | Самостоятельный выпуск |
| --- | --- | --- |
| M1-core | Codex facts безопасно проходят весь путь; owner fencing и четыре projections работают | Да, для поддержанных профилей |
| M1-current-providers | Все текущие выбранные profiles имеют truthful fields/states; no duplicated extractors | Да, полный M1 |
| M2-import | RT/fullJSON create/reconnect проходят same-operation recovery и custody cleanup | Да, независимо от Gemini |
| M2-Anthropic | API key плюс фактический review runner/tools квалифицированы | Да |
| M2-Gemini | API key плюс фактический review runner/tools/signatures квалифицированы | Да |
| Reusable management | Packed SDK работает с fixture backend и RR; native-specific details не выходят за adapter | Обязательное условие B/M2, не второй production backend |

## 7. Что записать в implementation PR и release evidence

Для каждого PR: конкретная изменённая гарантия, owner boundary, affected files/контракт, миграция/recovery, exact sources/artifact, фактически пройденные gates и оставшиеся blockers. Shared package changelog/migration note описывает новый v2 capability/read/import use; v1 совместимость проверена, а не заявлена.

Логи/metrics используют existing bounded diagnostics: operation status, snapshot age/state, safe error code, duration, admission rejection. Не писать email, тариф пользователя, account subject, token fingerprint или raw provider response в telemetry. Никакой новой analytics/event-bus/observability платформы в этой работе.

Финальный статус различает: **planned**, **implemented**, **synthetic-qualified**, **live-qualified**, **deployed-and-observed**. Переходы подтверждаются evidence соответствующего уровня, а не количеством строк, принятым plan PR или названием выбранной архитектуры.

## 8. Журнал исполнения — 19–20 ноября 2026 года

### Продолжение 20 ноября: согласование окончательных источников

Scope и критерии M1/M2 из основного плана сохранены. Продолжаются только [Sub2API #103](https://github.com/agent-teams-ai/sub2api/pull/103), [Gateway #116](https://github.com/agent-teams-ai/account-gateway/pull/116) и [Review Router #914](https://github.com/777genius/review-router-ai/pull/914); production deployment и public SDK publication не входят в результат. Неопубликованные результаты из предыдущего рабочего окружения не считаются воспроизводимым checkpoint: изменения восстановлены из сохранённых Git sources и повторно проверяются.

| Граница | Подтверждённое состояние |
| --- | --- |
| Native | Опубликован [`f2fa862b`](https://github.com/agent-teams-ai/sub2api/commit/f2fa862ba6b197529309b780ae5919be6651daeb), tree `438c9e47a5cba30b705e1052cffcdf6307bd258a`, parents `b6141d11` и main `f10a3801`. Четыре incoming transport/status diagnostic files интегрированы без конфликтов; provider/import feature patch-id и полное converter tree сохранены. Scoped native TS7 plan-label utility check и два existing Vitest cases/13 assertions прошли; это не full Vue typecheck. Локальный service run остановлен во время компиляции, exit 130/ноль tests; он не считается PASS. Шесть service-composition cases, incoming NVIDIA diagnostic и четыре изменённые model-snapshot TTL cases включаются в existing Gateway selection на этом source, без отдельной повторной сборки. |
| Runtime dependency | [Runtime #85](https://github.com/777genius/ar/pull/85) merged в maintenance branch как `c7543bc716411a5f899a790a735d09ed2530f779`. Его reviewed tree совпал с CI tree `f325d875`; owning TypeScript 7.0.2, build/strict checks и 1 797 main + 26 workspace tests прошли в [44662620657](https://github.com/777genius/ar/actions/runs/44662620657). RR должен отдельно квалифицировать потребление этого pin. |
| RR | Опубликован [`60415852`](https://github.com/777genius/review-router-ai/commit/604158520d83984e7a53fb3539d41e86efa7cf22), tree `eca82163656805544037de49057502464801ad6a`, parents `88c9e069` и main `6bf098eb`. Runtime maintenance pin, Action parser без старого TypeScript API и browser-response ожидание восстановлены и независимо проверены. Scoped Action/browser native TS7, full Web TS7 с неизменённым project config, 102 sync/deploy cases и две clean hoisted/isolated Action сборки — PASS. Action SHA-256 `2bb673a9739690edb734929a2a49483df3e1c316707f973dde4843425e4af02b`; единственная разница от прежнего executable bundle — source SHA notice. После [#933](https://github.com/777genius/review-router-ai/pull/933) existing paired test проверяет один stable App comment ID через три heads, current marker/body и exact replay; actual PostgreSQL execution ещё требуется. [Browser 44745259853](https://github.com/777genius/review-router-ai/actions/runs/44745259853) и [P115 44745259839](https://github.com/777genius/review-router-ai/actions/runs/44745259839) завершены успешно. [Main CI 44745259926](https://github.com/777genius/review-router-ai/actions/runs/44745259926) выбрал full tier; downstream jobs и [Catalog 44745259800](https://github.com/777genius/review-router-ai/actions/runs/44745259800) ожидают runner. Queued не PASS. |
| Gateway | Опубликован [`9a3dc564`](https://github.com/agent-teams-ai/account-gateway/commit/9a3dc56485ad5805d759a6b9c461273b78bd769b), tree `90c908448b232015643e531844028c7c2a5cf257`, с Native `f2fa862b` и RR `60415852`. Bounded container preflight предшествует прежнему six-profile RR/Action/Codex flow. Existing sandbox proofs, read-only assets, network/resource limits и original acceptance сохранены. 21 profile/container/probe contract test прошёл на Node 24.21.0 и 26.11.1; strict native TS7 service typecheck, configured lint/format, offline AppArmor 5.0.2 compilation и Go probe build прошли. Compiler/library/ABI извлекаются из закреплённых официальных Debian snapshots в task directory, с archive и file SHA-256; host packages не заменяются. Эти локальные результаты не доказывают loaded-kernel enforcement или actual six-profile acceptance. |
| Native Actions | 20 ноября прямая проверка [официальной страницы](https://github.com/agent-teams-ai/sub2api/actions) снова показала fork suspension notice и signed-out browser. Current-head [CodeQL 44743597779](https://github.com/agent-teams-ai/sub2api/actions/runs/44743597779) queued, не PASS. Live branch observation: `protected=false`, required status contexts/checks пусты; repository rulesets также пусты. План §§3–5 требует actual native/PG/converter и joined qualification, но не предписывает исполнять их именно в Actions форка. Существующий Gateway path может доказать эти требования на точном Native source; он не меняет outcome queued CodeQL. Перед merge правила перечитываются. Настройки GitHub не менялись. |

Native pin `f2fa862b` также согласован в существующем full-stack/load workflow и его source-guard fixture; состав семи lanes не меняется. Следующий шаг: завершить actual preflight и все шесть review flows на согласованных pins, проверить свежие CI/artifacts/review threads, затем merge в dependency order и post-merge checks. Требования и ownership не сокращаются ради завершения. Исторические результаты ниже относятся только к указанным в них source tuples.

### CI и артефакты `9a3dc564` / `60415852`

| Граница | Source-specific результат |
| --- | --- |
| Gateway package/kernel | [Package 44747145382](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747145382) и [kernel 44747145334](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747145334) — SUCCESS на Node 24.21.0 и 26.11.1, включая aggregates. Actual checkout `7f82bff8e11f77c48b175d5f05e80c06d11d1fa7` имеет то же tree `90c908448` с parents `1dce5c3` и `9a3dc564`; совпадение независимо проверено Git API. Package выполняет configured lint/format/typecheck, contracts, packed consumer и Docs Protocol. Штатный opt-in joined case в kernel пропущен и не считается PASS: его runtime acceptance принадлежит отдельному native-client gate. |
| Gateway CodeQL | [44747137620](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747137620) — SUCCESS. Actions и JavaScript/TypeScript logs подтверждают actual checkout `9a3dc564`, successful SARIF upload и processing complete. Это завершение configured analysis, а не утверждение об отсутствии всех alerts. |
| Gateway full-stack/load | [44747145368](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747145368) — SUCCESS всех семи lanes и aggregate на `7f82bff8` / Native `f2fa862b`. 21 scenario, 9 758 attempts: 7 334 completed, 2 402 safe refusals и 22 intentional cancellations; inconclusive — 0. Независимо проверены SHA-256 семи ZIP, каждый bounded manifest, 95 Gateway source blobs, 321 Native migrations и 24 compiled SDK JS files. Ledger/ACK/closure, cleanup и PostgreSQL stop подтверждены. Native binary SHA-256 `e0191de49dcd7173f995d214d63265fc5429819065c3e8915ff74b89d564875e`. `rrAcceptance: false`: этот load gate не подменяет actual RR flow. |
| Native-client | В [44747145328](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747145328), Node 24 job `136325272554`, actual Gateway `9a3dc564` / Native `f2fa862b`: 36/36 service tests, включая все 11 добавленных affected cases, и предыдущие native-client/PG/race stages прошли. Последний joined step завершился FAILURE: compile policy прошёл, kernel policy load вернул exit 22 (`EINVAL`), ещё до создания контейнера и выполнения sandbox preflight либо RR provider flow. [Artifact 14635200361](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747145328/artifacts/14635200361) независимо проверен; host receipt содержит `loaded=false`, `created=false`, `policyRemoved=true`, `cleanup=true`. Node 26 также завершился FAILURE на load stage; общий gate FAILED. Точная причина load error исследуется отдельно; full six-profile acceptance не заявляется. |
| RR native browser | [44745259853](https://github.com/777genius/review-router-ai/actions/runs/44745259853) — SUCCESS на `60415852`; [artifact 14634620961](https://github.com/777genius/review-router-ai/actions/runs/44745259853/artifacts/14634620961), ZIP SHA-256 `4bf4505a32ee96acbbd81243f4a0f7f18e1970b46e83b104f00d079c0196aca4`. Manifest подтверждает tree `eca82163`, unchanged source, 34/34 PNG, suspect/failed/skipped — 0, без page errors, blocked requests и overflow. Независимые visual samples покрыли 390/900/1440 px, light/dark, metadata/unsupported и четыре import forms; clipping/перекрытий не обнаружено. |
| RR P115 | [44745259839](https://github.com/777genius/review-router-ai/actions/runs/44745259839) — SUCCESS, actual checkout `31396c0b2feee17f2d13a50d7da2efc9808e90d0`, tree равен `60415852`. Реальный PG17 capability TTL/close/revoke/deadline case прошёл; это отдельная граница от ожидающего paired review и six-profile qualification. |

После завершения обеих Node lanes [native-client run 44747145328](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747145328) независимо проверены оба ZIP, включая [Node 26 artifact 14634273266](https://github.com/agent-teams-ai/account-gateway/actions/runs/44747145328/artifacts/14634273266). В каждой lane 93 PASS events: 36 service, 3 bootstrap, 2 handler, 45 race, 2 real CLI/PostgreSQL, 2 repository lifecycle и 3 account-info/custody PostgreSQL cases; failures/skips внутри этих наборов — 0. Exact Native `f2fa862b` / Gateway `9a3dc564`, pinned CLI bytes, 117-file joined runtime fold, loopback-only/no egress и PostgreSQL stop подтверждены. Оба последующих profile loads вернули exit 22 до container creation; весь workflow остаётся FAILURE и RR receipts отсутствуют.

Последующее исправление меняет только представление скомпилированной policy: явный `--zstd-compress-level=0` при compile/load, проверка raw version-record prefix/size, hash/encoding/closed kernel-feature fields в host receipt и сохранение synthetic `.bin` в existing artifact. Offline воспроизведены три отдельных compressed header/frame при multi-profile `--ofile`; concatenated decoded policy совпала с uncompressed output побайтно. Это source-supported объяснение старого `EINVAL`, а не доказанная причина конкретного kernel отказа: его binary/stderr не сохранялись. Profile rules, capabilities, seccomp, CLI, pins и критерии полного gate не изменены; actual load/preflight/six-profile результат нового source ещё требуется.

### Предыдущая опубликованная контрольная точка 19 ноября

Основные PR остаются открыты: [Sub2API #103](https://github.com/agent-teams-ai/sub2api/pull/103), [Gateway #116](https://github.com/agent-teams-ai/account-gateway/pull/116), [Review Router #914](https://github.com/777genius/review-router-ai/pull/914). Merge и production deployment не выполнялись. Следующая таблица отделяет текущие результаты от исторических receipts ниже.

| Точный source и граница | Фактический результат |
| --- | --- |
| Sub2API [`79b0e866`](https://github.com/agent-teams-ai/sub2api/commit/79b0e866fa32c98691f8c72018367fce9ebafb7e) | После Anthropic/Gemini исправлений обычный reasoning также сохраняет свой streamed ID и `status: completed` в итоговой history. Три новых serialized SSE cases воспроизвели ID/status mismatch, затем прошли; покрыты текст, tool call и reasoning-only при output limit. Полный Go 1.27.3 `apicompat`: 482 top-level tests, 637 test/subtest PASS events, ноль FAIL/SKIP. Это два способа счёта одного набора. Независимое source review завершено, новый P2 отмечен внешним reviewer как исправленный. |
| Отдельная локальная service composition на Native `79b0e866` | Шесть существующих `OpenAIGatewayService` tests — 6/6 PASS, ноль FAIL/SKIP, Go 1.27.3, exit 0. Проверены Chat→Responses JSON/SSE, reasoning cache и сохранение tool arguments/pairing. Exact source не менялся; исполнение offline с in-memory recorder/stub upstream, без PostgreSQL, Redis, Docker, CLI и внешнего провайдера. Исходные [receipt с командой и шестью именами tests](evidence/native-account-service-79b0e866/receipt.json), [Go JSON event log](evidence/native-account-service-79b0e866/service.jsonl) и [пустой stderr](evidence/native-account-service-79b0e866/service.stderr) сохранены без изменения байтов; receipt SHA-256 `eaa4a03a83692211da2e9d2353ade5aae4c63695eac05e78c8d2b3e528671071`. Immutable test sources: [Chat→Responses/cache](https://github.com/agent-teams-ai/sub2api/blob/79b0e866fa32c98691f8c72018367fce9ebafb7e/backend/internal/service/openai_gateway_responses_chat_fallback_test.go) и [tool arguments](https://github.com/agent-teams-ai/sub2api/blob/79b0e866fa32c98691f8c72018367fce9ebafb7e/backend/internal/service/openai_gateway_passthrough_function_args_test.go). Это локальный receipt, не CI; набор не складывается с 637 событиями `apicompat` и не квалифицирует RR flow. |
| Native/client/SQL на Gateway `8faf6efe`, Native `79b0e866` | [Run `44602917594`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44602917594) — SUCCESS на Node 24.21.0 и 26.11.1 и aggregate. На каждой Node: 29 unit, 45 race, два native CLI, два repository PG и три metadata/import PG tests — PASS, ноль SKIP. Два actual joined CLI receipts (Claude Code 2.1.309 и Codex 0.164.0) подтверждают exit 0, durable SQL/ACK/usage, закрытие execution/native ownership и свободный transport. Device joined path проверил RT/auth.json imports, reconnect, metadata и восстановление неопределённого результата. Provider receipt подтверждает шесть профилей и 17/17 native proofs. SHA-256 двух ZIP, все 18 evidence files каждой линии, exact source/build/binary/pins, loopback-only/ENETUNREACH и остановка PostgreSQL во всех трёх stages проверены. Verification SHA-256 `70058a21b91bf5a524ee95e1b7def9bd4f7cb64624fa8a173568733f1e917f39`. `rrAcceptance: false`, RR receipts пусты. |
| Full-stack/load на Gateway `8faf6efe`, Native `79b0e866` | [Run `44602917539`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44602917539) — SUCCESS: все семь lanes и aggregate; 21/21 scenario, 9 758 attempts с ожидаемыми отказами/отменами, ноль inconclusive. SHA-256 всех семи новых ZIP проверены; 95 source files, 321 Native и 12 Gateway migrations сопоставлены с exact Git source. Манифесты и SHA-256 24 compiled SDK JS сверены с локальным build и свежими runtime receipts; SDK/source invariance подтверждены. Во всех lanes Native binary SHA-256 `b1e244908f364331cbee5c495c5cab1d0f30f17344415a7bc2b7655485183414`. Все attempts заново сопоставлены с ledger; faults, duplicate entries и незакрытой занятости нет. Cleanup applied, open/occupied/unresolved cleanup — 0, PostgreSQL stopped, loopback-only/ENETUNREACH подтверждены. Audit SHA-256 `1d177814683324e517a1cfc49dd6cfc094f33e83f33e3799f48ee948e85d04c8`. `claimsReviewRouterAcceptance: false`. |
| Предыдущий независимый native-provider run [`44584924860`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44584924860), Gateway `cb171de5`, Native `2d28e360` | SUCCESS на Node 24.21.0 и 26.11.1 и aggregate. В обоих SHA-проверенных artifacts подтверждены все 17 native proofs, шесть профилей, exact source/runtime hashes, отсутствие внешней сети и остановка PostgreSQL. Native binary SHA-256 `25d29b3172f0894a0c063f713f9a51d4eb5907224baa085e88ee370ff7ae07af`. `rrAcceptance: false`, CLI/RR receipts пусты. |
| Предыдущие Native clients/SQL на Gateway `3e262ba6`, Native `2d28e360` | [Partial run `44586560256`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44586560256) — SUCCESS обеих Node и aggregate. В каждой линии: 29 unit (24 service/3 bootstrap/2 handler), 45 race (23/14/3/2/3), два native CLI, два repository PG и три metadata/import PG tests — все PASS, ноль SKIP. Два actual joined CLI receipts — Claude 2.1.309 и Codex 0.164.0 — подтвердили exit 0, durable SQL/ACK/usage, execution closure и свободный transport. Отдельный provider receipt подтвердил шесть профилей и все 17 native proofs. SHA-256 обоих ZIP, все 18 evidence files каждой линии, exact source/build/binary/pins, network и PostgreSQL shutdown трёх lifecycle stages проверены. RR acceptance остаётся false. |
| Предыдущий full-stack/load на Gateway `3e262ba6`, Native `2d28e360` | [Run `44586560133`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44586560133) — SUCCESS: все семь lanes и aggregate; 21/21 scenario, 9 758 attempts с ожидаемыми отказами/отменами, ноль inconclusive. Проверены SHA-256 семи ZIP, все 95 source files и 321 migrations. Native binary SHA-256 `03c7b19ecabd97b8bfda7c000a7ea3770986a511fed6dc41b84463b31b9f666e` совпал во всех lanes. Ledger, network, SDK/source invariance, PostgreSQL shutdown и zero open/occupied/unresolved cleanup подтверждены. |
| Предыдущий независимый native-provider run [`44582880942`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44582880942), Gateway `4927710e`, Native `b32a1bcf` | Обе Node lanes и aggregate завершились FAILURE. Kimi, GLM, MiniMax, Grok и Anthropic SDK tool roundtrips прошли последовательно; Gemini остановился на равенстве `output_item.done` и `response.completed.output`. Подтверждены прекращение PostgreSQL и отсутствие внешней сети. На этом source полный набор из шести профилей не прошёл. |
| Текущий RR [`effa35f0`](https://github.com/777genius/review-router-ai/commit/effa35f0758ba5d939c4e563079b4adb3354265e) | Восемь независимо проверенных исправлений опубликованы после terminal исхода всех десяти workflows предыдущей серии. Tree `4d8455a5e852a139ed457c24ee05876896131a97`, parent `1842cfab`. Начаты [main CI `44624226945`](https://github.com/777genius/review-router-ai/actions/runs/44624226945), [OCR](https://github.com/777genius/review-router-ai/actions/runs/44624226838), [native browser](https://github.com/777genius/review-router-ai/actions/runs/44624226853) и [Skills/Catalog](https://github.com/777genius/review-router-ai/actions/runs/44624227110); их результаты ещё ожидаются. Прежние browser/PG/Web результаты не переносятся на новый source. |
| Предыдущая серия RR [`1842cfab`](https://github.com/777genius/review-router-ai/commit/1842cfab557a0e5da467bd40a5bb1146c147544e) | Интеграция main `3458a8c3`, tree `de539a08f5808023e7a75cbe09494b60586f6521`. На 21:58:55 UTC 19 ноября все десять workflows terminal: 21 check SUCCESS, четыре FAILURE и два предусмотренных SKIP; queued/running нет. В [main CI `44607099738`](https://github.com/777genius/review-router-ai/actions/runs/44607099738) aggregate Quality Gates завершился FAILURE из-за Static Checks; остальные required lanes прошли. Вся серия не является PASS. [C1 `44607099768`](https://github.com/777genius/review-router-ai/actions/runs/44607099768) и [P115 `44607099735`](https://github.com/777genius/review-router-ai/actions/runs/44607099735) — SUCCESS. [Native accounts browser `44607099712`](https://github.com/777genius/review-router-ai/actions/runs/44607099712) на raw `1842cfab` — 34/34 captures, ноль failed/skipped/suspect и page/console/network errors; actual source, artifact и все 34 PNG проверены. Прерванный local metadata typecheck не считается PASS. |
| RR Quality Checks, actual checkout `8bac494d` | [Job `135865276349`](https://github.com/777genius/review-router-ai/actions/runs/44607099738/job/135865276349) завершился SUCCESS в 21:52:44 UTC: 14 979 unit tests, 883 SKIP исключены из PASS; семь modular suites/25 tests, восемь GitHub/OIDC suites/38 tests. Полный native Web TS7 прошёл перед Next build; собраны 43 страницы и 56 build tasks, smoke проверил 12 страниц и два redirect. Это результат `1842cfab`/`8bac494d`, не нового пакета исправлений `effa35f0`. |
| Незавершённая приёмка RR `1842cfab` | [OCR `44607099681`](https://github.com/777genius/review-router-ai/actions/runs/44607099681/job/135853589507): 14/16 PASS, два FAIL, ноль SKIP. [Catalog browser `44607099717`](https://github.com/777genius/review-router-ai/actions/runs/44607099717/job/135853589815): четыре из шести connection/model cases PASS, два FAIL, ноль SKIP; не прошли Grok OAuth completion и subscription flow. [Static Checks](https://github.com/777genius/review-router-ai/actions/runs/44607099738/job/135865276114) остановлены на форматировании двух файлов. Успешные browser receipts других jobs эти отказы не закрывают. |
| Предыдущая полная серия RR, workflow head `7af7d8f4` | Все десять workflows завершились SUCCESS; 25 checks успешны, два предусмотренных SKIP исключены из PASS. [Quality Gates `135837408049`](https://github.com/777genius/review-router-ai/actions/runs/44560595275/job/135837408049) подтвердил все пять required groups при `IMPACT_TIER=full` и `DRAFT_PR=false`. Actual sources описаны ниже; эти результаты не присваиваются новой ревизии `1842cfab`. |
| RR checkout [`39578ebb`](https://github.com/777genius/review-router-ai/commit/39578ebbe5e23cc0704eaeab6dc8545cedf30d0c), [Quality job `135724770701`](https://github.com/777genius/review-router-ai/actions/runs/44560595275/job/135724770701) | SUCCESS: 14 988 Vitest tests; 883 SKIP исключены из PASS. Native Web typecheck, architecture, 7 modular suites/25 tests, 8 GitHub/OIDC suites/38 tests (`pnpm spike:test`), 43 Next pages и 56 build tasks завершены. Остальные jobs основного run учитываются по отдельным outcomes. |
| RR C1 и P115, checkout `39578ebb` | [C1 `44560595420`](https://github.com/777genius/review-router-ai/actions/runs/44560595420): architecture на 676 файлах, Foundation, scoped metadata typecheck, 48 application и 26 PostgreSQL tests без skips — SUCCESS. [P115 `44560595428`](https://github.com/777genius/review-router-ai/actions/runs/44560595428): actual controlled Gateway HTTP — SUCCESS. |
| RR native accounts browser на `7af7d8f4` | [Run `44560595502`](https://github.com/777genius/review-router-ai/actions/runs/44560595502) — SUCCESS, 34/34 captures, ноль failed/skipped/suspect и page/console/network errors. Artifact `14554775750`, ZIP SHA-256 `ea310401c97875f899604d7bbb924db3c839891ba23a75b2b53f4b683cf5855d`, 34 PNG проверены; семь representative изображений просмотрены на 390/900/1440 px в обеих темах. |
| RR self-hosted E2E, checkout `39578ebb` | [Job `135724770724`](https://github.com/777genius/review-router-ai/actions/runs/44560595275/job/135724770724) — SUCCESS: migrations/idempotency, 15/15 Review Action PostgreSQL cases, два paired review paths, OIDC и memory lifecycle. Installer: 36 PASS/1 SKIP. Отдельный conversation outcome `unqualified: release_artifact_absent` не считается provider qualification. OCI build на том же head завершён без публикации image. |
| RR release authority PG17, checkout `39578ebb` | [Job `135724770900`](https://github.com/777genius/review-router-ai/actions/runs/44560595275/job/135724770900) — SUCCESS: 60/60 tests и отдельный 1/1 contract case без skips, release authority и worker repository sync PG17 contracts. Отдельный required check и итоговый Quality Gates этой серии завершились успешно. |

GitHub workflow head предыдущих RR runs — `7af7d8f4`, но actual checkout основных CI, C1, P115, OCR, operator-grants, Hindsight и Memory — [`39578ebb`](https://github.com/777genius/review-router-ai/commit/39578ebbe5e23cc0704eaeab6dc8545cedf30d0c): автоматический merge head в main `7c176ef7555851434707dffd0a427d5407c2c386`. Его tree `e57fd4234bb2d056d35076e36c685f756f0bb855` отличается от raw head tree `8bb261fdefd4714a4fab7f4787bf00aeee10103f`; результаты не переименовываются в direct-head execution. Native accounts browser, Statistics, Skills и Catalog явно проверяли raw `7af7d8f4`. DB contract на `39578ebb` также завершён: [job `135724771065`](https://github.com/777genius/review-router-ai/actions/runs/44560595275/job/135724771065), 145/145 required PG tests без skips, migration smoke/rehearsal, backup restore и webhook lifecycle. Все jobs этой серии terminal; отменённых или ожидающих обязательных проверок нет.

У серии `1842cfab` automatic merge ref [`8bac494d`](https://github.com/777genius/review-router-ai/commit/8bac494d1576300293fa58d31807777daa105084) имеет тот же tree `de539a08f5808023e7a75cbe09494b60586f6521`. [Source and Certification Checks](https://github.com/777genius/review-router-ai/actions/runs/44607099738/job/135865276382) завершились SUCCESS, включая 45/45 paired tests; [PG17 prerequisites](https://github.com/777genius/review-router-ai/actions/runs/44607099738/job/135865276378) — SUCCESS, 119/119 tests. Оба logs подтверждают actual checkout `8bac494d`. Native accounts и Catalog browser проверяли raw `1842cfab`; результаты учитываются по actual source каждого job, а не только по workflow head. Из шести Catalog cases прошли dynamic account models, public catalog refresh, one-step API key и очистка secret при смене provider с выбором existing Codex account. Grok OAuth и subscription server actions четырёх providers на mobile требуют исправления и нового исполнения.

Опубликован независимо проверенный RR commit [`effa35f0`](https://github.com/777genius/review-router-ai/commit/effa35f0758ba5d939c4e563079b4adb3354265e), parent `1842cfab`, tree `4d8455a5e852a139ed457c24ee05876896131a97`: восемь файлов. Branch head обновлён после завершения предыдущей серии; её активные jobs не отменялись. Grok completion восстанавливает immutable grammar по точному allowlisted profile ID без live catalogue; 71/71 affected tests прошли на обеих Node, owning Web strict TS 7.0.2 — PASS. OCR test ждёт новый document после refresh; subscription fixture заранее прогревает существующий read-only route в прежнем bounded boot. Форматирование двух файлов исправлено с проверкой emitted-code parity. Дополнительный diagnostic с `skipLibCheck: false` не прошёл и не заменён PASS owning profile. Для нового commit ещё обязательны собственные browser и полная Web-проверка. Полная RR qualification остаётся **0/6**; native-only receipts и новые локальные tests её не закрывают. Execution controls и строгие критерии full gate сохранены.

Новая серия имеет workflow head `effa35f0`. Зафиксированный automatic merge [`527d2818`](https://github.com/777genius/review-router-ai/commit/527d2818ab86f5abaa3ef71dd0c2aa8e656d576a) включает concurrent main `61fd2b498008ed277289d5a2e0a767ee1c798f90`; его tree `54e192efa6ebb6b4f0004f386e76265bc8e16a52` отличается от raw feature tree. Этот merge ref проверен как Git object, но actual checkout каждого выполняемого job ещё должен подтверждаться его log. Merge-tree execution не переименовывается в direct-head execution.

Ветка `test/native-provider-stage-20261119` использует существующий joined operator, сборку, disposable PostgreSQL и прежние Docker/network/resource controls. Её отдельный `native-providers` scope не запускает RR/CLI: receipts содержат `rrAcceptance: false` и пустые CLI/RR receipts. Ревизии `3e262ba6` и текущая `8faf6efe` дополнительно выполняют existing default joined path без optional provider inputs: он требует два actual native CLI receipts, используя прежние pins Codex 0.164.0 и Claude Code 2.1.309. Их результат не квалифицирует RR Action с Codex 0.133.0. Раздельный partial aggregate не заменяет `native_client_gate`; полный provider parser по-прежнему требует шесть actual RR receipts. Test-only workflow overlay и branch push triggers не переносятся в основной PR как замена полного gate.

В основной feature-ветке сохранены schema-name fix, закрытая диагностика и полный `native_client_gate`; Native pins сохранены на `79b0e866`, RR pin обновлён до опубликованного `effa35f0`. Опубликованный пакет `44b6ab2d` изменил только одну фиксацию RR и два документа. Branch-only partial workflow и дополнительные push triggers туда не перенесены. Публикация этого пакета использовала штатный `[skip ci]`, чтобы не повторять известный отказ CLI namespace с прежним execution profile. Checks пропущенных push/pull_request workflows остаются Pending; это не PASS и не разрешение merge. Полный gate требует поддерживаемого профиля и собственного успешного запуска на окончательном tuple.

Последний полный [run `44543754073`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44543754073) относится к Gateway `007606cd`, Native `2cc5862f` и RR `3feee2ac`: обе Node lanes остановлены перед первым Kimi review с `rr_provider_joined_failed_cli_sandbox_preflight_child_namespace_refused_none`. Он не квалифицирует Native `79b0e866` или RR `effa35f0`. Поддерживаемый execution profile обязан сохранять actual read/write/network/NoNewPrivs controls; повтор неизменённого отказавшего namespace-пути не считается полезной новой проверкой.

Отдельная read-only диагностика [run `44613777392`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44613777392), source `7b4cbe3c48b6ae6a9275d083f12c22f7f5696866`, завершилась SUCCESS. Проверены actual checkout, два JSON receipts и ZIP SHA-256 `49d94791f21e1692628bf70baabc9c08e1d0a41d6154f4ea5e6eb29a95e9a3dc`; оба receipts явно содержат `qualification: not_evaluated`. CLI, provider и вложенные namespaces здесь не запускались. Ubuntu image `20261111.196.1` совпадает с последним отказавшим Node 26 run; Docker 29.4.2 использует standard seccomp и `docker-default` AppArmor, измеренный CapEff не содержит `CAP_SYS_ADMIN`. Observer не измерял CapBnd и не установил единственный исторически отказавший syscall/layer.

Сверка неизменённой Docker-команды с [официальным seccomp profile точного Docker source](https://github.com/moby/moby/blob/d3298094ac5111e5d67517a252d291d27543e408/vendor/github.com/moby/profiles/seccomp/default.json) и его default capabilities установила достаточное ограничение для обязательных user/PID namespaces pinned bubblewrap. Source-only review Codex 0.133.0 также установил, что обычная CI read-only policy представима в legacy Landlock, но его ABI 5 не обеспечивает эквивалентный запрет изменения файловых атрибутов: [kernel contract](https://docs.kernel.org/userspace-api/landlock.html) не ограничивает семейства `chmod`, `chown`, `setxattr`, `utime`. Existing positive controls подтверждают writable fixture roots. Поэтому узкий read/write/TCP proof не может сам по себе квалифицировать замену backend. Runtime/security controls, capabilities, runner routing и acceptance не изменялись. Эти результаты не доказывают нехватку прав на редактирование CI и не заменяют review конкретного поддерживаемого профиля с прежними гарантиями.

Dynamic CodeQL предыдущей feature-ревизии `13b46995fb182099c91c0bae1ebce5f06841cc83` прошёл: [run `44608935964`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44608935964). Оба logs — JavaScript/TypeScript и Actions — подтверждают exact checkout, upload SARIF и завершённую обработку; JS использовал стандартный cached overlay. Это результат настроенного анализа, не утверждение о нуле alerts и не успешный native/RR gate.

На следующем точном Gateway source `44b6ab2d9a4137e44b491d17c9fdc3729e6b2541` [dynamic CodeQL `44625089814`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44625089814) также завершился SUCCESS. Analyze (Actions) и Analyze (JavaScript/TypeScript) подтвердили этот actual checkout, успешную загрузку SARIF и завершённую обработку; JS использовал стандартный cached overlay. Это собственный результат `44b6ab2d`, не перенесённый PASS `13b46995`. Он не означает ноль alerts, прохождение полного RR gate или успех пропущенных через `[skip ci]` workflows.

Собственный CodeQL Sub2API на `79b0e866` — [run `44602555045`](https://github.com/agent-teams-ai/sub2api/actions/runs/44602555045) — по API в 22:05:07 UTC queued, не PASS. Новый обычный HTTPS GET [официальной Actions page](https://github.com/agent-teams-ai/sub2api/actions) 19 ноября в **22:08:47 UTC** получил HTTP 200 и точное уведомление о приостановке workflows этого fork и возможности штатного включения repository maintainer. Сохранённый HTML: 349 723 bytes, SHA-256 `5e92fb74d11f42d3fa62749519124dd83d9c2ddf6cfdea7814b9911c9a7372c2`; это свежее наблюдение страницы после прежнего 19:48:43, а не полученное через API поле `workflow.state`. Сам queued не является доказательством приостановки. Ожидающие RR jobs учитываются отдельно; отсутствие результата не превращается в успех или в доказательство ошибки кода.

### Контрольная точка продолжения

При восстановлении работы 19 ноября удалённые heads были Sub2API `2cc5862f`, Gateway `7294787f`, RR `519e9913`. Все три PR открыты; merge и production rollout ещё не выполнялись. Ранние строки ниже сохраняют исходные ревизии и не считаются проверкой последующих изменений.

| Граница при восстановлении работы | Фактический результат |
| --- | --- |
| Sub2API `2cc5862f` | Независимое повторное ревью storage/import/refresh/protocol не выявило нового блокирующего дефекта; 63/63 inline threads resolved. Native head не изменялся. Собственный CodeQL `44461445834` остаётся queued, не PASS. |
| Gateway `7294787f` | [Kernel `44470869227`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44470869227) и [full-stack/load `44470869300`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44470869300) PASS. [Package `44470869236`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44470869236) FAIL: shared evidence validator не был объявлен entrypoint тестовой boundary. Подготовлен узкий dependency fix с отрицательными проверками private commands и domain imports. |
| Native через Gateway | В [run `44470869379`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44470869379) на обеих Node lanes прошли 24 service, 3 bootstrap, 2 HTTP roots, все три обязательных PostgreSQL roots, public-ingress race и actual Codex/Claude native receipts. Native SHA точно `2cc5862f`; внешняя сеть отсутствует. Весь run FAIL: RR joined path остановлен до provider review на `rr_provider_joined_failed_cli_sandbox_preflight_none`. |
| RR `519e9913` | Уже опубликованы uncached final authorization, сохранение product reconnect bounds и отображение разрешённого existing account при недоступном capability. Все inline threads resolved. C1, P115, operator-grants, memory, Skills и statistics browser прошли. [Основной CI `44472024327`](https://github.com/777genius/review-router-ai/actions/runs/44472024327) FAIL на lint/test/generated-artifact drift; обязательные PG17 и self-hosted lanes PASS, aggregate Quality Gates FAIL. |
| RR browser `519e9913` | [Native browser `44472024187`](https://github.com/777genius/review-router-ai/actions/runs/44472024187) остановлен до запуска приложения: apt не скачал pinned Chromium dependency с Ubuntu mirror. 34 captures на этом head не выполнены. Unified OCR acceptance отдельно выявил четыре устаревших ожидания account label. |

[RR AGENTS.md на `7af7d8f4`](https://github.com/777genius/review-router-ai/blob/7af7d8f487625c3821a9f37812a483996db1f033/AGENTS.md) применяет Engineering Quality Standard в явно adopted scope и с закреплённым toolchain. Новый metadata scope и native Web preflight проверяются TS 7.0.2 со своими строгими настройками. Существующие `typescript-eslint`, AST consumers и `compiler-cli --legacy` сохраняют root TypeScript 6.0.3 до отдельной согласованной миграции. Наличие этой закреплённой legacy зависимости само по себе не блокирует account feature и не разрешает менять весь toolchain. Успех configured CI означает прохождение соответствующего gate, но не миграцию legacy parser APIs на TS7. Прерванные локальные typechecks остаются прерванными.

Продолжение опубликовано в RR [`80bf1ea7`](https://github.com/777genius/review-router-ai/commit/80bf1ea7f406ddca043651cadef60c89b6d37d3d): исправлены перечисленные CI fixtures и generated runtime, сохранены исторические migration digests, добавлена безопасная диагностика preflight. Локально прошли 101 CMS, 3 limits, 18 hydration и 152 migration/handoff cases, полный Web и release-rollout typecheck на TS 7.0.2, authoritative conflict-runtime parity. Группы не суммируются с прежними проверками. Sandbox helper — 10/10 отрицательных cases и strict TS7; Gateway evidence parser — 19/19 на Node 24/26, source-policy mutants — 12/12. Полная официальная поставка CLI сохранена с hashes; preflight и Action требуют одного bubblewrap backend. Local actual preflight завершился отказом до provider calls; положительный joined outcome ожидается только от нового штатного CI.

### Исторические результаты на `7589675` / `80bf1ea7`

| Граница и точный source | Завершённый результат |
| --- | --- |
| Gateway `75896752564725e9771a9e85451ab3a963df6c5b` | [Package `44532717892`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44532717892), [kernel `44532718041`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44532718041) и [full-stack/load `44532718105`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44532718105) завершились SUCCESS. [CodeQL `44532709201`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44532709201) на том же head также SUCCESS: Analyze (actions) и Analyze (javascript-typescript); это GitHub workflow `dynamic/github-code-scanning/codeql`. Все семь full-stack/load lanes прошли; declared boundary и отрицательные source-policy cases сохранены. |
| Native-client run на Gateway `7589675`, Native `2cc5862f`, RR `80bf1ea7` | [Run `44532723289`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44532723289) завершился FAILURE на обеих Node lanes. Подготовка полного CLI, selected service 24/24, bootstrap 3/3, HTTP 2/2, races, PostgreSQL и actual native Codex/Claude прошли; six-profile RR path остановлен до provider call на `rr_provider_joined_failed_cli_sandbox_preflight_child_nonzero_exit_none`. Generic code не доказывает конкретную namespace/config причину. |
| RR `80bf1ea7f406ddca043651cadef60c89b6d37d3d` | [C1 `44532572149`](https://github.com/777genius/review-router-ai/actions/runs/44532572149) завершился SUCCESS: 48 application и 26 PostgreSQL tests без skips. [P115 `44532572368`](https://github.com/777genius/review-router-ai/actions/runs/44532572368) также SUCCESS через actual controlled Gateway HTTP. Общий tooling caveat выше сохраняется: configured CI success не означает миграцию legacy parser на TS7. |
| RR browser на том же `80bf1ea7` | [Run `44532572108`](https://github.com/777genius/review-router-ai/actions/runs/44532572108) — SUCCESS, 34/34 captures, suspect/failed/skipped — 0. Manifest и PNG получены из artifact `14533379414`; ZIP SHA-256 `ec54775c683d6b2361b5176b476b34a66afeec4e5b36c1177ecbe858a626f6f0` проверен. Шесть representative PNG просмотрены на 390/900/1440 px в light/dark; clipping и перекрытия не обнаружены. Необслуженных fixture routes и неожиданных external requests нет; отдельный development probe Next к npm registry штатно заблокирован. |

Эти receipts не заменяли основной RR CI и успешный полный native-client joined run. В момент этого среза Main RR CI ещё не завершился; native run выше остаётся FAILURE несмотря на успешные предварительные шаги. Текущие outcomes вынесены в начало §8. Queued/running и пропущенные unrelated lanes не считаются PASS.

### Подтверждённый отказ полного provider flow

На Gateway `5c4f990ba9c748f24783224d700228a91edf9f2d` с Native `2cc5862f` и RR `de2b59bf` завершились SUCCESS [package `44536600097`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44536600097), [kernel `44536600129`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44536600129), [семь full-stack/load lanes `44536600514`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44536600514) и [CodeQL `44536588848`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44536588848).

[Native run `44536600086`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44536600086) завершился FAILURE на обеих Node lanes. Закрытая фактическая причина — `rr_provider_joined_failed_cli_sandbox_preflight_child_namespace_refused_none`, перед первым Kimi provider review. Официальный bundled bubblewrap не смог создать namespace; конкретный kernel/seccomp/LSM механизм этим кодом не установлен. Предшествующие native/SQL/race/real-client этапы прошли, но полный six-profile flow не квалифицирован.

Документированного альтернативного execution profile, сохраняющего outer network isolation и те же actual CLI sandbox controls, не найдено. Следующее положительное доказательство требует квалификации поддерживаемого профиля среды; прежний отказ не меняется на PASS и не обходится сменой backend или ослаблением ограничений. Точный следующий RR source обновлён ниже; автоматические checks новой ревизии должны публиковать собственные outcomes.

RR включил concurrent main до `78d4e713`: reviewed merge tree `d57297e2d411ca71dbc76cc018da54cc43778c3b` прошёл 86 account/UI cases, форматирование и authoritative generated parity. После недоступности локальной среды его четыре новых blobs и весь tree восстановлены побайтно через GitHub. Последующее main изменение перенесено без правки runtime account/import/sandbox blobs. Full Web TS7 при merge был прерван памятью; retry не завершился до потери среды, поэтому PASS не заявлен. В `3feee2ac` только lightweight impact job использует уже документированный fork-safe checks pool; Docker E2E и release runners не менялись. [Исторический RR CI `44541041876`](https://github.com/777genius/review-router-ai/actions/runs/44541041876) завершил Quality и self-hosted E2E успешно; шесть незавершённых jobs были отменены при следующем push и не считаются PASS. Проверки последующего `7af7d8f4` приведены отдельно в начале §8.

### Точные входы полного межрепозиторного прогона `44543754073`

| Компонент | Ревизия и назначение |
| --- | --- |
| Sub2API | [`2cc5862f`](https://github.com/agent-teams-ai/sub2api/commit/2cc5862f79aa56a5dd76e399241e828f32064f5b). Production-код совпадает с `fd759624`; последующие изменения исправляют ожидание HTTP-теста и включают четыре PostgreSQL test files в существующий `gatewaycustody` suite. |
| Gateway | Production runtime/SDK source — [`f2690a3c`](https://github.com/agent-teams-ai/account-gateway/commit/f2690a3c9cfd0cf61bfb7ca31b802d249105d751). Qualification wrapper находится в [PR #116](https://github.com/agent-teams-ai/account-gateway/pull/116); exact source SHA записывается каждым CI run отдельно. Последующие правки wrapper/tests/docs не меняют SDK runtime. |
| SDK | Source [`f2690a3c`](https://github.com/agent-teams-ai/account-gateway/commit/f2690a3c9cfd0cf61bfb7ca31b802d249105d751). Архив: 60 680 bytes, 50 files; SHA-256 `34562d43668a1ca09e95666da3237206b3744d0d0766039fd2b8acbce241483f`. Последующие Gateway commits не меняют SDK runtime. |
| Review Router | [`3feee2ac`](https://github.com/777genius/review-router-ai/commit/3feee2acebaa4c1df59abe05f005e97ae744e653). Metadata/import implementation и SDK pin сохранены; main до `78d4e713` объединён с ревью account controls и текущим CI. Sandbox helper остаётся тем же, что в `de2b59bf`: 14/14 real-child cases и strict TS7 прошли; actual CI на `de2b59bf` подтвердил namespace refusal. |
| Review Action | Source [`0454fc0a`](https://github.com/777genius/review-router/commit/0454fc0a3af15f94522c7c31cce59c0c62af6567); archive SHA-256 `42e8d844bd451655ff171dc4093a872fc471675c90b3997697261ba4153807b4`. |
| Codex CLI | `0.133.0`; Linux x64 binary SHA-256 `524396258c974948334eabe6f2c6b1d8e1979dfd048d67d535ad9e4550fa5b26`. |

Action и CLI — проверенные входы полного joined test, но сами по себе не доказывают успешный review flow. Более ранний локальный CLI probe подтвердил carrier/history semantics между двумя запросами; он не заменяет путь Native → Gateway → RR. Следующие review fixes и их новые ревизии учитываются отдельно, без переноса статуса старого run на новый commit.

### Завершённые проверки

| Граница | Наблюдённый результат и предел доказательства |
| --- | --- |
| Gateway package и kernel | На `3d83dd99` успешно завершены [package 44461969989](https://github.com/agent-teams-ai/account-gateway/actions/runs/44461969989) и [kernel 44461969957](https://github.com/agent-teams-ai/account-gateway/actions/runs/44461969957). Включены существующие contract, consumer, Foundation и Get Modular gates. |
| Gateway full-stack и bounded load | [44461970056](https://github.com/agent-teams-ai/account-gateway/actions/runs/44461970056) успешно прошёл семь lanes и aggregate gate с Native `2cc5862f`: Node 24/26, all, scale-streams, heavy-output, scale-arrivals, large-context и sustained-arrivals. |
| Gateway локальные regression tests | Targeted runtime — 27/27, public SDK — 14/14 на Node 24 и 26; PostgreSQL enrollment — 76/76; joined-evidence parser — 7/7. Ранее выполнены 152 domain cases и 22 management cases; прежний opt-in joined skip не считается PASS. |
| Установленный SDK в RR | Frozen install на Node 24.21.0 / pnpm 11.28.7 с 1 089 package policies. Все 50 файлов совпали с архивом в каждом из трёх потребителей. Imports/admission/catalog/detail — 36/36. В lockfile изменились только имя архива и SRI, без смены dependency versions. |
| RR source identity | Active receipt согласован с API manifest. Неизменённые штатные stamp/verifier generators прошли в canonical `node_modules/.pnpm`; два fresh запуска дали одинаковые bytes. Identity/stale-qualification tests — 29/29. Historical NVIDIA receipt и bundler behavior сохранены. |
| RR C1 | На `d4d39a2b` [44461890658](https://github.com/777genius/review-router-ai/actions/runs/44461890658) завершён успешно: действующие architecture/Foundation/module/type checks, application и PostgreSQL contracts. |
| RR P115 | На `d4d39a2b` [44461890759](https://github.com/777genius/review-router-ai/actions/runs/44461890759) завершён успешно через настоящий controlled Gateway HTTP. |
| RR browser | На `d4d39a2b` [44461890711](https://github.com/777genius/review-router-ai/actions/runs/44461890711) завершён успешно. Отдельный уже скачанный и проверенный receipt UI commit `597450b4`: [44457361015](https://github.com/777genius/review-router-ai/actions/runs/44457361015), 34/34 captures, artifact `14499232646`, SHA-256 `3e5ca424b2e3be616534ec1cc35982da6456f688fb6aaa1fd8acb1a27919e4f9`. Source unchanged, ноль page/console/blocked-request errors, overflow и Next memory restarts; шесть representative сценариев просмотрены визуально. Исторический 33/34 receipt не переименован в успешный. |
| RR metadata и migration regression | Ранее пройдены 132 affected UI/contracts cases, 34 installed-SDK/catalog cases, 15/15 actual PostgreSQL metadata/projection cases, 359/359 migration compatibility cases. Fresh PostgreSQL 17.10 воспроизвела все 165 RR migrations и C2b CAS. Historical 92/96/164 manifests не переписаны. |
| Native conversion и plan labels | На exact `fd759624`, production-эквивалентном `2cc5862f`: 479 root tests `internal/pkg/apicompat` и 2 OpenAI plan/catalog tests прошли на Go 1.27.3 без skips. Native frontend TS module/generated JSON ранее проверены 13 assertions; это не полный frontend typecheck. |
| Native SQL guards | Все 321 migration применены на fresh PostgreSQL 17.10. Приняты две exact official API tuples; неверные origin/model/auth mode/passthrough/plaintext и mutation отклонены. |
| Native selected unit/HTTP/PostgreSQL | В [44461970261](https://github.com/agent-teams-ai/account-gateway/actions/runs/44461970261) на Node 24 и 26 прошли 24 service, 3 bootstrap, 2 HTTP roots и все три обязательных PostgreSQL roots. Более поздняя ошибка joined test не переименована в PASS всего run. |
| Import replay после uncertain response | Exact Native `2cc5862f` binary + Node 26.11.1 + две fresh PostgreSQL 17.10 DB локально: полный device/import harness PASS после oracle fix в `4b5063c5`; starts 1, polls 2, exchanges 6, checks 5, unexpected 0, plaintext/transient credentials 0. Этот диагностический запуск не включал CLI/RR и не подменяет их qualification. |
| RR review fixes на `43e475d4` | На исходном frozen dependency graph: strict `metadata:typecheck`, metadata layout и AST boundary gates PASS; 92/92 focused runtime cases включают широкий dashboard host test. Native SQL budget — 12/12 PostgreSQL cases; canonical lifecycle — 31/31 на Node 24/26; existing v2 HTTP fixture — 6/6 на обеих версиях. Actual browser/full Web CI нового head ещё требуется. |
| Native generator | Фактический Make target на Go 1.27.3 сохранил прежний JSON при forced failure; success bytes совпали с ожидаемыми, mode — 0644 даже при umask 0077; временный файл удалён. Ошибка shell dollar escaping исправлена в `fd759624`. |

### Проверки, которые ещё должны закрыть текущие PR

1. Завершить native-client qualification на обеих Node lanes с окончательными согласованными Native/RR revisions после квалификации поддерживаемого execution profile. Исторические tuples выше не переносят qualification на новый код. [Run `44543754073`](https://github.com/agent-teams-ai/account-gateway/actions/runs/44543754073) установил namespace refusal; gateway fixture не вправе превращать его в успешный результат. Требуются явные PASS selected service/bootstrap/HTTP tests, трёх PostgreSQL roots и actual provider flow; compilation или выход без tests недостаточны.
2. Existing device joined path выполнен в `44602917594` на `8faf6efe`/`79b0e866`: RT/auth.json create, reconnect, metadata provenance, потеря native ACK, ambiguous provider response, сохранение unresolved claim и отсутствие plaintext в обоих SQL stores. Его отдельный успешный receipt не заменяет полный provider/RR gate и сохраняет точный source.
3. Выполнить existing provider joined path для всех шести профилей: actual RR `CodexProvider.review`, закреплённые Action/CLI, production relay, function/custom tools, schema в обоих запросах, continuation, stream completion и execution closure. SDK-only fallback не принимается.
4. Завершить RR main CI на окончательном head, включая required `Quality Gates` и `Dedicated Release Authority PG17 contract`. Новые исправления внешнего ревью получают новые проверки; отменённый при следующем push run или прежние receipts не объявляются проверкой изменённого кода.
5. Закрыть все замечания ревью с source/test disposition, выполнить merge в dependency order и проверить фактическое merged состояние и необходимые проверки после merge.

### Устранённые причины прежних неуспешных запусков

- Anthropic fixture не передавала обязательное имя `codex_output_schema`. Исправление сохраняет assertions request/entered/terminal; последующие 24/24 service tests подтвердили его.
- HTTP import test ожидал account-check во время staging. Exact CI binary воспроизвёл ошибку. В `39b77c38` тест требует zero checks до Descriptor qualification; one token exchange, one enrollment, replay, authorization и no-secret assertions сохранены.
- Joined replay test сравнивал response-local `error.traceRef` с UUID предыдущего HTTP-ответа. Исходный harness воспроизвёл ошибку на точном CI binary; единственное различие — trace. В `4b5063c5` весь durable результат сравнивается при разрешённом новом trace, а no-extra-provider-HTTP и custody assertions сохранены. Последующее уточнение также требует различия двух response traces; полный локальный harness повторно прошёл на exact native binary и fresh PostgreSQL.
- Общий `integration` TestMain запускает Docker/Redis до выбора tests. Для новых isolated-DSN cases используется существующий `gatewaycustody`: четыре tag aliases и одна compiler option. Общий TestMain не изменён; `go list` подтвердил все roots/helpers. Runner отвергает SKIP, missing-root и no-tests outcomes.
- Offline Prisma generation не находила закреплённые engines после `--ignore-scripts`. Official `pnpm rebuild @prisma/engines` выполняется на подготовительном сетевом этапе. Checksums, versions и последующий no-network контейнер не ослаблены.
- Browser 33/34 остановился на Next memory restart при heap 2 GiB. Heap увеличен до 4 GiB на существующем runner; timeout 180s, 34 обязательных captures и assertions не изменены. Следующий run дал 34/34.

### Граница доказательства

Локальные полные Go service/Web TypeScript/Next попытки, прерванные средой без результата, не записаны как PASS. Их заменяют завершённые штатные gates с указанными ревизиями, а не ослабление strictness. CI queue остаётся ожиданием результата.

Ordinary Actions workflows форка Sub2API приостановлены GitHub; это подтверждено официальной страницей Actions. Настройки не обходились. Native code квалифицируется закреплёнными бинарями через существующий Gateway CI; paused fork workflow не объявляется успешным.

Live login на реальном платном аккаунте, production deployment, массовая миграция аккаунтов и public SDK registry publication не входят в разрешённый итог. Синтетические upstreams явно обозначены; они не доказывают текущие live entitlement или доступность платного API.

## 9. Самостоятельный Gateway CI и выбор проверок — 2 декабря 2026 года

### План и границы изменения

Цель — квалифицировать Gateway независимо от приложения Review Router, сохранив
отдельный реальный путь проверки их совместимости. Основание: обязательное
[правило CI selection and project boundaries](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md#ci-selection-and-project-boundaries).
Исходная ревизия Gateway: `eef336ae28e695b24cc3d2ca8632d6a3074b3fca`.

1. Вынести существующий native client job в переиспользуемый workflow с двумя
   явными маршрутами. Самостоятельный маршрут не получает RR/Action checkout;
   совместный сохраняет существующий `run-profile.ts` и все его assertions.
2. Оставить stable Gateway gates `qualify`, `kernel`, `fullstack`,
   `native_client_gate`; добавить самостоятельный RR compatibility workflow.
   RR browser больше не является prerequisite Gateway gate.
3. Добавить небольшой dependency-free selector с явной картой входов. Выполнять
   код selector из точного event base, получать полный локальный Git diff,
   сохранять source identities и причины выбора. Неизвестные входы выбирают
   все потенциально затронутые suites; ошибки истории завершают классификацию
   отказом. Первое внедрение без selector в base выбирает полный набор.
4. Проверить реальные временные Git histories, отрицательные исходы aggregate,
   обе Node lanes, положительный CI нового самостоятельного и совместного
   маршрутов. После внедрения проверить реальный несвязанный diff с правилами
   уже из base. Записать точные результаты; queued, cancelled и skipped не
   являются свидетельством успешного выполнения E2E.

Сложность средняя: меняются orchestration и выбор, но production API, Go-код,
инвентарь provider methods, timeout/retry policy и PR #129 не изменяются.
Основной риск — забытая RR зависимость внутри native job; её проверяет реальный
самостоятельный прогон без подготовки RR. Надёжность обеспечивают прежние
lifecycle/security assertions совместного маршрута, отдельные Gateways tests
и fail-closed aggregate. До завершения CI уверенность в runtime-разделении
средняя; статическое ревью само по себе не доказывает новый Docker invocation.

### Владение и отбор

| Набор | Владелец и входы |
| --- | --- |
| Package/SDK | Gateway package, consumers, сборка, docs validation и их конфигурация |
| Kernel/full-stack/native clients | Текущий Gateway candidate, SDK, private service, migrations, fixtures и транзитивные runtime inputs |
| Fixed Native state/rollback | Закреплённый Native source/base, caller и toolchain; не новая Gateway-candidate evidence |
| RR compatibility | Реальный Gateway candidate и закреплённые RR/Action/old-reader; SDK, service/migrations, joined fixtures и их runtime closure |
| RR frontend | Только собственные закреплённые RR/browser inputs или явный ручной запуск; собственный fixture не заменяет Gateway integration |

`workflow_dispatch` запускает полный принадлежащий workflow набор. PR workflow
всегда начинается классификацией; top-level path filters не используются.
Выбранный job обязан завершиться `success`; невыбранный обязан быть `skipped`
с причиной `not affected` из успешной классификации. Missing, failure,
cancelled и неожиданный skip отклоняются. Обычный Gateway PR может затрагивать
реальную consumer совместимость, но это не основание запускать RR organization
settings browser.

Защита selector от candidate edits не делает изменяемый PR workflow YAML
неизменяемым. Изменения workflow остаются под обязательным owner review;
самостоятельный required protected-workflow механизм не объявляется установленным.
Существующая main protection и исключение владельца не меняются.

### Свидетельства внедрения

План принят к реализации. Завершённые проверки и ссылка на implementation PR
будут записаны после получения фактических результатов.
