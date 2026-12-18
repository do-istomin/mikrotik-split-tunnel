# Наборы назначений

[Главная](../README.md) · [Как обновлять список на роутере](../docs/operations.md)

Снимок на 18.12.2026. По одной записи в строке. В опубликованных TXT отсутствуют комментарии и команды. Своим файлам можно добавлять пояснения после `#`. Генератор их пропустит. Разрешены IPv4, канонические IPv4-префиксы и точные DNS-имена в ASCII без схемы, порта, пути или маски `*`.

| Набор | Записей | Применение |
|---|---:|---|
| [original.txt](original.txt) | 236 | Исходный порядок IPv4-префиксов, без пометок. Нужен для воспроизведения первоначального охвата |
| [expanded.txt](expanded.txt) | 315 | Пересмотренный вариант. Включает дополнительные сервисы и уточнённые диапазоны. Четыре старые строки GitHub исключены |
| [x-images.txt](x-images.txt) | 10 | DNS-имена для изображений X, включая резервные имена и узлы CDN |

Выбирайте один вариант IPv4. Объединение исходного и расширенного наборов вернёт устаревшие записи. В расширенной версии вместе с DNS-файлом 325 настроенных строк. Динамические ответы DNS учитываются отдельно.

## Выберите только нужные группы

Вместе все файлы `groups/` содержат ровно те же 315 префиксов, что и `expanded.txt`. Название группы описывает назначение подборки. Один и тот же сервер может обслуживать разные продукты.

| Файл | IPv4 | Особенности |
|---|---:|---|
| [claude](groups/claude.txt) | 6 | Сети и отдельные адреса загрузки ресурсов |
| [cloudflare](groups/cloudflare.txt) | 17 | [Публичный список](https://www.cloudflare.com/ips-v4) и два дополнительных префикса, сверенных с [AS13335](https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS13335) |
| [cloudfront](groups/cloudfront.txt) | 9 | Часть общих [сетей CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/LocationsOfEdgeServers.html) |
| [developer-tools](groups/developer-tools.txt) | 15 | Cursor, Antigravity и общие узлы облачных платформ |
| [discord](groups/discord.txt) | 7 | Два диапазона из [регистраций RIPE](https://rest.db.ripe.net/search.json?query-string=ORG-DI90-RIPE&type-filter=inetnum&inverse-attribute=org&flags=no-referenced), загрузки и страница статуса. Часть трафика зависит от [Cloudflare](https://discord.com/blog/how-we-moved-discord-voice-to-the-edge) |
| [github](groups/github.txt) | 163 | IPv4 групп web, api, git, copilot и packages из [GitHub Meta](https://api.github.com/meta) с объединением смежных сетей без расширения |
| [google](groups/google.txt) | 14 | Общие сервисы Google, в том числе YouTube. Сверяйте с [префиксами Google](https://www.gstatic.com/ipranges/goog.json) и [Google Cloud](https://www.gstatic.com/ipranges/cloud.json) |
| [meta](groups/meta.txt) | 20 | Подборка сетей Meta. Для проверки есть [анонсы AS32934](https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS32934) |
| [other](groups/other.txt) | 24 | Несколько CDN, адреса веб-приложений, проверок браузера, аналитики и телеметрии |
| [stripe](groups/stripe.txt) | 14 | Выборка адресов API и веб-ресурсов. [Данные Stripe](https://stripe.com/files/ips/ips_api.txt) |
| [telegram](groups/telegram.txt) | 9 | IPv4 из [списка Telegram](https://core.telegram.org/resources/cidr.txt) |
| [x-images](groups/x-images.txt) | 7 | Конкретные адреса X и [Fastly](https://www.fastly.com/documentation/guides/getting-started/concepts/fastly-ip-address-ranges/). Дополните [DNS-именами](x-images.txt) |
| [youtube](groups/youtube.txt) | 10 | Семь блоков из регистраций [YL](https://whois.arin.net/rest/org/YL/nets) и [YL-29](https://whois.arin.net/rest/org/YL-29/nets), три диапазона [Google Global Cache](https://support.google.com/interconnect/answer/9058809?hl=en) |

## Что не видно по IP

Discord и YouTube используют также общие сети и кэши провайдеров. Регистрация блока не гарантирует его текущий анонс, назначение или доступность. Голос, вложения и видеопотоки могут идти по разным путям. Перед добавлением целого CDN оцените трафик и стоимость выхода.

[RouterOS Address Lists](https://manual.mikrotik.com/docs/firewall-and-quality-of-service/firewall/address-lists/) может получить из DNS несколько адресов точного имени. Поддомены автоматически не включаются. Маршрутизация применяется ко всем совпавшим IP. При разных резолверах, DoH или географически распределённых CDN результат на устройстве может отличаться. Проверяйте адрес фактического соединения. Изменения DNS и устаревшие статические адреса способны менять охват независимо друг от друга.

При обновлении сверяйте публичные источники, проверяйте новые одиночные IP и адреса вне выборки. Храните локальные дополнения отдельно. Не помещайте в общие списки внутренние зоны, собственные endpoint, журналы клиентов или служебные комментарии.
